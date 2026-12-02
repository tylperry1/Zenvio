import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { adminSession } from "@/lib/admin";
import { getPool } from "@/lib/db";
import { integrationValue } from "@/lib/platform-settings";
import { ApiError, body, failure, sameOrigin } from "@/lib/server";
import { processStripeEvent, type StripeWebhookDeps } from "@/lib/stripe-webhook";
import { saveSubscription } from "@/lib/subscription-management";
import {
  CATALOG_ID,
  EXTRA_SEAT,
  PLANS,
} from "@/lib/pricing-catalog.mjs";

export const maxDuration = 120;

const CONFIRMATION = "RUN_FULL_BILLING_LIFECYCLE";

type Fixture = {
  userId: string;
  customerId: string;
  subscriptionId: string;
};

type LocalSubscription = {
  plan: string;
  status: string;
  seats: number;
  customer_id: string | null;
  subscription_id: string | null;
  grace_period_ends_at: string | null;
  past_due_since: string | null;
};

function testKey(value: string) {
  if (!/^(sk|rk)_test_/.test(value))
    throw new ApiError("Full acceptance requires Stripe test-mode credentials.", 409);
  return new Stripe(value, { timeout: 15000, maxNetworkRetries: 1 });
}

function requireTestObject(value: { livemode?: boolean }, label: string) {
  if (value.livemode) throw new ApiError(`${label} was created in live mode.`, 409);
}

function eventId(run: string, suffix: string) {
  return `evt_lifecycle_${run}_${suffix}`.replace(/[^a-zA-Z0-9_]/g, "_");
}

async function signedDelivery(
  request: NextRequest,
  stripe: Stripe,
  secret: string,
  run: string,
  user: string,
  type: string,
  suffix: string,
  object: Record<string, unknown>,
) {
  const payload = JSON.stringify({
    id: eventId(run, suffix),
    object: "event",
    api_version: "2026-10-28.endive",
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    type,
    data: { object: { ...object, metadata: { ...(object.metadata as object), user_id: user, zenvio_lifecycle_run: run } } },
  });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
  const response = await fetch(new URL("/api/billing/sandbox-webhook", request.url), {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": signature },
    body: payload,
  });
  if (!response.ok)
    throw new ApiError(`Signed lifecycle delivery ${type} was not processed.`, 409);
  return response.json().catch(() => ({}));
}

async function local(db: ReturnType<typeof getPool>, userId: string) {
  return (
    await db.query(
      "SELECT plan,status,seats,customer_id,subscription_id,grace_period_ends_at,past_due_since FROM private.subscriptions WHERE user_id=$1",
      [userId],
    )
  ).rows[0] as LocalSubscription | undefined;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ApiError(message, 409);
}

