/**
 * Paid-access resolution shared by webhook synchronization and entitlement
 * reads.
 *
 * Stripe retries a failed renewal for several days. The customer keeps the paid
 * plan during that window, but the grace deadline is anchored to the first
 * `past_due` event so later retry webhooks cannot extend access indefinitely.
 */
export const DEFAULT_PAST_DUE_GRACE_DAYS = 7;
const MIN_GRACE_DAYS = 1;
const MAX_GRACE_DAYS = 90;

/** Configured retry window; invalid values fall back to the safe default. */
export function pastDueGraceDays(raw = process.env.BILLING_PAST_DUE_GRACE_DAYS) {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return DEFAULT_PAST_DUE_GRACE_DAYS;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_PAST_DUE_GRACE_DAYS;
  return Math.min(MAX_GRACE_DAYS, Math.max(MIN_GRACE_DAYS, Math.floor(parsed)));
}

/** End of the grace window for a subscription that just entered `past_due`. */
export function graceDeadline(now = new Date(), days = pastDueGraceDays()) {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

function timestamp(value) {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

/**
 * Resolve the plan that may be granted from a Stripe subscription row.
 * `active` and `trialing` always grant the mapped plan. `past_due` grants it
 * only until the stored grace deadline. Every terminal state is Free.
 */
export function planForSubscription(subscription, now = new Date()) {
  const mappedPlan = String(subscription.plan || "").trim();
  if (!mappedPlan || mappedPlan === "free") return "free";
  if (subscription.status === "active" || subscription.status === "trialing") {
    return mappedPlan;
  }
  if (subscription.status === "past_due") {
    const deadline = timestamp(subscription.gracePeriodEndsAt);
    return deadline !== null && deadline > now.getTime() ? mappedPlan : "free";
  }
  return "free";
}
