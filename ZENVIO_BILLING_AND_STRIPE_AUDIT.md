# Zenvio Billing and Stripe Audit

- Audit date: 2026-12-06
- Repository: `tylperry1/Zenvio`, branch `freebuff/7b634b9f79b7a73c242fdc3a`, HEAD `03be42e`
- Method: static source review, migration review, test review, anonymous production GETs only
- Paid enrollment was **not** enabled, no charge or subscription was created, no live Stripe settings were changed
- No Stripe key, webhook secret, or database was available in the audit environment

## 1. Scope and catalog under test

Owner-approved public catalog:

| Plan | Monthly | Annual | Seats |
|---|---|---|---|
| Starter | $9.99 | $95.88 | 1 |
| Professional | $19.99 | $191.88 | 1 |
| Team (`business`) | $34.99 | $335.88 | 3 included |
| Additional Team seat | $5.00 | $48.00 | 1 |

Verdict for the catalog definition itself: **the code constants match the approved prices** in
`src/lib/pricing-v4-catalog.mjs` (`pricingV4Offers`, `pricingV4ExtraSeat`) and the live price mapping
documented in `docs/stripe-live-catalog.md` / `scripts/link-live-stripe-catalog.sql`. No price drift was
found between those two artifacts for v4.

Legacy `2026-11-v3` Individual ($29.99) / Teams ($49.99 + $9.99 seat) remains in
`src/lib/subscription-offers.mjs` for grandfathered subscribers. That is a deliberate compatibility
catalog, not the current public catalog, but it creates documentation drift (BILL-02).

## 2. Findings

### BILL-01 — Admin "site-wide pricing" does not control the v4 public prices or v4 checkout
- **Severity:** MEDIUM
- **Category:** Billing configuration integrity / misleading admin control
- **Component:** `src/lib/admin-billing.ts`, `src/lib/public-pricing-surface.ts`, `src/lib/subscription-preview.ts`
- **Route:** `POST /api/admin/billing` (`publish`), `GET /pricing`, `GET /api/billing`, `POST /api/subscription-enroll`
- **Description:** The master-admin catalog publisher creates Stripe prices for
  `zenvio_<offer>_v3` and writes only `period='monthly'` rows
  (`src/lib/admin-billing.ts:173-202`). The v4 public page renders `pricingV4Offers` constants directly
  (`src/lib/public-pricing-surface.ts:90-113`, `src/components/public-pricing-v4.tsx`), and v4 checkout
  verifies against `pricingV4Offer` constants and the fixed `2026-11-v4` price mappings
  (`src/lib/subscription-preview.ts:146-159`). Publishing a new catalog therefore changes neither the
  v4 displayed price nor the v4 charged price.
- **Evidence:** `validateCatalog` only accepts three offers and only rewrites `monthly`
  (`src/lib/billing-catalog.ts`); publish hard-codes the `_v3` product suffix and monthly interval;
  v4 surfaces import the `.mjs` constants. `README.md` states Platform controls manages "site-wide USD
  plan prices", which overstates this control.
- **Reproduction (static):** publish a draft with Starter monthly = 1200, reload `/pricing` and the v4
  billing panel; both still show $9.99, and v4 checkout still verifies 999.
- **Actual vs expected:** Expected admin-published prices to be the single site-wide source. Actual:
  v3 admin catalog and v4 code/Stripe mappings are separate control planes.
- **Impact:** An owner can believe a price change is live when it is not, producing customer-facing
  quotes that differ from what is charged. No incorrect charge occurs because checkout re-verifies the
  constant and the mapped Stripe price.
- **Recommended correction:** Either (a) render v4 display from a published catalog record and verify
  checkout against it, or (b) label the admin screen explicitly as legacy v3 pricing and remove v4
  prices from its scope. Do not leave the "site-wide" claim.
- **Verification:** Confirmed by static analysis. Not tested against a live Stripe account.
- **Remediation:** Open.

