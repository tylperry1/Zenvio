import {
  billingLifecycleAccepted,
  launchControls,
  sandboxAccepted,
} from "./launch-controls";
import { databaseConfigured, getPool } from "./db";
import { integrationValue } from "./platform-settings";
import { stripeDeploymentEnvironment, stripeKeyMode, stripeKeyProblem } from "./stripe-environment";
import { CATALOG_ID, SELLABLE_PLANS } from "./pricing-catalog.mjs";
import {
  LIVE_BILLING_WEBHOOK_ID,
  LIVE_BILLING_WEBHOOK_URL,
  selectWebhookEndpoint,
  webhookEndpointReport,
} from "./webhook-events.mjs";

/**
 * One paid-checkout readiness check.
 *
 * Ready means: a Stripe key that matches this deployment, a webhook signing
 * secret, every plan mapped in Stripe for both periods, the launch checkout
 * switch on, a recorded Stripe test acceptance, and the single billing
 * validation flag. Anything missing closes checkout.
 */
const REQUIRED = SELLABLE_PLANS.flatMap((plan) => [
  [plan.id, "monthly"],
  [plan.id, "annual"],
]) as [string, string][];

const unavailable = (reason: string) => ({
  connected: false,
  pricesReady: false,
  webhookConfigured: false,
  checkoutEnabled: false,
  blockers: [reason],
});

export function webhookCoverageProblem(endpoint: ReturnType<typeof webhookEndpointReport>) {
  if (!endpoint.found) return "Stripe webhook endpoint was not found. Restore the existing endpoint.";
  if (endpoint.status !== "enabled")
    return "Stripe webhook endpoint is not enabled. Enable the existing endpoint.";
  if (!endpoint.coverage.covered)
    return `Stripe webhook endpoint is missing required events: ${endpoint.coverage.missing.join(", ")}.`;
  return null;
}

/**
 * Read-only verification of the existing endpoint's event contract.
 *
 * Workbench event destinations are v2 objects. Listing them with the legacy
 * v1 webhookEndpoints API returns an empty list even when the destination is
 * enabled. Prefer v2 and retain a v1 fallback for older accounts.
 */
function safeStripeFailure(error: unknown) {
  if (!error || typeof error !== "object") return null;
  const value = error as {
    type?: unknown;
    code?: unknown;
    statusCode?: unknown;
    message?: unknown;
  };
  return {
    type: typeof value.type === "string" ? value.type : null,
    code: typeof value.code === "string" ? value.code : null,
    status: typeof value.statusCode === "number" ? value.statusCode : null,
    message: typeof value.message === "string" ? value.message.slice(0, 300) : null,
  };
}

export async function billingWebhookReadiness() {
  try {
    const { stripeClient } = await import("./billing");
    const stripe = await stripeClient();
    let endpoints: unknown[] = [];
    let v2Error: unknown = null;
    let legacyError: unknown = null;
    try {
      const destinations = await stripe.v2.core.eventDestinations.list({
        limit: 100,
        include: ["webhook_endpoint.url"],
      });
      endpoints = Array.isArray(destinations.data) ? destinations.data : [];
    } catch (error) {
      v2Error = error;
    }
    if (!endpoints.length) {
      try {
        const legacy = await stripe.webhookEndpoints.list({ limit: 100 });
        endpoints = Array.isArray(legacy.data) ? legacy.data : [];
      } catch (error) {
        legacyError = error;
      }
    }
    const production = stripeDeploymentEnvironment() === "production";
    return {
      ...webhookEndpointReport(
        selectWebhookEndpoint(endpoints, {
          id: production ? LIVE_BILLING_WEBHOOK_ID : null,
          url: production ? LIVE_BILLING_WEBHOOK_URL : null,
          livemode: production,
        }),
      ),
      lookupErrors: {
        v2: safeStripeFailure(v2Error),
        legacy: safeStripeFailure(legacyError),
      },
    };
  } catch (error) {
    return {
      ...webhookEndpointReport(null),
      lookupErrors: { client: safeStripeFailure(error), v2: null, legacy: null },
    };
  }
}

export async function billingReadiness() {
  if (!databaseConfigured()) return unavailable("Account database isn’t available");

  const [key, webhook, mappings] = await Promise.all([
    integrationValue("STRIPE_SECRET_KEY"),
    integrationValue("STRIPE_WEBHOOK_SECRET"),
    getPool().query(
      "SELECT plan, period FROM private.subscription_prices WHERE catalog_version=$1 AND plan = ANY($2::text[])",
      [CATALOG_ID, REQUIRED.map(([plan]) => plan)],
    ),
  ]);
  const pricesReady = REQUIRED.every(([plan, period]) =>
    mappings.rows.some((row) => row.plan === plan && row.period === period),
  );

  const blockers: string[] = [];
  if (!key) blockers.push("Stripe API credentials are missing");
  else if (stripeKeyProblem(stripeKeyMode(key), stripeDeploymentEnvironment()))
    blockers.push("Stripe credentials don’t match this deployment environment");
  if (!webhook) blockers.push("Stripe webhook signing secret is missing");
  if (!pricesReady) blockers.push("Stripe price mappings are incomplete");
  if (process.env.BILLING_VALIDATED !== "true")
    blockers.push("Billing acceptance is pending");
  if (!(await launchControls()).checkoutEnabled) blockers.push("Subscription checkout is disabled");
  if (!(await sandboxAccepted())) blockers.push("Stripe sandbox acceptance is pending");
  if (!(await billingLifecycleAccepted()))
    blockers.push("Full application billing acceptance is pending");
  if (key) {
    const webhookProblem = webhookCoverageProblem(await billingWebhookReadiness());
    if (webhookProblem) blockers.push(webhookProblem);
  }

  return {
    connected: Boolean(key),
    pricesReady,
    webhookConfigured: Boolean(webhook),
    checkoutEnabled: blockers.length === 0,
    blockers,
  };
}
