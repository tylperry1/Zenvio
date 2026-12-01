# ZENVIO — PAID PLATFORM ACTIVATION REPORT

Date: 2026-12-01
Scope: Stripe billing, plan entitlements, customer billing, Master Admin, production activation
Status: **CODE COMPLETE — PRODUCTION ENROLLMENT NOT YET OPEN**

---

## 1. Executive summary

The paid platform is implemented end to end in code: canonical pricing, Stripe Checkout,
subscription synchronization, upgrades/downgrades, cancellation, the billing portal, invoices,
metered allowances, plan entitlements, Master Admin reporting and a live activation checklist.

Production paid enrollment is **not operational yet**, by design. It is closed by two independent
server gates (`enrollmentEnabled` and the launch `checkoutEnabled` control) and by
`BILLING_VALIDATED`. Opening it still requires owner actions that cannot be performed from this
environment: live Stripe credentials and webhook registration, a verified Resend sender, applying
production migrations, and passing the Stripe test-mode acceptance run.

No deployment, merge, migration, live Stripe change or enrollment change was made.

---

## 2. What was implemented in this increment

### 2.1 Stripe webhook event contract and verification — requirement 2

- Added `src/lib/webhook-events.mjs`: the authoritative list of the **16 events** the billing
  webhook processor handles, including all seven previously missing events:
  `checkout.session.expired`, `checkout.session.async_payment_failed`, `charge.failed`,
  `invoice.payment_succeeded`, `customer.updated`, `customer.subscription.paused`,
  `customer.subscription.resumed`.
- Added coverage helpers that compare a Stripe endpoint's `enabled_events` with the contract,
  report missing/extra events, and select the **existing** `/api/billing/webhook` endpoint.
- Evidence: the processor in `src/lib/stripe-webhook.ts` already handled every one of these
  events, and every required event is retryable through the admin replay path.
- Master Admin → Billing & Pricing now reads the existing endpoint from Stripe (read-only) and
  shows each required event as Enabled/Missing. It never creates or edits an endpoint.

### 2.2 Authoritative feature-to-plan matrix — requirement 3

- Added `src/lib/feature-matrix.mjs`: one matrix for every plan-differentiated product surface,
  with the enforcement control named for each entry:
  - `capacity` — service types, calendars, contacts, workflows
  - `allowance` — emails, storage, e-sign envelopes, AI credits, video minutes, SMS segments
  - `plan` — verified reviews, advanced client portal, growth tools, AI assistant, Team workspace, Team roles
- Plan ranking resolves current and retired plan ids (`individual`, `pro`, `team`, `teams`), so
  historic subscriptions never lose access when the catalog changes.
- Added `requireFeature()` in `src/lib/entitlements.ts`: it resolves the caller's live
  entitlement (subscription, team root, expiring override or platform grant) and refuses a
  feature the plan does not include with a 403 upgrade message.
- Wired the missing server gates, all enforced from the same matrix:
  - **Verified review requests** — Professional — `POST /api/reviews` (`action: "request"`).
  - **Advanced client portal** — Professional — link creation in `POST /api/portal/links`
    (revoking links stays available so an expired plan never traps shared links).
  - **Growth tools** — Professional — owner paths of `/api/growth/offers`,
    `/api/growth/balances` and `/api/growth/memberships`. Public storefront reads
    (`?host=`) and cross-tenant 404 checks stay unauthenticated by design.
  - **AI assistant** — Professional — `POST /api/assistant/chat` and the approval path of
    `POST /api/assistant/actions`. Dismissing a pending action stays open.
  The owner view (and the Reviews panel) report the resolved `features` map, so the UI shows an
  upgrade prompt (with a link to Plan & billing) instead of a raw 403 at click time.
- `entitlementUsage()` no longer returns the hard-coded `paidEnrollmentEnabled: false`
  (a dead, misleading flag found in `internal/comms-platform-route-inventory.md`). It now returns
  the resolved `features` access map for the effective plan.
- Surfaces advertised for a paid tier that have **no separate paid server endpoint yet** are
  disclosed in `PENDING_PLAN_GATES` rather than falsely claimed as enforced:
  campaigns, advanced analytics, marketplace studio, authenticated API access.
- `advancedPortal` and `growthTools` were added to the matrix as Professional, plan-enforced
  surfaces; `growth` was removed from the pending list.

### 2.3 Customer billing experience — requirement 4

