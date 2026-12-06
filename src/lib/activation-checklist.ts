/**
 * Production activation checklist.
 *
 * Pure assembly of the go-live items Master Admin needs before paid
 * enrollment opens. Every input is a boolean or a non-secret status: no key,
 * signing secret or credential value ever reaches this module or its output.
 */

export type ActivationStatus = "ready" | "blocked" | "pending";

export type ActivationItem = {
  id: string;
  label: string;
  status: ActivationStatus;
  detail: string;
  ownerAction?: string;
};

export type ActivationChecklistInput = {
  /** production | preview | development */
  environment: "production" | "preview" | "development";
  stripeKeyConfigured: boolean;
  stripeKeyMode: "test" | "live" | "unknown";
  webhookSecretConfigured: boolean;
  webhookEndpoint: {
    found: boolean;
    status: string | null;
    coverage: { covered: boolean; missing: string[] };
  } | null;
  pricesMapped: boolean;
  billingValidated: boolean;
  sandboxAccepted: boolean;
  enrollmentEnabled: boolean;
  migrations: {
    applied: number;
    latest: string | null;
    catalogApplied: boolean;
    paymentRecoveryApplied: boolean;
  };
  emailReady: boolean;
  featuresEnforced: boolean;
  checkoutEnabled: boolean;
  portalReady: boolean;
};

const liveMode = (input: ActivationChecklistInput) =>
  input.stripeKeyMode === "live" && input.environment === "production";

