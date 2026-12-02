import { subscriptionRevenue } from "./launch/revenue";
import type Stripe from "stripe";
import type { PoolClient } from "pg";
import { getPool } from "./db";
import { stripeClient } from "./billing";
import {
  CATALOG_ID,
  PLAN_ALLOWANCES,
  isTeamPlan,
  planId,
} from "./pricing-catalog.mjs";
import { rewardReferralOnPaidSubscription } from "./referrals";
import { ApiError } from "./server";
import {
  graceDeadline,
  planForSubscription,
} from "./subscription-entitlement.mjs";
export async function saveSubscription(
  client: PoolClient,
  subscription: Stripe.Subscription,
  userId: string,
) {
  const activeOrTrialing = ["active", "trialing"].includes(subscription.status);
  const revenue=subscriptionRevenue(subscription);
  await client.query(`insert into private.subscription_revenue_snapshots(user_id,subscription_id,currency,mrr_cents,status,complete,issue)
    values($1,$2,$3,$4,$5,$6,$7) on conflict(user_id) do update set subscription_id=$2,currency=$3,mrr_cents=$4,status=$5,complete=$6,issue=$7,reconciled_at=now()`,
    [userId,revenue.subscriptionId,revenue.currency,revenue.mrrCents,revenue.status,revenue.complete,revenue.issue]);
  const items = subscription.items.data;
  const mappings = (await client.query(
    "SELECT plan,period,stripe_price_id,catalog_version FROM private.subscription_prices WHERE stripe_price_id=ANY($1::text[]) UNION SELECT plan,period,stripe_price_id,catalog_version FROM private.subscription_price_history WHERE stripe_price_id=ANY($1::text[])",
    [items.map((item) => item.price.id)],
  )).rows;
  /** Sellable base plans, including retired ids still present on older subscriptions. */
  const isPackagedMapping = (m: { plan: string; catalog_version?: string | null }) =>
    ["starter", "professional", "business", "individual", "team"].includes(m.plan);
  const base = items.find((item) =>
    mappings.some((m) => m.stripe_price_id === item.price.id && isPackagedMapping(m)),
  );
  const legacy = items[0];
  const mapping = mappings.find((m) => m.stripe_price_id === (base || legacy)?.price.id);
  const mappedPlan = String(mapping?.plan || subscription.metadata.plan || "");
  let seats = legacy?.quantity || 1;
  if (mapping && isPackagedMapping(mapping)) {
    if (!base || base.quantity !== 1) throw new Error("Invalid base subscription quantity.");
    const extras = items.filter((item) => item !== base);
    const singleSeat = mappedPlan === "individual" || mappedPlan === "starter" || mappedPlan === "professional";
    if (extras.length > 1 || (singleSeat && extras.length)) throw new Error("Invalid subscription items.");
    const extra = extras[0];
    const extraMap = extra && mappings.find((m) => m.stripe_price_id === extra.price.id);
    const expectedExtra = isTeamPlan(mappedPlan) ? ["business_extra", "team_extra"] : [];
    if (
      extra &&
      (!extraMap || !expectedExtra.includes(extraMap.plan) ||
        extraMap.period !== mapping.period ||
        !Number.isInteger(extra.quantity) ||
        extra.quantity! < 1 ||
        extra.quantity! > 997)
    ) {
      throw new Error("Invalid additional seat price or quantity.");
    }
    seats = isTeamPlan(mappedPlan) ? 3 + (extra?.quantity || 0) : 1;
  } else if (["individual", "team", "starter", "professional", "business"].includes(mappedPlan)) {
    // Metadata cannot forge a packaged plan without a mapped Stripe base price.
    // Legacy solo `business` (and other grandfathered ids) keep quantity-based seats.
    throw new Error("Invalid base subscription quantity.");
  }
  const end = (base || legacy)?.current_period_end;
  // Provenance only: stored history keeps the catalog id it was written with.
  const version = mapping?.catalog_version || CATALOG_ID;
  const catalogEnvelope = PLAN_ALLOWANCES[planId(mappedPlan) as keyof typeof PLAN_ALLOWANCES]?.envelopes ?? null;
  const discounts = (subscription.discounts || []).filter(d=>typeof d !== "string");
  const promoEnd = discounts.reduce((end,d)=>Math.max(end,d.end||0),0);
  const monthlyAmount = mapping?.period === "monthly" && items.every(i=>Number.isInteger(i.price.unit_amount)) ? items.reduce((n,i)=>n+i.price.unit_amount!*(i.quantity||1),0) : null;
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["entitlements:"+userId]);
  const paidPlans = [
    "pro",
    "business",
    "teams",
    "individual",
    "team",
    "starter",
    "professional",
    "enterprise",
  ];
  const now = new Date();
  const pastDue = subscription.status === "past_due";
  // Read the existing deadline before writing. A later retry webhook must not
  // move the deadline forward: the first failed payment starts one fixed window.
  const priorGrace = pastDue
    ? (
        await client.query(
          "SELECT past_due_since,grace_period_ends_at FROM private.subscriptions WHERE user_id=$1",
          [userId],
        )
      ).rows[0]
    : null;
  const graceEndsAt = pastDue
    ? new Date(priorGrace?.grace_period_ends_at || graceDeadline(now))
    : null;
  const mappedPaidPlan = paidPlans.includes(mappedPlan) ? mappedPlan : "free";
  const plan = planForSubscription(
    {
      plan: mappedPaidPlan,
      status: subscription.status,
      gracePeriodEndsAt: graceEndsAt,
    },
    now,
  );
  await client.query(
    "UPDATE private.subscriptions SET catalog_version=$8,promotion_ends_at=$9,monthly_amount_cents=$10,envelope_allowance=COALESCE($11,envelope_allowance),subscription_id=$1,plan=$2,status=$3,current_period_end=$4,cancel_at_period_end=$5,seats=$7,past_due_since=CASE WHEN $3='past_due' THEN COALESCE(past_due_since,$12::timestamptz) ELSE NULL END,grace_period_ends_at=CASE WHEN $3='past_due' THEN COALESCE(grace_period_ends_at,$13::timestamptz) ELSE NULL END,updated_at=now() WHERE user_id=$6",
    [
      subscription.id,
      plan,
      subscription.status,
      end ? new Date(end * 1000) : null,
      subscription.cancel_at_period_end,
      userId,
      seats, version, promoEnd ? new Date(promoEnd*1000) : null, monthlyAmount, catalogEnvelope,
      pastDue ? now : null,
      graceEndsAt,
    ],
  );
  if (
    activeOrTrialing &&
    ["individual", "team", "starter", "professional", "business"].includes(plan)
  ) {
    await rewardReferralOnPaidSubscription(client, userId);
  }
}
export async function changeSubscription(
  userId: string,
  cancel: boolean,
  actor: string,
  reason: string,
) {
  const stripe = await stripeClient(),
    client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["billing:"+userId]);
    const { rows } = await client.query(
      "SELECT customer_id,subscription_id FROM private.subscriptions WHERE user_id=$1",
      [userId],
    );
    const local = rows[0];
    if (!local?.subscription_id)
      throw new ApiError("This account has no paid subscription.", 404);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `subscription:${local.subscription_id}`,
    ]);
    const current = await stripe.subscriptions.retrieve(local.subscription_id,{expand:["discounts"]});
    const customer =
      typeof current.customer === "string"
        ? current.customer
        : current.customer.id;
    if (customer !== local.customer_id || current.metadata.user_id !== userId)
      throw new ApiError("Subscription ownership could not be verified.", 409);
    if (!["active", "trialing", "past_due", "unpaid"].includes(current.status))
      throw new ApiError(
        "This subscription cannot be changed. Review its billing status first.",
        409,
      );
    const updated = await stripe.subscriptions.update(current.id, {
      cancel_at_period_end: cancel,
    });
    await saveSubscription(client, updated, userId);
    await client.query(
      "INSERT INTO private.operation_log(actor_id,action,details) VALUES($1,$2,$3)",
      [
        actor,
        cancel ? "subscription-cancel" : "subscription-resume",
        JSON.stringify({ userId, reason }),
      ],
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
export async function billingDetails(userId: string) {
  const { rows } = await getPool().query(
    "SELECT customer_id,subscription_id FROM private.subscriptions WHERE user_id=$1",
    [userId],
  );
  if (!rows[0]?.customer_id) return { invoices: [], hasMore: false };
  const stripe = await stripeClient();
  const invoices = await stripe.invoices.list({
    customer: rows[0].customer_id,
    limit: 12,
  });
  return {
    invoices: invoices.data.map((i) => ({
      id: i.id,
      number: i.number,
      status: i.status,
      amountPaid: i.amount_paid,
      amountDue: i.amount_due,
      currency: i.currency,
      created: i.created,
      url: i.hosted_invoice_url,
    })),
    hasMore: invoices.has_more,
  };
}