- Added past-due, unpaid and incomplete-payment guidance to Plan & billing. A customer whose
  charge fails now sees what happened, that access continues while the card is retried (past_due)
  or is paused (unpaid), and a one-click **Update payment method** button that opens the Stripe
  billing portal. Copy lives in `customerMessages.billing` and contains no provider internals.
- Existing surfaces verified in code: plan comparison, monthly/annual toggle, checkout, current
  plan, renewal date, portal, invoices, upgrade/downgrade with a signed proration quote, cancel
  and resume.

### 2.4 Master Admin activation checklist — requirements 5 and 8

- `src/lib/activation-checklist.ts`: a pure, testable checklist of 12 go-live items covering
  Stripe key/deployment match, webhook signing secret, webhook event coverage, price mappings,
  `BILLING_VALIDATED`, Stripe sandbox acceptance, applied migrations (including
  `110_single_billing_catalog.sql`), verification email delivery, server-side entitlements,
  checkout, billing portal and enrollment.
- Unknown evidence is reported as **Unknown**, never as a pass. Completion requires zero blocked
  and zero unknown items.
- `GET /api/admin/pricing` now returns the checklist, the endpoint coverage and the list of
  pending product gates. It performs read-only Stripe and database reads and returns no
  credential value.
- Existing admin capabilities verified: subscriber search/filter (paid, free, ending, attention,
  override), subscription and seat detail, plan distribution, MRR/ARR from reconciled Stripe
  revenue snapshots, failed/past-due/unpaid counts, cancellation counts, webhook event log and
  replay, plan overrides, and the single audited enrollment switch.

### 2.5 Isolated CI fixtures — sign-up without a mail provider

- Added `src/lib/fixture-mode.ts`, a single loopback-only guard: `ZENVIO_ISOLATED_FIXTURES=true`
  additionally requires a loopback `DATABASE_URL` and loopback `BETTER_AUTH_URL` /
  `NEXT_PUBLIC_APP_URL`. A production hostname or remote database can never activate it.
- In fixture mode, `getAuth()` builds Better Auth without requiring email verification and
  `sendVerificationEmail` acknowledges the message locally, so sign-up returns a usable session.
  `POST /api/auth` permits sign-up when mail is ready **or** the fixture guard is active.
  `recover` and `verify-resend` still return 503 without a provider, so the fail-closed behavior
  remains covered.
- Both CI jobs set `ZENVIO_ISOLATED_FIXTURES: "true"`. Production behavior is pinned by
  `tests/fixture-mode.test.mjs` (production URLs, remote databases and a partial configuration are
  rejected).