### BILL-02 — Operational docs still declare the retired $29.99/$49.99 catalog as approved
- **Severity:** LOW
- **Category:** Documentation / operational billing risk
- **Component:** `docs/LAUNCH_OPERATIONS.md`
- **Description:** `docs/LAUNCH_OPERATIONS.md:7` says approved prices are "Individual $29.99/month,
  Teams $49.99/month ... and $9.99/additional seat" and "**No annual price is currently approved**".
  That contradicts the owner-approved v4 catalog, the public `/pricing` page, the Stripe live catalog
  document, and the v4 annual mappings.
- **Evidence:** `docs/LAUNCH_OPERATIONS.md:7` vs `src/lib/pricing-v4-catalog.mjs:47-71`,
  `docs/stripe-live-catalog.md:28-33`, `docs/PRICING_V4_ACTIVATION.md:7-8`.
- **Impact:** Support, finance, or an operator following the runbook can quote or manually invoice the
  wrong amount, or wrongly state annual billing is unavailable.
- **Recommended correction:** Rewrite the pricing paragraph to the v4 catalog and mark v3 as
  grandfathered-only; state annual availability explicitly.
- **Verification:** Confirmed (document comparison).
- **Remediation:** Open.

### BILL-03 — Annual prices cannot be edited or validated by the admin catalog publisher
- **Severity:** LOW
- **Category:** Pricing control asymmetry
- **Component:** `src/lib/billing-catalog.ts`, `src/lib/admin-billing.ts`
- **Description:** `validateCatalog` copies annual values from the code base offers and only accepts a
  `monthly` integer per offer. Publish creates monthly Stripe prices only. v4 annual prices are
  therefore code constants plus pre-linked Stripe price IDs, not editable operational data.
- **Impact:** A future price change requires a code change and re-provisioning rather than an admin
  action, and a monthly-only edit can leave the annual discount relationship un-reviewed. There is no
  lockout or mischarge today because v4 annual checkout verifies the exact mapped amount.
- **Recommended correction:** Validate and publish both periods together, or document annual pricing as
  release-managed and hide it from the admin editor.
- **Verification:** Confirmed (static).
- **Remediation:** Open.

### BILL-04 — v4 pricing CTA never deep-links a plan, even when v4 enrollment is open
- **Severity:** LOW
- **Category:** Conversion / stale gating copy
- **Component:** `src/components/public-pricing-v4.tsx`
- **Description:** The pricing cards always link to `/sign-up` or the join page with the comment that
  "auth + /api/subscription-enroll still only accept Individual/Teams". The enrollment route does
  accept Starter/Professional/Team when `PRICING_V4_VALIDATED` and the persisted switch are on
  (`src/app/api/subscription-enroll/route.ts`, `resolveChangeRequest`). The comment and behavior are
  stale relative to the implemented v4 path.
- **Impact:** When v4 opens, buyers cannot start from the plan they clicked; they must find Plan &
  billing after signup. Not a payment defect, but a lost-conversion and clarity defect.
- **Recommended correction:** When `canEnroll` is true, deep-link `/app/billing?plan=<id>&period=...`
  and preselect the reviewed plan; keep the generic link while preview-only.
- **Verification:** Confirmed (static; v4 enrollment was not executed).
- **Remediation:** Open.

### BILL-05 — Catalog validation permits economically inconsistent monthly prices
- **Severity:** LOW
- **Category:** Input validation / pricing integrity
- **Component:** `src/lib/billing-catalog.ts`
- **Description:** Monthly prices are accepted as any integer 1..1,000,000 cents. There is no
  comparison against the preserved annual amount, no maximum relative change, and no second-approver
  requirement. A draft can publish a monthly price far above the annual total (for example $500/month
  while annual remains $95.88) for the legacy catalog.
- **Impact:** A mistaken or malicious admin edit can publish a nonsensical public price. Publication is
  already master-admin only and idempotent, so likelihood is low.
- **Recommended correction:** Bound monthly to a sane multiple of the annual equivalent, require an
  explicit confirmation showing old vs new prices, and keep the audit record.
- **Verification:** Confirmed (static).
- **Remediation:** Open.