export function buildActivationChecklist(
  input: ActivationChecklistInput,
): ActivationItem[] {
  const keyMatches =
    input.stripeKeyMode === "live"
      ? input.environment === "production"
      : input.stripeKeyMode === "test"
        ? input.environment !== "production"
        : false;

  const webhook = input.webhookEndpoint;
  const eventsStatus: ActivationStatus = webhook?.found
    ? webhook.coverage.covered
      ? "ready"
      : "blocked"
    : "pending";

  return [
    {
      id: "stripe_keys",
      label: "Stripe secret key matches this deployment",
      status: !input.stripeKeyConfigured ? "blocked" : keyMatches ? "ready" : "blocked",
      detail: !input.stripeKeyConfigured
        ? "No Stripe secret key is stored."
        : keyMatches
          ? liveMode(input)
            ? "A live key is configured for production."
            : "A test key is configured for a non-production deployment."
          : "The key mode does not match this deployment environment.",
      ownerAction: !input.stripeKeyConfigured
        ? "Store the Stripe secret key in Admin → Connections (Integration Vault)."
        : keyMatches
          ? undefined
          : "Store a live key for production, or a test key for preview/development.",
    },
    {
      id: "webhook_secret",
      label: "Webhook signing secret stored",
      status: input.webhookSecretConfigured ? "ready" : "blocked",
      detail: input.webhookSecretConfigured
        ? "Deliveries are signature-verified before processing."
        : "No webhook signing secret is stored, so all deliveries fail closed.",
      ownerAction: input.webhookSecretConfigured
        ? undefined
        : "Copy the signing secret of the existing endpoint into Admin → Connections.",
    },
    {
      id: "webhook_events",
      label: "Existing endpoint subscribes to every required event",
      status: eventsStatus,
      detail: !webhook?.found
        ? "The billing endpoint could not be found in the connected Stripe account."
        : webhook.coverage.covered
          ? "All required events are enabled on the existing endpoint."
          : `Missing events: ${webhook.coverage.missing.join(", ")}.`,
      ownerAction:
        eventsStatus === "ready"
          ? undefined
          : "Add the missing events to the existing /api/billing/webhook endpoint in Stripe. Do not create a second endpoint.",
    },
    {
      id: "price_mappings",
      label: "All eight canonical prices are mapped",
      status: input.pricesMapped ? "ready" : "blocked",
      detail: input.pricesMapped
        ? "Every sellable plan resolves to a monthly and annual Stripe price."
        : "One or more plan/period mappings are missing.",
      ownerAction: input.pricesMapped
        ? undefined
        : "Run the idempotent catalog sync for the existing Stripe products.",
    },
    {
      id: "billing_validated",
      label: "Billing acceptance flag set",
      status: input.billingValidated ? "ready" : "blocked",
      detail: input.billingValidated
        ? "BILLING_VALIDATED is true."
        : "BILLING_VALIDATED is not true, so enrollment stays closed.",
      ownerAction: input.billingValidated
        ? undefined
        : "Set BILLING_VALIDATED=true after Stripe test-mode acceptance.",
    },
    {
      id: "sandbox_acceptance",
      label: "Stripe sandbox lifecycle acceptance recorded",
      status: input.sandboxAccepted ? "ready" : "blocked",
      detail: input.sandboxAccepted
        ? "A recorded sandbox run created, changed, failed, recovered and canceled a subscription."
        : "No recent sandbox lifecycle acceptance is recorded.",
      ownerAction: input.sandboxAccepted
        ? undefined
        : "Run the Stripe sandbox acceptance in Master Admin and verify signed webhook receipt.",
    },
    {
      id: "migrations",
      label: "Production migrations applied",
      status:
        input.migrations.applied > 0 &&
        input.migrations.catalogApplied &&
        input.migrations.paymentRecoveryApplied
          ? "ready"
          : "blocked",
      detail:
        input.migrations.applied > 0
          ? `${input.migrations.applied} migrations applied; latest ${input.migrations.latest ?? "unknown"}.`
          : "No applied migrations were found.",
      ownerAction:
        input.migrations.applied > 0 &&
        input.migrations.catalogApplied &&
        input.migrations.paymentRecoveryApplied
          ? undefined
          : "Apply pending migrations, including 110_single_billing_catalog.sql and 111_billing_payment_recovery.sql, before enabling enrollment.",
    },
    {
      id: "email_delivery",
      label: "Verification email delivery configured",
      status: input.emailReady ? "ready" : "blocked",
      detail: input.emailReady
        ? "A Resend key and verified sender are configured."
        : "Email delivery is not configured, so new signups fail closed.",
      ownerAction: input.emailReady
        ? undefined
        : "Configure RESEND_API_KEY and a verified AUTH_EMAIL_FROM sender, then send a real verification email.",
    },
    {
      id: "entitlements",
      label: "Server-side feature entitlements enforced",
      status: input.featuresEnforced ? "ready" : "blocked",
      detail: input.featuresEnforced
        ? "Capacity, allowance and plan gates are resolved from the canonical catalog on the server."
        : "The feature matrix could not be loaded.",
      ownerAction: input.featuresEnforced
        ? undefined
        : "Restore the canonical feature matrix before opening enrollment.",
    },
    {
      id: "checkout",
      label: "Checkout ready",
      status: input.checkoutEnabled ? "ready" : "blocked",
      detail: input.checkoutEnabled
        ? "Every readiness gate passes and checkout can create sessions."
        : "At least one readiness gate is still failing.",
      ownerAction: input.checkoutEnabled
        ? undefined
        : "Resolve the remaining billing readiness blockers shown above.",
    },
    {
      id: "portal",
      label: "Customer billing portal available",
      status: input.portalReady ? "ready" : "blocked",
      detail: input.portalReady
        ? "Portal sessions use the account's Stripe billing portal configuration."
        : "Stripe is not connected, so portal sessions cannot be created.",
      ownerAction: input.portalReady
        ? undefined
        : "Connect Stripe and enable the billing portal in the Stripe dashboard.",
    },
    {
      id: "enrollment",
      label: "Paid enrollment open",
      status: input.enrollmentEnabled ? "ready" : "blocked",
      detail: input.enrollmentEnabled
        ? "Customers can start a paid subscription."
        : "Paid enrollment is closed. Existing subscriptions are unaffected.",
      ownerAction: input.enrollmentEnabled
        ? undefined
        : "Only after every other item is ready, open enrollment in Master Admin.",
    },
  ];
}

export function activationSummary(items: ActivationItem[]) {
  const ready = items.filter((item) => item.status === "ready").length;
  const blocked = items.filter((item) => item.status === "blocked").length;
  const pending = items.filter((item) => item.status === "pending").length;
  return {
    ready,
    blocked,
    pending,
    total: items.length,
    // Unknown evidence is not a pass: both blocked and unverified items keep
    // activation incomplete until they can be read.
    complete: blocked === 0 && pending === 0,
  };
}