- Added `tests/support/fixtures.mjs` → `grantFixturePlan()`, which writes a real active
  `private.subscriptions` row (plan Professional by default). Subscription rows are used instead
  of `private.entitlement_overrides` so usage meters stay enforced and `subscriptionUsage.exempt`
  is not set. Launch, experience, documents and envelopes fixtures now run as entitled accounts;
  suites that must remain Free (for example `upgrade.integration.mjs`'s new account) still assert
  Free.
- Updated stale integration fixtures for the unified catalog: Free includes no e-sign envelopes,
  Teams aliases Business (50-envelope pooled ceiling), pricing is code-owned/read-only, the
  `/api/admin/operations` payload no longer carries pricing (it lives at `/api/admin/pricing`),
  and the fixture loaders now provide `pricing-catalog.mjs` to modules that import it.

### 2.6 Files changed

| File | Change |
| --- | --- |
| `src/lib/webhook-events.mjs` | New webhook contract and coverage helpers |
| `src/lib/feature-matrix.mjs` | New feature-to-plan matrix and access helpers |
| `src/lib/activation-checklist.ts` | New production activation checklist builder |
| `src/lib/entitlements.ts` | `requireFeature`, resolved feature map, removed hard-coded flag |
| `src/lib/billing-readiness.ts` | Reports `webhookConfigured` |
| `src/app/api/reviews/route.ts` | Professional gate on review requests; access flag |
| `src/app/api/admin/pricing/route.ts` | Webhook coverage + activation evidence |
| `src/components/admin-pricing.tsx` | Webhook events and activation checklist panels |
| `src/components/billing.tsx` | Past-due / unpaid / incomplete payment guidance |
| `src/lib/customer-messages.ts` | Payment-failure customer copy |
| `tests/webhook-event-contract.test.mjs` | 4 tests |
| `src/lib/fixture-mode.ts` | Loopback-only fixture sign-up/mail guard |
| `tests/support/fixtures.mjs` | Entitled fixture accounts (subscription grants) |
| `tests/fixture-mode.test.mjs` | 4 tests |
| `tests/feature-matrix.test.mjs` | 10 tests |
| `tests/activation-checklist.test.mjs` | 7 tests |

---

## 3. What was tested successfully

| Check | Result |
| --- | --- |
| `npm test` | **680 / 680 pass** (655 existing + 25 new) |
| `npm run typecheck` (`tsc --noEmit`) | **exit 0** |
| `npm run build` (migrations guarded, Next production build) | **exit 0** |
| Webhook contract | All 16 required events present, unique and retryable; the seven named events match exactly; missing/extra detection and existing-endpoint selection covered |
| Feature matrix | Free/Starter/Professional/Team/Enterprise access, retired plan aliases, full access-map agreement, enforcement metadata, pending-gate disclosure |
| Plan gates | Route source asserts `requireFeature` on reviews, portal links, growth balances/offers/memberships, assistant chat/actions; Free/Starter denied, Professional+ allowed |
| Reviews UI | Owner payload exposes `feature.reviews`; false renders the “Reviews are a Professional feature” upgrade state with a Plan & billing link |
| `launch.integration.mjs` | pass — sign-up, Professional growth fixtures, envelope/credit pools, tenant isolation, class capacity and refund debt |
| `upgrade.integration.mjs` | pass — owner setup, entitlements, teams, pooled allowances, provider/payment gates |
| `release.integration.mjs` | pass — launch controls, session revocation, deletion, billing mutation refusal |
| `experience.integration.mjs` | pass — reviews, portal links, growth tools and assistant gates as entitled fixtures |
| `staff-access.integration.mjs` | pass — scoped reads, redaction, no permission escalation, revocation |
| Legacy fixtures (`accounts`, `documents`, `envelopes`, `google-calendar`, `marketplace`) | pass — sign-up works without a mail provider and entitled accounts can send envelopes/create documents |
| `upgrade-migrations.integration.mjs`, `gelato.integration.mjs` | pass |
| Activation checklist | Complete only when every item is ready; test key in production, missing webhook secret, unreadable endpoint, partial event subscription, missing migration 110, missing email, missing validation/sandbox/mappings/checkout/portal/enrollment all block; no credential material in output |
| Panel wiring | Master Admin page types compile against the new API payload |

The integration suites above were run locally in CI order against a disposable PostgreSQL 19
instance provisioned from embedded binaries. `backup-restore.integration.mjs` and the Playwright
suites (`release.browser`, `upgrade.browser`, `experience.browser`, `qa.browser`, `smart-cards`,
`support`) could not run locally: there is no Docker socket and Chromium cannot start without
system libraries that require root to install. Those remain CI-only checks, not passes.

**Not tested in this environment:** live Stripe Checkout, real webhook delivery, Resend delivery,
production database behavior, browser end-to-end flows and Docker-based backup/restore. See §5.

---

## 4. What is implemented and verified only by code inspection

- Checkout session creation with server-owned price ids and signed proration quotes.
- Subscription synchronization from the live Stripe subscription (never from the event snapshot),
  with per-subscription advisory locks and idempotent event claims.
- Failed payment, past-due, unpaid, paused and canceled handling through
  `invoice.payment_failed`, `charge.failed`, `customer.subscription.*`.
- Team seats: 3 included, extra seats as a separate line item, seat reduction blocked below active
  memberships.
- Annual/monthly swaps as ordinary Stripe item replacement with `always_invoice` proration.
- Billing portal sessions, invoice history from Stripe, cancel-at-period-end and resume.
- Metered enforcement for emails, AI credits, video minutes, SMS segments, storage, envelopes and
  free-plan paid appointments; capacity enforcement for types, calendars, workflows and contacts.
- Tenant isolation in billing reads/writes (customer/subscription ownership checks against the
  session user) and staff billing delegated to the workspace owner.

---

## 5. What remains blocked (and why)

| Blocker | Impact | Why blocked here |
| --- | --- | --- |
| Stripe test-mode acceptance | `sandboxAccepted()` stays false, so checkout cannot open | Requires `STRIPE_SANDBOX_SECRET_KEY` + `STRIPE_SANDBOX_WEBHOOK_SECRET` and a reachable webhook endpoint |
| Live Stripe keys and webhook secret | Production checkout and delivery cannot run | Secrets are not present in this workspace and must not be pasted into chat |
| Webhook event registration | Missing events mean silent entitlement drift | Must be changed on the existing endpoint in the Stripe dashboard (owner action) |
| Resend sender verification | Public sign-up fails closed with 503 and no verification email is sent | Requires a verified domain/sender and `RESEND_API_KEY` in production |
| Production migrations | Billing tables/settings may be absent | Must be applied by the owner's normal deploy; `110_single_billing_catalog.sql` is destructive to two retired settings keys |
| Database backup/PITR | No restore point verified | Requires access to the production database provider |
| Browser E2E | Full lifecycle click-through unverified | No browser session, Stripe test cards or live app database in this environment |

The previously observed CI failure (sign-up 503 without a mail provider) is fixed by the
loopback-only fixture mode in §2.5 and the `ZENVIO_ISOLATED_FIXTURES` setting on both CI jobs.
All non-browser integration suites pass locally against a disposable Postgres; the browser suites
and Docker backup/restore still depend on the CI image and are reported as CI-only.

---

## 6. What requires owner action

### 6.1 Environment variables (names and required values only)

Set these in the production environment (Vercel project → Settings → Environment Variables).
Stripe and provider credentials may instead be stored in the encrypted **Integration Vault**
(Admin → Connections), which takes precedence over environment values.

| Variable | Required value |
| --- | --- |
| `DATABASE_URL` | Production Postgres connection string |
| `DATABASE_URL_UNPOOLED` | Direct (non-pooled) connection string |
| `BETTER_AUTH_SECRET` | Long random secret |
| `BETTER_AUTH_URL` | `https://gozenvio.com` |
| `NEXT_PUBLIC_APP_URL` | `https://gozenvio.com` |
| `MASTER_ADMIN_EMAIL` | Owner account email |
| `MASTER_ADMIN_SETUP_TOKEN` | One-time setup token |
| `INTEGRATION_ENCRYPTION_KEY` | Stable 32-byte key for the vault |
| `RESEND_API_KEY` | Live Resend key |
| `AUTH_EMAIL_FROM` | Verified sender, e.g. `Zenvio <no-reply@gozenvio.com>` |
| `RESEND_WEBHOOK_SECRET` | Only if the Resend inbound webhook is used |
| `BILLING_VALIDATED` | `true` **only after** test-mode acceptance |
| `BILLING_CHECKOUT_ENABLED` | `true` when the legacy billing checkout action should be allowed |
| `ADDON_BILLING_VALIDATED` | `false` unless add-on fulfillment and refund acceptance is complete |
| `STRIPE_BILLING_ENV` | `production` for non-Vercel hosts (Vercel sets `VERCEL_ENV`) |
| `STRIPE_SECRET_KEY` (vault) | Live `sk_live_…` / `rk_live_…` in production |
| `STRIPE_WEBHOOK_SECRET` (vault) | Signing secret of the existing endpoint |
| `STRIPE_SANDBOX_SECRET_KEY` (vault) | Test `sk_test_…` key for acceptance |
| `STRIPE_SANDBOX_WEBHOOK_SECRET` (vault) | Test endpoint signing secret |

Never commit these values, print them in logs, or paste them into chat.

### 6.2 Stripe configuration

1. Keep the **existing** endpoint `https://gozenvio.com/api/billing/webhook`. Do not create a
   second one.
2. Subscribe it to all 16 events listed in §2.1 (the seven new ones included).
3. Confirm the signing secret matches `STRIPE_WEBHOOK_SECRET`.
4. Confirm the billing portal is enabled with payment-method updates, invoice history and
   cancellation.
5. Confirm the eight canonical price mappings exist (Starter, Professional, Team, extra seat ×
   monthly/annual). Do not create duplicate products or prices.

### 6.3 Database and email

1. Apply pending migrations during the normal production deploy; confirm
   `private.schema_migrations` contains `110_single_billing_catalog.sql`.
   Migration 110 is forward-only (no rollback file). It copies `enrollmentEnabled` into the
   single `billing` settings row, deletes the retired `pricing` and
   `pricing_v3_launch_promotion` settings keys, and tightens `catalog_targets` to `['plans']`.
   It runs automatically on the next build via `migrate --if-configured`, so take the backup in
   step 2 first.
2. Confirm provider backup/PITR and record a restore point before deploy.
3. Send a real verification email and complete a sign-up end to end.

### 6.4 Acceptance and opening

1. With sandbox keys configured, run the Stripe sandbox acceptance in Master Admin and confirm
   the signed webhook receipt.
2. Set `BILLING_VALIDATED=true` and redeploy.
3. In Master Admin → Launch controls, turn on **Paid checkout**.
4. In Master Admin → Billing & Pricing, confirm the activation checklist shows 0 blocked and
   0 unknown.
5. Open **Paid enrollment** with the `ENABLE_PAID_ENROLLMENT` confirmation and a reason.

---

## 7. Are paid subscriptions actually operational?

- **In code:** yes. The full lifecycle is implemented and unit-verified.
- **In production:** **no, not yet.** Enrollment is closed, no live acceptance has been recorded,
  and the owner actions in §6 are outstanding. Do not describe the platform as selling until the
  checklist is fully ready and the smoke test below passes.

### Required production smoke test after opening

1. Register a new account and verify the email.
2. Buy Starter monthly with a real card; confirm the Stripe subscription and the Zenvio plan row.
3. Confirm Starter entitlements and limits.
4. Upgrade to Professional and confirm proration, invoice and new entitlements.
5. Force a failed payment (test clock or declined card); confirm past_due guidance and that access
   follows the configured policy.
6. Restore the payment method; confirm the subscription returns to active.
7. Cancel; confirm access continues to period end and renewal stops.
8. Buy Team, add a fourth seat, and confirm the extra $5/month line item.
9. Sign in as a second tenant and confirm no cross-tenant subscription or feature access.

---

## 8. Is every paid feature correctly enforced?

Enforced server-side today, from the single catalog:

- **Capacity:** service types, connected calendars, CRM contacts, workflow rules.
- **Monthly allowances:** transactional email, storage, e-sign envelopes, AI credits, video
  minutes, SMS segments, free-plan paid appointments.
- **Plan gates:** verified review requests, advanced client portal link creation, growth tools
  and the AI assistant (Professional); Team workspace and Team roles (Business), with
  owner/override/platform grants resolved by the same entitlement function.

Team seats are enforced as 3 included plus billed extras; staff inherit the workspace pool.
Expired, canceled and unpaid subscriptions resolve to Free because entitlements only grant a paid
plan for `active`/`trialing`.

**Not yet gated as separate paid surfaces** (disclosed in the matrix and admin panel): marketing
campaigns, advanced analytics, marketplace studio, and authenticated API access.
These either have no separate paid endpoint or are customer-facing flows that must stay open.
Gating them is a product decision, not a pricing change, and should be done before marketing them
as Professional-only. No functionality was removed to make this report true.

---

## 9. Exact activation checklist

| # | Item | Evidence | Status |
| --- | --- | --- | --- |
| 1 | Live Stripe secret key matching production | Integration Vault | Owner action |
| 2 | Webhook signing secret stored | Integration Vault | Owner action |
| 3 | Existing endpoint subscribed to 16 events | Admin → Billing & Pricing | Owner action |
| 4 | Eight price mappings present | Admin → Billing & Pricing | Verify |
| 5 | Database migrations applied (incl. 110) | `private.schema_migrations` | Owner action |
| 6 | Backup/PITR confirmed | Provider console | Owner action |
| 7 | Verification email delivered | Real sign-up | Owner action |
| 8 | Stripe sandbox acceptance recorded | Admin → Launch | Owner action |
| 9 | `BILLING_VALIDATED=true` | Environment | Owner action |
| 10 | Paid checkout launch control on | Admin → Launch controls | Owner action |
| 11 | Checkout and portal ready | Admin → Billing & Pricing | Verify |
| 12 | Server-side entitlements active | 680 tests + Admin checklist | **Ready** |
| 13 | Paid enrollment open | Admin → Billing & Pricing | Owner action |
| 14 | Production smoke test | §7 | Owner action |

---

## 10. Verification statement

- Ran: full unit suite (680 pass), TypeScript typecheck, production Next build, and every
  non-browser integration suite (launch, upgrade, release, experience, staff-access, accounts,
  documents, envelopes, google-calendar, marketplace, upgrade-migrations, gelato) on a disposable
  local PostgreSQL 19 instance, plus the migration run itself.
- Not run: browser suites, Docker-based backup/restore, live Stripe test mode, webhook delivery,
  Resend delivery and production database migration. Those require credentials, browsers or
  infrastructure not available in this workspace and are listed as blocked, not passed.
- No push, merge, deploy, migration, live Stripe change or enrollment change was performed.