### BILL-06 — Resend email verification enablement is environment-only while sending is vault-aware
- **Severity:** LOW
- **Category:** Billing-adjacent account policy consistency
- **Component:** `src/lib/auth.ts`, `src/lib/mail.ts`, `src/lib/platform-settings.ts`
- **Description:** `requireEmailVerification: mailConfigured()` evaluates only
  `RESEND_API_KEY` + `AUTH_EMAIL_FROM` from the process environment at startup, while
  `sendAccountMail`/`mailReady` read the encrypted integration vault first. Configuring Resend in
  Platform controls therefore enables verification *emails* without enabling the verification
  *requirement*, unless the deployment env also has the keys.
- **Impact:** Accounts can be created and used with unverified email addresses despite the UI saying a
  verification email was sent. The README discloses that signup verification follows the deployment's
  original email environment, so this is a documented policy gap rather than a hidden one.
- **Recommended correction:** Decide the policy explicitly. If verification is required, persist the
  decision and enforce it server-side from the same source that sends mail, with a migration plan for
  existing accounts.
- **Verification:** Confirmed (static).
- **Remediation:** Open.

## 3. Controls that are implemented correctly (informational)

- **BILL-07 — Webhook authenticity and replay resistance.** `constructEvent` signature verification,
  1 MB body cap, test/live mode rejection (`stripeEventModeProblem`), durable
  `private.stripe_webhook_events` claim, advisory locks per event and per subscription, duplicate
  acknowledgement, and live re-read of the subscription before applying state
  (`src/lib/stripe-webhook.ts:250-330`). Confirmed by static review.
- **BILL-08 — Ownership verification.** Subscription sync verifies `metadata.user_id` against the
  local owner before saving, and customer changes verify Stripe customer ownership
  (`src/lib/stripe-webhook.ts`, `src/lib/subscription-enroll/route.ts`). Confirmed.
- **BILL-09 — Proration integrity.** v4 changes use a signed, 10-minute preview token bound to the
  exact proration date and amounts; the executed update submits the same date
  (`src/lib/subscription-preview.ts`). Confirmed by static review; not executed against Stripe.
- **BILL-10 — Seat math.** Team = $34.99 + $5 per seat above three monthly; annual = $335.88 + $48 per
  extra seat. Verified in `pricingV4SubscriptionTotal`, the Stripe mapping, and the public copy.
- **BILL-11 — No fabricated revenue.** `subscriptionRevenue` derives MRR from reconciled Stripe item
  prices, returns `complete:false` and `mrrCents:null` for discounts, mixed currency, metered pricing,
  or incomplete price data instead of guessing (`src/lib/launch/revenue.ts`).
- **BILL-12 — Fail-closed enrollment.** v4 enrollment requires the env validation flag, the persisted
  enrollment switch, the launch checkout switch, Stripe connectivity, sandbox acceptance, and all eight
  price mappings. Defaults are off. Confirmed by static review; production state was not inspected.

## 4. Not verified

- No Stripe test-mode checkout, subscription creation, upgrade/downgrade, cancellation, invoice,
  coupon, refund, or webhook delivery was executed.
- Live Stripe product/price state, coupon validity, and webhook endpoint configuration were not read.
- Production environment flags (`BILLING_CHECKOUT_ENABLED`, `PRICING_V4_VALIDATED`,
  `ADDON_BILLING_VALIDATED`) were not visible; only code defaults and prod public pages were checked.
- Marketplace, growth, and appointment-payment money flows were reviewed only for signature,
  idempotency, and gating; no payment was attempted.
- Tax, invoicing, refund policy, and accounting treatment were not verified.

## 5. Paid enrollment readiness verdict (separate gate)

**NOT READY — CONDITIONAL at best.** Code gates are present and fail closed, and the catalog math is
correct, but there is no executed Stripe test-mode acceptance in this audit, no live webhook delivery
evidence, and BILL-01 must be resolved so the operator cannot publish a price that the v4 surface
ignores. Paid enrollment should remain disabled until test-mode lifecycle evidence and a final catalog
reconciliation are attached.