async function waitForClock(stripe: Stripe, id: string, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const clock = await stripe.testHelpers.testClocks.retrieve(id);
    if (clock.status === "ready") return clock;
    if (clock.status === "internal_failure")
      throw new ApiError("Stripe test clock failed to advance.", 409);
    if (Date.now() >= deadline)
      throw new ApiError("Stripe test clock did not become ready.", 409);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

async function waitForSubscription(
  stripe: Stripe,
  id: string,
  statuses: string[],
  timeoutMs = 15000,
) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const subscription = await stripe.subscriptions.retrieve(id, { expand: ["discounts"] });
    if (statuses.includes(subscription.status)) return subscription;
    if (Date.now() >= deadline)
      throw new ApiError(`Subscription did not reach ${statuses.join(" or ")}.`, 409);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

export async function POST(request: NextRequest) {
  const createdCustomers: string[] = [];
  const createdClocks: string[] = [];
  const createdPrices: string[] = [];
  const createdProducts: string[] = [];
  const fixtureUsers: string[] = [];
  let run = "";
  let stage = "authorize";
  try {
    sameOrigin(request);
    const { token } = await adminSession();
    const input = await body(request);
    if (input.action !== "run" || input.confirmation !== CONFIRMATION)
      throw new ApiError("Confirm the full application lifecycle acceptance run.");

    stage = "credentials";
    const key = await integrationValue("STRIPE_SANDBOX_SECRET_KEY");
    const secret = await integrationValue("STRIPE_SANDBOX_WEBHOOK_SECRET");
    if (!secret)
      throw new ApiError("A sandbox webhook signing secret is required.", 409);
    const stripe = testKey(key);
    const db = getPool();
    run = randomUUID();
    const suffix = run.slice(0, 8);
    const checks: string[] = [];

    await db.query("INSERT INTO private.stripe_sandbox_runs(id,actor_id) VALUES($1,$2)", [
      run,
      token,
    ]);

    const createUser = async (label: string) => {
      const id = randomUUID();
      await db.query(
        'INSERT INTO public."user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,false,now(),now())',
        [id, `Zenvio lifecycle ${label}`, `billing-lifecycle+${run}-${label}@gozenvio.com`],
      );
      await db.query(
        "INSERT INTO private.subscriptions(user_id,plan,status,seats) VALUES($1,'free','inactive',1)",
        [id],
      );
      fixtureUsers.push(id);
      return id;
    };

    stage = "fixtures";
    const userA = await createUser("primary");
    const userB = await createUser("recovery");
    const initial = await local(db, userA);
    assert(initial?.plan === "free", "The fixture account did not start on Free.");
    checks.push("fixture accounts isolated from real accounts");

    stage = "prices";
    const product = await stripe.products.create({
      name: `Zenvio lifecycle acceptance ${suffix}`,
      metadata: { zenvio_lifecycle_run: run },
    });
    createdProducts.push(product.id);
    const makePrice = async (plan: string, amount: number, period: "monthly" | "annual" = "monthly") => {
      const price = await stripe.prices.create({
        product: product.id,
        currency: "usd",
        unit_amount: amount,
        recurring: { interval: period === "annual" ? "year" : "month" },
        metadata: {
          zenvio_catalog_version: CATALOG_ID,
          zenvio_environment: "test",
          zenvio_plan_id: plan,
          zenvio_offer: plan,
        },
      });
      requireTestObject(price, "Test price");
      createdPrices.push(price.id);
      return price;
    };
    const starterPlan = PLANS.find((plan) => plan.id === "starter")!;
    const professionalPlan = PLANS.find((plan) => plan.id === "professional")!;
    const businessPlan = PLANS.find((plan) => plan.id === "business")!;
    const starterPrice = await makePrice("starter", starterPlan.monthly!);
    const professionalPrice = await makePrice("professional", professionalPlan.monthly!);
    const businessPrice = await makePrice("business", businessPlan.monthly!);
    const extraPrice = await makePrice(EXTRA_SEAT.id, EXTRA_SEAT.monthly!);

    for (const [price, plan] of [
      [starterPrice, "starter"],
      [professionalPrice, "professional"],
      [businessPrice, "business"],
      [extraPrice, EXTRA_SEAT.id],
    ] as const) {
      await db.query(
        "INSERT INTO private.subscription_price_history(stripe_price_id,plan,period,catalog_version) VALUES($1,$2,'monthly',$3) ON CONFLICT DO NOTHING",
        [price.id, plan, CATALOG_ID],
      );
    }

    const createCustomer = async (userId: string, name: string, label: string, testClock?: string) => {
      const customer = await stripe.customers.create({
        name,
        email: `billing-lifecycle+${run}-${label}@gozenvio.com`,
        ...(testClock ? { test_clock: testClock } : {}),
        metadata: { user_id: userId, zenvio_lifecycle_run: run },
      });
      requireTestObject(customer, "Test customer");
      createdCustomers.push(customer.id);
      const paymentMethod = await stripe.paymentMethods.attach("pm_card_visa", {
        customer: customer.id,
      });
      await stripe.customers.update(customer.id, {
        invoice_settings: { default_payment_method: paymentMethod.id },
      });
      await db.query("UPDATE private.subscriptions SET customer_id=$2 WHERE user_id=$1", [
        userId,
        customer.id,
      ]);
      return customer;
    };

    stage = "starter_subscription";
    const customerA = await createCustomer(userA, "Zenvio lifecycle primary", "primary");
    const starter = await stripe.subscriptions.create({
      customer: customerA.id,
      items: [{ price: starterPrice.id, quantity: 1 }],
      metadata: { user_id: userA, zenvio_lifecycle_run: run },
      payment_behavior: "allow_incomplete",
      expand: ["latest_invoice"],
    });
    requireTestObject(starter, "Starter subscription");
    if (starter.status === "incomplete") {
      const invoice = starter.latest_invoice;
      const invoiceId = typeof invoice === "string" ? invoice : invoice?.id;
      if (!invoiceId) throw new ApiError("Starter invoice was not created.", 409);
      await stripe.invoices.pay(invoiceId);
    }
    const activeStarter = await waitForSubscription(stripe, starter.id, ["active", "trialing"]);
    checks.push("canonical Starter monthly test subscription activated");

    stage = "checkout";
    const checkout = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerA.id,
      line_items: [{ price: starterPrice.id, quantity: 1 }],
      success_url: "https://gozenvio.com/app/billing?checkout=success",
      cancel_url: "https://gozenvio.com/app/billing?checkout=cancelled",
      metadata: { user_id: userA, zenvio_lifecycle_run: run },
      expand: ["line_items"],
    });
    requireTestObject(checkout, "Checkout session");
    assert(checkout.mode === "subscription", "Checkout did not use subscription mode.");
    assert(
      checkout.line_items?.data?.[0]?.price?.id === starterPrice.id,
      "Checkout did not use the canonical Starter price.",
    );
    checks.push("canonical Starter monthly Checkout session created");

    await signedDelivery(request, stripe, secret, run, userA, "checkout.session.completed", "checkout", {
      id: checkout.id,
      object: "checkout.session",
      mode: "subscription",
      subscription: activeStarter.id,
      customer: customerA.id,
    });
    await signedDelivery(request, stripe, secret, run, userA, "customer.subscription.created", "created", {
      id: activeStarter.id,
      object: "subscription",
      customer: customerA.id,
    });
    let row = await local(db, userA);
    assert(row?.plan === "starter", "Starter entitlement was not synchronized.");
    assert(row?.status === "active", "Starter subscription did not remain active.");
    assert(row?.seats === 1, "Starter seat count was not synchronized.");
    assert(row?.subscription_id === activeStarter.id, "Starter subscription ID was not stored.");
    checks.push("Checkout completion and subscription.created synchronized Starter entitlement");

    stage = "upgrade";
    const baseItem = activeStarter.items.data[0];
    const upgraded = await stripe.subscriptions.update(activeStarter.id, {
      items: [{ id: baseItem.id, price: professionalPrice.id, quantity: 1 }],
      proration_behavior: "none",
      metadata: { user_id: userA, zenvio_lifecycle_run: run },
    });
    await signedDelivery(request, stripe, secret, run, userA, "customer.subscription.updated", "upgraded", {
      id: upgraded.id,
      object: "subscription",
      customer: customerA.id,
    });
    row = await local(db, userA);
    assert(row?.plan === "professional", "Professional upgrade was not synchronized.");
    checks.push("Starter to Professional upgrade synchronized");

    stage = "downgrade";
    const downgraded = await stripe.subscriptions.update(activeStarter.id, {
      items: [{ id: upgraded.items.data[0].id, price: starterPrice.id, quantity: 1 }],
      proration_behavior: "none",
      metadata: { user_id: userA, zenvio_lifecycle_run: run },
    });
    await signedDelivery(request, stripe, secret, run, userA, "customer.subscription.updated", "downgraded", {
      id: downgraded.id,
      object: "subscription",
      customer: customerA.id,
    });
    row = await local(db, userA);
    assert(row?.plan === "starter", "Professional downgrade was not synchronized.");
    checks.push("Professional to Starter downgrade synchronized");

    stage = "team";
    const team = await stripe.subscriptions.update(activeStarter.id, {
      items: [{ id: downgraded.items.data[0].id, price: businessPrice.id, quantity: 1 }],
      proration_behavior: "none",
      metadata: { user_id: userA, zenvio_lifecycle_run: run },
    });
    await signedDelivery(request, stripe, secret, run, userA, "customer.subscription.updated", "team3", {
      id: team.id,
      object: "subscription",
      customer: customerA.id,
    });
    row = await local(db, userA);
    assert(row?.plan === "business", "Team plan was not synchronized.");
    assert(row?.seats === 3, "Team did not include three seats.");
    checks.push("Team base plan synchronized with three included seats");

    stage = "team_seat";
    const teamWithSeat = await stripe.subscriptions.update(team.id, {
      items: [
        { id: team.items.data[0].id, price: businessPrice.id, quantity: 1 },
        { price: extraPrice.id, quantity: 1 },
      ],
      proration_behavior: "none",
      metadata: { user_id: userA, zenvio_lifecycle_run: run },
    });
    await signedDelivery(request, stripe, secret, run, userA, "customer.subscription.updated", "team4", {
      id: teamWithSeat.id,
      object: "subscription",
      customer: customerA.id,
    });
    row = await local(db, userA);
    assert(row?.plan === "business", "Fourth-seat Team plan was not synchronized.");
    assert(row?.seats === 4, "Fourth paid seat was not synchronized.");
    checks.push("Fourth Team seat synchronized as one paid extra seat");

    stage = "portal";
    const portal = await stripe.billingPortal.sessions.create({
      customer: customerA.id,
      return_url: "https://gozenvio.com/app/billing",
    });
    assert(/^https:\/\//.test(portal.url), "Billing Portal session URL was not created.");
    checks.push("Billing Portal session created");

    stage = "invoices";
    const invoices = await stripe.invoices.list({ customer: customerA.id, limit: 10 });
    assert(invoices.data.length > 0, "No test invoice was available.");
    assert(
      invoices.data.some((invoice) => Boolean(invoice.hosted_invoice_url)),
      "No hosted invoice URL was available.",
    );
    checks.push("Invoice history and hosted invoice access verified");

    stage = "admin_reporting";
    const adminProjection = (
      await db.query(
        'SELECT u.id,coalesce(s.plan,\'free\') plan,private.effective_plan(u.id) effective_plan,s.status,s.seats FROM public."user" u LEFT JOIN private.subscriptions s ON s.user_id=u.id WHERE u.id=$1',
        [userA],
      )
    ).rows[0];
    assert(adminProjection?.effective_plan === "business", "Admin reporting did not resolve Team.");
    assert(adminProjection?.seats === 4, "Admin reporting did not show four seats.");
    checks.push("Master Admin subscription projection verified");

    stage = "grace_subscription";
    const clock = await stripe.testHelpers.testClocks.create({
      frozen_time: Math.floor(Date.now() / 1000),
      name: `Zenvio lifecycle ${suffix}`,
    });
    createdClocks.push(clock.id);
    const customerB = await createCustomer(userB, "Zenvio lifecycle recovery", "recovery", clock.id);
    const graceSub = await stripe.subscriptions.create({
      customer: customerB.id,
      items: [{ price: starterPrice.id, quantity: 1 }],
      metadata: { user_id: userB, zenvio_lifecycle_run: run },
      payment_behavior: "allow_incomplete",
    });
    if (graceSub.status === "incomplete") {
      const open = await stripe.invoices.list({ customer: customerB.id, status: "open", limit: 1 });
      if (open.data[0]) await stripe.invoices.pay(open.data[0].id);
    }
    const activeGrace = await waitForSubscription(stripe, graceSub.id, ["active", "trialing"]);
    await signedDelivery(request, stripe, secret, run, userB, "customer.subscription.created", "grace_created", {
      id: activeGrace.id,
      object: "subscription",
      customer: customerB.id,
    });

    stage = "grace_advance";
    const failedPaymentMethod = await stripe.paymentMethods.attach("pm_card_chargeCustomerFail", {
      customer: customerB.id,
    });
    await stripe.customers.update(customerB.id, {
      invoice_settings: { default_payment_method: failedPaymentMethod.id },
    });
    await stripe.testHelpers.testClocks.advance(clock.id, {
      frozen_time: Math.floor(Date.now() / 1000) + 32 * 24 * 60 * 60,
    });
    await waitForClock(stripe, clock.id);
    const pastDue = await waitForSubscription(stripe, activeGrace.id, ["past_due", "unpaid"], 20000);
    assert(pastDue.status === "past_due", "Failed renewal did not enter past_due grace.");
    const failedInvoice = pastDue.latest_invoice;
    const failedInvoiceId = typeof failedInvoice === "string" ? failedInvoice : failedInvoice?.id;
    await signedDelivery(request, stripe, secret, run, userB, "invoice.payment_failed", "grace_failed", {
      id: failedInvoiceId || `in_${suffix}`,
      object: "invoice",
      customer: customerB.id,
      parent: { subscription_details: { subscription: activeGrace.id } },
    });
    row = await local(db, userB);
    assert(row?.status === "past_due", "Past-due state was not synchronized.");
    assert(row?.plan === "starter", "Past-due grace did not preserve Starter.");
    assert(row?.grace_period_ends_at, "Past-due grace deadline was not recorded.");
    checks.push("Past-due grace period synchronized");

    stage = "recovery";
    const goodPaymentMethod = await stripe.paymentMethods.attach("pm_card_visa", {
      customer: customerB.id,
    });
    await stripe.customers.update(customerB.id, {
      invoice_settings: { default_payment_method: goodPaymentMethod.id },
    });
    const openInvoice = await stripe.invoices.list({ customer: customerB.id, status: "open", limit: 1 });
    assert(openInvoice.data[0], "No open invoice was available for recovery.");
    await stripe.invoices.pay(openInvoice.data[0].id);
    const recovered = await waitForSubscription(stripe, activeGrace.id, ["active", "trialing"]);
    await signedDelivery(request, stripe, secret, run, userB, "invoice.paid", "recovered", {
      id: openInvoice.data[0].id,
      object: "invoice",
      customer: customerB.id,
      parent: { subscription_details: { subscription: recovered.id } },
    });
    row = await local(db, userB);
    assert(row?.status === "active", "Payment recovery did not restore active status.");
    assert(row?.plan === "starter", "Payment recovery did not restore Starter.");
    assert(!row?.grace_period_ends_at, "Payment recovery did not clear the grace deadline.");
    checks.push("Payment recovery restored active Starter access");

    stage = "cancellation";
    const canceling = await stripe.subscriptions.update(recovered.id, {
      cancel_at_period_end: true,
      metadata: { user_id: userB, zenvio_lifecycle_run: run },
    });
    await signedDelivery(request, stripe, secret, run, userB, "customer.subscription.updated", "canceling", {
      id: canceling.id,
      object: "subscription",
      customer: customerB.id,
    });
    await stripe.testHelpers.testClocks.advance(clock.id, {
      frozen_time: Math.floor(Date.now() / 1000) + 64 * 24 * 60 * 60,
    });
    await waitForClock(stripe, clock.id);
    const canceled = await waitForSubscription(stripe, recovered.id, ["canceled"], 20000);
    await signedDelivery(request, stripe, secret, run, userB, "customer.subscription.deleted", "canceled", {
      id: canceled.id,
      object: "subscription",
      customer: customerB.id,
    });
    row = await local(db, userB);
    assert(row?.status === "canceled", "Cancellation was not synchronized.");
    assert(row?.plan === "free", "Canceled subscription retained paid entitlement.");
    checks.push("Cancellation and period-end expiration removed paid access");

    stage = "isolation";
    const primary = await local(db, userA);
    assert(primary?.plan === "business" && primary?.seats === 4, "Recovery fixture changed the primary tenant.");
    assert(primary?.customer_id === customerA.id, "Tenant isolation was not preserved.");
    checks.push("Tenant isolation preserved across fixture accounts");

    stage = "record";
    const detail = {
      scope: "application_subscription_lifecycle",
      runId: run,
      mode: "test",
      checks,
      completedAt: new Date().toISOString(),
    };
    await db.query(
      "INSERT INTO private.operation_log(actor_id,action,details) SELECT $1,'billing_lifecycle_acceptance_passed',$2 WHERE NOT EXISTS(SELECT 1 FROM private.operation_log WHERE action='billing_lifecycle_acceptance_passed' AND details->>'runId'=$3)",
      [token, JSON.stringify(detail), run],
    );
    return Response.json({ ok: true, runId: run, checks, message: "Full application billing lifecycle acceptance passed in Stripe test mode." });
  } catch (error) {
    if (error instanceof ApiError) return failure(error);
    return Response.json(
      {
        error: "Full application lifecycle acceptance failed.",
        stage,
        detail: (error instanceof Error ? error.message : "Unknown error").slice(0, 300),
      },
      { status: 500 },
    );
  } finally {
    const db = getPool();
    for (const userId of fixtureUsers) {
      try {
        await db.query("DELETE FROM private.subscription_revenue_snapshots WHERE user_id=$1", [userId]);
        await db.query("DELETE FROM public.\"user\" WHERE id=$1", [userId]);
      } catch {
        console.error("Lifecycle fixture user cleanup needs review.");
      }
    }
    for (const priceId of createdPrices) {
      try {
        const price = await new Stripe(await integrationValue("STRIPE_SANDBOX_SECRET_KEY"), {
          timeout: 15000,
        }).prices.retrieve(priceId);
        await new Stripe(await integrationValue("STRIPE_SANDBOX_SECRET_KEY"), {
          timeout: 15000,
        }).prices.update(priceId, { active: false, metadata: { zenvio_lifecycle_run: "", ...(price.metadata || {}) } });
        await db.query("DELETE FROM private.subscription_price_history WHERE stripe_price_id=$1", [priceId]);
      } catch {
        console.error("Lifecycle test price cleanup needs review.");
      }
    }
    for (const productId of createdProducts) {
      try {
        await new Stripe(await integrationValue("STRIPE_SANDBOX_SECRET_KEY"), {
          timeout: 15000,
        }).products.update(productId, { active: false });
      } catch {
        console.error("Lifecycle test product cleanup needs review.");
      }
    }
    for (const customerId of createdCustomers) {
      try {
        await new Stripe(await integrationValue("STRIPE_SANDBOX_SECRET_KEY"), {
          timeout: 15000,
        }).customers.del(customerId);
      } catch {
        console.error("Lifecycle test customer cleanup needs review.");
      }
    }
    for (const clockId of createdClocks) {
      try {
        await new Stripe(await integrationValue("STRIPE_SANDBOX_SECRET_KEY"), {
          timeout: 15000,
        }).testHelpers.testClocks.del(clockId);
      } catch {
        console.error("Lifecycle test clock cleanup needs review.");
      }
    }
  }
}
