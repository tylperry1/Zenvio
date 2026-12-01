/**
 * Stripe webhook event contract.
 *
 * This is the one list of events the billing webhook endpoint must receive.
 * It is kept next to the handler contract so registration, retry support and
 * the Master Admin readiness screen can never drift from the events the
 * processor actually understands.
 *
 * The endpoint itself is created in Stripe by the owner. This file only
 * verifies that the existing endpoint is subscribed to every required event;
 * it never creates, edits or recreates an endpoint.
 */

/** Every event type the billing webhook processor handles. */
export const REQUIRED_WEBHOOK_EVENTS = Object.freeze([
  // Checkout lifecycle
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.expired",
  "checkout.session.async_payment_failed",
  // Subscription lifecycle
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  // Invoices and payments
  "invoice.paid",
  "invoice.payment_succeeded",
  "invoice.payment_failed",
  "charge.failed",
  "charge.refunded",
  "payment_intent.succeeded",
  // Customer record
  "customer.updated",
]);

/**
 * The seven events that were missing from the existing production endpoint.
 * Kept as a named list so the activation checklist can call them out.
 */
export const RECENTLY_ADDED_WEBHOOK_EVENTS = Object.freeze([
  "checkout.session.expired",
  "checkout.session.async_payment_failed",
  "charge.failed",
  "invoice.payment_succeeded",
  "customer.updated",
  "customer.subscription.paused",
  "customer.subscription.resumed",
]);

/** Path of the one production webhook endpoint. Never a second endpoint. */
export const BILLING_WEBHOOK_PATH = "/api/billing/webhook";

/**
 * Compare the events enabled on a Stripe endpoint with the required contract.
 * Extra enabled events are reported but never treated as a failure.
 */
export function webhookEventCoverage(enabledEvents) {
  const enabled = [...new Set((Array.isArray(enabledEvents) ? enabledEvents : []).map(String))];
  const enabledSet = new Set(enabled);
  const missing = REQUIRED_WEBHOOK_EVENTS.filter((type) => !enabledSet.has(type));
  const extra = enabled.filter(
    (type) => !REQUIRED_WEBHOOK_EVENTS.includes(type),
  );
  return {
    required: [...REQUIRED_WEBHOOK_EVENTS],
    enabled: enabled.sort(),
    missing,
    extra,
    covered: missing.length === 0,
  };
}

/** Find the existing billing endpoint among the account's webhook endpoints. */
export function selectWebhookEndpoint(endpoints, path = BILLING_WEBHOOK_PATH) {
  const list = Array.isArray(endpoints) ? endpoints : [];
  return (
    list.find((endpoint) =>
      String(endpoint?.url || "")
        .split("?")[0]
        .endsWith(path),
    ) || null
  );
}

/** Safe summary of the endpoint for admins. Never includes a signing secret. */
export function webhookEndpointReport(endpoint) {
  if (!endpoint) {
    return {
      found: false,
      id: null,
      url: null,
      status: null,
      coverage: webhookEventCoverage([]),
    };
  }
  return {
    found: true,
    id: typeof endpoint.id === "string" ? endpoint.id : null,
    url: typeof endpoint.url === "string" ? endpoint.url : null,
    status: typeof endpoint.status === "string" ? endpoint.status : null,
    coverage: webhookEventCoverage(endpoint.enabled_events),
  };
}
