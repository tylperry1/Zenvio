/**
 * Feature-to-plan matrix.
 *
 * One authoritative answer to "which plan includes this product surface".
 * Every entry names the server control that actually enforces it:
 *
 * - `capacity`  a concurrent ceiling enforced by requireCapacity /
 *               requireContactCapacity before a record is created.
 * - `allowance` a monthly consumable metered by reserveSubscriptionUnits
 *               (or the envelope budget) before the provider call.
 * - `plan`      a hard plan gate enforced by requireFeature in the route.
 *
 * The matrix mirrors PLAN_LIMITS, PLAN_ALLOWANCES and PLAN_FEATURES from
 * pricing-catalog.mjs. It never introduces a second price or limit table.
 */
import { PLAN_LIMITS, planId } from "./pricing-catalog.mjs";

/** free < starter < professional < business < enterprise. */
export const PLAN_RANK = Object.freeze({
  free: 0,
  starter: 1,
  professional: 2,
  business: 3,
  enterprise: 4,
});

/**
 * Plan-differentiated product surfaces that the application enforces today.
 * `control` names the catalog value that bounds the feature.
 */
export const FEATURES = Object.freeze([
  Object.freeze({
    id: "bookings",
    label: "Bookings, booking pages and appointment records",
    minimumPlan: "free",
    enforcement: "capacity",
    control: "appointments · bookingPages · serviceTypes",
  }),
  Object.freeze({
    id: "calendarSync",
    label: "Connected calendars",
    minimumPlan: "free",
    enforcement: "capacity",
    control: "calendars",
  }),
  Object.freeze({
    id: "contacts",
    label: "CRM contacts and client records",
    minimumPlan: "free",
    enforcement: "capacity",
    control: "contacts",
  }),
  Object.freeze({
    id: "email",
    label: "Transactional and workflow email",
    minimumPlan: "free",
    enforcement: "allowance",
    control: "emails",
  }),
  Object.freeze({
    id: "storage",
    label: "Private workspace storage",
    minimumPlan: "free",
    enforcement: "allowance",
    control: "storageBytes",
  }),
  Object.freeze({
    id: "documents",
    label: "E-sign documents and templates",
    minimumPlan: "starter",
    enforcement: "allowance",
    control: "envelopes",
  }),
  Object.freeze({
    id: "automations",
    label: "Automation rules",
    minimumPlan: "starter",
    enforcement: "capacity",
    control: "workflows",
  }),
  Object.freeze({
    id: "aiAssistant",
    label: "Zenvio AI Assistant",
    minimumPlan: "starter",
    enforcement: "allowance",
    control: "aiCredits",
  }),
  Object.freeze({
    id: "videoMeetings",
    label: "Built-in video meetings",
    minimumPlan: "starter",
    enforcement: "allowance",
    control: "videoMinutes",
  }),
  Object.freeze({
    id: "textMessages",
    label: "Text-message reminders",
    minimumPlan: "starter",
    enforcement: "allowance",
    control: "smsSegments",
  }),
  Object.freeze({
    id: "reviews",
    label: "Verified client review requests",
    minimumPlan: "professional",
    enforcement: "plan",
    control: "plan",
  }),
  Object.freeze({
    id: "advancedPortal",
    label: "Advanced client portal",
    minimumPlan: "professional",
    enforcement: "plan",
    control: "plan",
  }),
  Object.freeze({
    id: "growthTools",
    label: "Growth tools and client balances",
    minimumPlan: "professional",
    enforcement: "plan",
    control: "plan",
  }),
  Object.freeze({
    id: "teamWorkspace",
    label: "Team workspace and shared schedules",
    minimumPlan: "business",
    enforcement: "plan",
    control: "seats",
  }),
  Object.freeze({
    id: "teamRoles",
    label: "Team roles and permissions",
    minimumPlan: "business",
    enforcement: "plan",
    control: "seats",
  }),
]);

/**
 * Surfaces advertised for a paid tier that do not have a separate paid server
 * endpoint yet. They are listed so activation reporting stays honest instead of
 * claiming an enforcement that does not exist. Nothing here is a price change.
 */
export const PENDING_PLAN_GATES = Object.freeze([
  Object.freeze({
    id: "campaigns",
    label: "Marketing campaigns",
    intendedPlan: "professional",
    surface:
      "There is no bulk-campaign endpoint; campaign-style email is governed by the email allowance.",
  }),
  Object.freeze({
    id: "analytics",
    label: "Advanced analytics",
    intendedPlan: "professional",
    surface:
      "Owner analytics are available on every plan; there is no separate paid analytics endpoint.",
  }),
  Object.freeze({
    id: "marketplace",
    label: "Marketplace integrations",
    intendedPlan: "professional",
    surface:
      "Studio and print-on-demand routes are not plan-gated; public storefront checkout stays open.",
  }),
  Object.freeze({
    id: "apiAccess",
    label: "Authenticated API access",
    intendedPlan: "professional",
    surface:
      "No public API credential surface exists yet, so there is nothing to gate.",
  }),
]);

const FEATURE_INDEX = Object.freeze(
  Object.fromEntries(FEATURES.map((feature) => [feature.id, feature])),
);

/** Resolve a feature record, or null for an unknown id. */
export function featureById(id) {
  return FEATURE_INDEX[String(id)] || null;
}

/** The lowest plan that includes a feature. Unknown ids report free. */
export function minimumPlanFor(id) {
  return featureById(id)?.minimumPlan || "free";
}

/** Numeric rank for a plan or retired plan id. Unknown plans rank as free. */
export function planRank(plan) {
  return PLAN_RANK[planId(plan)] ?? 0;
}

/** Whether a plan includes a feature. Unknown features are never granted. */
export function featureAllowed(plan, id) {
  const feature = featureById(id);
  if (!feature) return false;
  return planRank(plan) >= planRank(feature.minimumPlan);
}

/** Full access map for one plan, used by /api/usage and the billing screen. */
export function featureAccess(plan) {
  const rank = planRank(plan);
  return Object.fromEntries(
    FEATURES.map((feature) => [feature.id, rank >= PLAN_RANK[feature.minimumPlan]]),
  );
}

/** The matrix with a plan's access resolved, for admin and reporting. */
export function featureMatrix(plan) {
  return FEATURES.map((feature) => ({
    ...feature,
    allowed: featureAllowed(plan, feature.id),
  }));
}

/** Capacity ceilings are the catalog's, never a second table. */
export function catalogCapacity(plan) {
  return PLAN_LIMITS[planId(plan)] || PLAN_LIMITS.free;
}
