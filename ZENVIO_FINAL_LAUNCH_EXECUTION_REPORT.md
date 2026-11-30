# ZENVIO 2.0 — FINAL LAUNCH EXECUTION REPORT

**Execution date:** 2026-11-30
**Workspace branch:** `freebuff/d284f4d9288638dd76612b7a`
**Workspace base commit:** `3cdcf8c` (identical to the commit currently promoted to production)
**Production:** https://gozenvio.com
**Deployment status of these changes:** **NOT DEPLOYED.** Everything below is workspace implementation plus read-only production inspection.

> Evidence classes used in this report: **Production (live HTTP / provider API)**, **Automated (test suite)**, **Build**, **Browser (measured layout)**, **Static review**, **BLOCKED** (could not be executed in this environment). Nothing is reported as passing because an adjacent check passed.

---

## 1. Executive summary

The launch-critical defect named in the brief — email verification enforcement and email delivery reading two different configuration sources — was real, and it is now fixed. Enforcement, sending and the admin readiness answer all resolve through one vault-first check, a new signup cannot be created without a working sender, a failed verification send is no longer silent, sign-in now tells a user their address is unverified instead of claiming their password is wrong, and a rate-limited "Resend verification email" path exists.

Three customer-facing visual defects were fixed: the floating support launcher no longer covers authentication forms or plan details, and the mobile partner-invite banner no longer squeezes its note into a 164 px column (measured at 5 wrapped lines in production).

Everything that could be verified here passes: typecheck, **655/655** automated tests, production build, and `git diff --check`. Responsive layout was measured in a real Chromium at 390/768/1024/1440 px through the workspace preview origin: zero horizontal overflow and no launcher overlap on `/pricing` at any width.

What could **not** be executed here, and is therefore not claimed: any end-to-end customer journey against a database (no PostgreSQL, `psql`, or Docker in this VM), real email delivery (no mailbox or Resend credentials), Stripe test-mode acceptance (no `sk_test_` key), production migration-state inspection (no production DB access), and a database backup/restore drill (`pg_dump`/`pg_restore` absent).

The paid-enrollment gate remains closed, and it must: the live billing webhook endpoint is still missing terminal-state events that the code depends on, and no Stripe acceptance has ever been recorded.

### The three verdicts

| Decision | Verdict | Basis |
|---|---|---|
| **A. Core scheduling product** | **CONDITIONAL GO** | Code, tests and build are clean; the email defect is fixed. Conditions: confirm a working sender **before** deploy (signup now fails closed without one), run one real booking on the deployed revision, and record a Neon PITR/restore checkpoint. |
| **B. Paid subscription enrollment** | **NO-GO** | No Stripe test-mode acceptance, live webhook missing 7 handled events, `BILLING_VALIDATED` unset, enrollment switch off. |
| **C. Advertising / affiliate monetization** | **NO-GO** | Not implemented. No advertisers, campaigns, creatives, impressions, clicks, attribution, commissions, payouts, ledger, fraud controls or consent model exist in `src`, `postgres`, `tests` or `docs`. There is nothing to enable. |

---

## 2. Defects identified and fixed

### D-1 (Critical, Email) — Verification enforcement and delivery used different configuration sources

**Before:** `src/lib/auth.ts` set `requireEmailVerification: Boolean(process.env.RESEND_API_KEY && process.env.AUTH_EMAIL_FROM)`, while `sendVerificationEmail` and all transactional mail read `integrationValue()` — the encrypted Integration Vault, falling back to the environment. With Resend configured **only in the vault** (which is exactly what production's Vercel inventory implies), Better Auth did **not** require verification, yet still sent a verification email. A new account could sign in unverified, and a `@example.com` address was accepted in the prior production audit.

**After:**
- `mailReady()` is the single authority. It resolves vault-first with an environment fallback and never throws.
- `getAuth()` is now asynchronous and builds the instance with `createAuth(await mailReady())`, so `requireEmailVerification` is derived from the same answer delivery uses.
- `resetAuth()` drops the cached instance; saving `RESEND_API_KEY` or `AUTH_EMAIL_FROM` in Admin → Connections calls it, so new credentials take effect without a redeploy.
- Public signup returns **503 with a clear message** when no sender is configured, instead of creating an account that can never be verified.
- `sendVerificationEmail` throws when the provider is not ready; it never silently skips.
- `mailConfigured()` remains as a thin `mailReady()` delegate for the admin flow, so there is no environment-only path left.

**Files:** `src/lib/auth.ts`, `src/lib/mail.ts`, `src/app/api/auth/route.ts`, `src/app/api/admin/operations/route.ts`, `src/app/api/admin/users/route.ts`, plus `await` at every `getAuth()` call site (`src/middleware.ts`, `src/app/admin/layout.tsx`, `src/app/admin/page.tsx`, `src/app/app/page.tsx`, `src/app/api/admin/team/route.ts`, `src/app/api/owner/setup/route.ts`, `src/app/api/auth/[...all]/route.ts`, `src/app/api/teams/route.ts`, `src/lib/server.ts`, `src/lib/shell-session.ts`, `src/lib/theme-session.ts`, `src/lib/studio/shopper.ts`).

### D-2 (High, Email) — Delivery was reported without provider confirmation

`sendAccountMail` treated any 2xx as success and only parsed the body inside the billing-validated branch. It now reads the provider response once, keeps the actionable `resendFailure` codes, and **requires a message id** before considering the send successful. A bare HTTP 200 is no longer proof.

**File:** `src/lib/mail.ts`.

### D-3 (High, UX/Security) — Unverified sign-in was misreported

`EMAIL_NOT_VERIFIED` was flattened into "Email or password is incorrect.", which both hides the real state and encourages password-reset loops that cannot help. It now returns a verification-specific message plus `needsVerification: true`.

**File:** `src/app/api/auth/route.ts`.

### D-4 (Medium, Recovery) — No way to recover a lost verification message

Added a `verify-resend` action: same-origin enforced, rate limited with the other auth actions, anti-enumeration response, and no disclosure of whether the address exists. The sign-up/sign-in form renders a **Resend verification email** button when the server reports an unverified address.

**Files:** `src/app/api/auth/route.ts`, `src/components/auth-form.tsx`.

### D-5 (Medium, Security) — Verification token lifetime was implicit

Set `emailVerification.expiresIn` to 24 hours explicitly. Better Auth consumes the verification row on first use, so a link cannot be replayed; auto sign-in after verification stays off.

**File:** `src/lib/auth.ts`.

### D-6 (Low/Visual) — Chat launcher covered the optional referral field

At 390 px the fixed `.vc-launcher` occupies the bottom-right of the viewport; the referral input sits in that band at some scroll offsets. Authentication pages no longer render the floating launcher (`/sign-up`, `/sign-in`, `/reset-password` removed from the launcher's page set). The forms keep their own support and back links.

**File:** `src/components/public-chat.tsx`.

### D-7 (Low/Visual) — Chat launcher covered Enterprise pricing text

Measured in Chromium at the preview origin: the launcher intersected plan feature text at **390, 768, 1024 and 1440 px** ("Priority support with negotiated add-ons", "Talk with us" on the Enterprise card). Pricing now has no floating launcher; the page retains its explicit "Talk with us" contact path, and the bottom content clearance was raised from 84 px to 132 px.

**Files:** `src/components/public-chat.tsx`, `src/app/marketing.css`.

### D-8 (Low/Visual) — Mobile signup banner wrapped badly

Measured on live production at 390 px: the partner-invite banner is a 36 px + **164 px** grid, and its note paragraph wraps to **5 lines**. Below 760 px the banner is now a single column, the decorative mark is hidden, and the code chip sits inline.

**File:** `src/app/globals.css`.

### D-9 (Low/Visual) — Mobile signup lacked clearance for fixed chrome

Register auth padding at ≤760 px went from `64px 16px 40px` to `64px 16px 112px`, so the last field can always scroll clear of overlays.

**File:** `src/app/globals.css`.

### D-10 (Low/Docs) — Stale pricing-version copy in Master Admin

The Stripe price mapping panel still said "Live v3 Individual and Teams prices… v4 plans are preview-only." Replaced with copy describing the single catalog and grandfathered mappings.

**File:** `src/components/entitlement-admin.tsx`.

### D-11 (Low/Docs) — Environment documentation contradicted the new policy

`.env.example` described Resend as optional; it now states that a configured sender makes verification mandatory and that public signup fails closed without delivery.

---

## 3. Verified as already correct (no change made)

| Area | Evidence |
|---|---|
| Canonical pricing catalog | `src/lib/pricing-catalog.mjs` holds the only plan/price table. Starter $9.99/$95.88, Professional $19.99/$191.88, Team $34.99/$335.88 with 3 seats, extra seat $5.00/$48.00. |
| Public prices in production | `GET https://gozenvio.com/api/pricing` → `previewOnly: true` and all five plans plus the extra seat at the exact approved amounts. |
| All eight canonical Stripe mappings | Live Stripe: starter monthly `999` / annual `9588`, professional `1999` / `19188`, business `3499` / `33588`, business_extra `500` / `4800`, all `livemode`, all metadata `zenvio_catalog_version: 2026-11-v4`. |
| Legacy v3 prices | `zenvio_individual_v3` ($29.99/mo), `zenvio_team_v3` ($49.99/mo) and `zenvio_team_extra_v3` ($9.99/mo) are **already inactive**, as are their products. No canonical duplicates were created. Nothing needed archiving. |
| Public navigation | Home, Features, Pricing, About, Sign in, plus the contextual CTA; mobile sheet adds Help, Contact, Sign in, CTA. No dead or duplicate entries. |
| Customer navigation | Overview, Calendar, Appointments, Customers, Inbox / Services, Availability, Business profile, Team, Smart Cards, Documents, Payments, Growth, Automations, Jobs, Marketplace / Integrations / Settings, Plan & billing, Notifications — all mapped to implemented routes, role- and feature-gated. |
| Tenant isolation logic | No authorization code was modified. Existing guards (server-derived session scope, origin checks, staff/owner policy) are untouched; nothing was relaxed to pass a check. |
| Revenue Center absence | `grep -ri "revenue center\|advertiser\|affiliate_partner\|impression"` returns no implementation. Highest migration is 110; there is no advertising or affiliate schema. |

---

## 4. Live production evidence (read-only)

| Check | Result |
|---|---|
| `GET /api/health` | `{"status":"ok","accounts":"configured","version":"0.1.0"}` |
| `GET /api/config` | `{"accounts":true,"signupOpen":true,"waitlistEnabled":true,...}` |
| `GET /api/pricing` | `previewOnly: true`; canonical amounts exact |
| Vercel production deployment | `dpl_GDaYEU2MjWnYazDnq1APfUhkub4r`, READY, PROMOTED, alias `gozenvio.com`, commit `3cdcf8c` |
| Vercel production env inventory | Present: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL`, `MASTER_ADMIN_EMAIL`, `MASTER_ADMIN_SETUP_TOKEN`, `INTEGRATION_ENCRYPTION_KEY`, `CRON_SECRET`, `JOB_SCHEDULER_PROVIDER=github-actions`, `BILLING_CATALOG_SYNC_ENABLED=true`, `BILLING_CHECKOUT_ENABLED=true`, `PRICING_V3_VALIDATED=true`. **Absent:** `RESEND_API_KEY`, `AUTH_EMAIL_FROM`, `STRIPE_SECRET_KEY`, `BILLING_VALIDATED`, `ADDON_BILLING_VALIDATED`. |
| Billing webhook `we_1Ua4tqQMz0wiUqo0tvGA5VqC` → `/api/billing/webhook` | Enabled, but missing 7 events the code handles: `checkout.session.expired`, `checkout.session.async_payment_failed`, `charge.failed`, `invoice.payment_succeeded`, `customer.updated`, `customer.subscription.paused`, `customer.subscription.resumed`. |
| Other webhook endpoints | Growth, marketplace and appointment-payment endpoints exist and are enabled. Not recreated, not modified. |
| Paid enrollment | Closed. `previewOnly: true`, no enrollment plans. `BILLING_CHECKOUT_ENABLED=true` in Vercel is harmless because `billingReadiness()` also requires `BILLING_VALIDATED`, the persisted enrollment switch, complete catalog mappings and recorded sandbox acceptance. |
| Scheduled jobs | `vercel.json` cron for `/api/calendars/google/retry` (06:00 UTC) and `.github/workflows/scheduled-jobs.yml` every 5 minutes on `main` (OIDC). Not executed from here. |

**Important consequence of D-1:** the inventory shows no Resend variables in Vercel. Production must therefore be relying on the vault (or has no sender at all). Once this change is deployed, public signup returns 503 until a sender is confirmed. That is the intended fail-closed behavior, and it is the first owner action below.

---

## 5. Files changed

```
 .env.example                          |  5 +++-
 src/app/admin/layout.tsx              |  2 +-
 src/app/admin/page.tsx                |  2 +-
 src/app/api/admin/operations/route.ts |  9 ++++++-
 src/app/api/admin/team/route.ts       |  2 +-
 src/app/api/admin/users/route.ts      |  4 +--
 src/app/api/auth/[...all]/route.ts    |  2 +-
 src/app/api/auth/route.ts             | 32 ++++++++++++++++++++---
 src/app/api/owner/setup/route.ts      |  4 +--
 src/app/api/teams/route.ts            |  2 +-
 src/app/app/page.tsx                  |  2 +-
 src/app/globals.css                   | 17 +++++++++---
 src/app/marketing.css                 |  2 +-
 src/components/auth-form.tsx          | 41 +++++++++++++++++++++++++++--
 src/components/entitlement-admin.tsx  |  2 +-
 src/components/public-chat.tsx        |  8 +++---
 src/lib/auth.ts                       | 49 +++++++++++++++++++++++++++++------
 src/lib/mail.ts                       | 33 ++++++++++++++---------
 src/lib/server.ts                     |  2 +-
 src/lib/shell-session.ts              |  2 +-
 src/lib/studio/shopper.ts             |  2 +-
 src/lib/theme-session.ts              |  2 +-
 src/middleware.ts                     |  2 +-
 tests/resend-delivery.test.mjs        | 25 +++++++++++++-----
 tests/launch-email-verification.test.mjs (new)
 25 files changed, 196 insertions(+), 57 deletions(-)
```

No dependency, lockfile, schema, Stripe object, secret or environment value was changed.

---

## 6. Database changes

**None added.** No migration was written or applied in this execution.

Observed migration inventory:
- `106_billing_webhook_terminal_states`, `107_entitlement_override_catalog_version`, `110_single_billing_catalog` all exist, with rollback files for 106 and 107.
- **108 and 109 do not exist.** The chain is 001–107 → 110. Numbers are labels, not a sequence requirement: `scripts/migrate.mjs` sorts filenames lexicographically and records each in `private.schema_migrations(name, checksum)`, so the gap is harmless.
- Duplicate numeric prefixes exist from earlier work (`034`, `037`, `095`, `096` each appear twice with distinct filenames). Deterministic filename ordering resolves them, but future migrations must not reuse a number.
- `scripts/migrate.mjs` takes an advisory lock, verifies checksums of applied files, wraps each file in its own transaction, and skips entirely when `VERCEL_ENV=preview`.
- **Migration 110 contains the only data-removing statement in the recent chain:** it deletes the retired `pricing` and `pricing_v3_launch_promotion` settings keys after copying `enrollmentEnabled` to the `billing` key. Those keys are unread by current code, but this should be the migration the owner reviews before approving a deploy.
- Production migration state (`private.schema_migrations` contents, 106/107/110 presence, index/constraint state, Neon PITR) could not be inspected: there is no `psql`, `pg_dump`, Docker or production database credential in this environment.

---

## 7. Regression tests added

**New:** `tests/launch-email-verification.test.mjs` — 6 tests:
1. Auth configuration derives enforcement from `mailReady()` and contains no independent `process.env.RESEND_API_KEY` / `AUTH_EMAIL_FROM` check; verification expiry is 24 h; an unready provider throws rather than skipping.
2. Public signup cannot create an account it cannot verify; `EMAIL_NOT_VERIFIED` is surfaced; `verify-resend` is rate limited and present.
3. Saving a sender in Admin drops the cached auth instance.
4. `sendAccountMail` rejects a 200 with no message id, resolves on a confirmed id, and preserves actionable provider error codes (runtime test with a mocked fetch).
5. The floating chat is absent from sign-up, sign-in, reset-password and pricing, and still present on help/demo.
6. Pricing and mobile signup keep clearance for fixed chrome, and the invite banner collapses to one column.

**Corrected:** `tests/resend-delivery.test.mjs` previously asserted the defective behavior ("checks the vault at send time without changing existing sign-in policy", where an unready provider silently sent nothing, and `getAuth()` was synchronous). It now asserts the fixed contract: enforcement equals readiness, unready delivery rejects, and `resetAuth()` re-derives enforcement. This is a correction of a test that pinned the bug, not a weakening.

No assertion was removed or loosened elsewhere.

---

## 8. Automated results

| Command | Result |
|---|---|
| `npm run typecheck` | **PASS** (`tsc --noEmit`, exit 0) |
| `npm test` | **PASS — 655 tests, 655 pass, 0 fail, 0 skipped** (was 649 before this work) |
| `npm run build` | **PASS** (`next build`, exit 0; shared JS 103 kB) |
| `git diff --check` | **PASS** (no whitespace errors) |

Not run / BLOCKED in this environment:
- All `tests/*.integration.mjs` (accounts, booking, documents, envelopes, upgrade, smart cards, staff access, support, launch, marketplace, google calendar, backup/restore). They require a PostgreSQL instance; this VM has no `postgres`, `psql` or `docker` binary and no `DATABASE_URL`.
- All `tests/*.browser.mjs`. Playwright's Chromium was downloaded but cannot launch (missing system libraries; no root to install them). Layout was measured with the cloud browser against the workspace preview origin instead, for the two changed surfaces only.

---

## 9. Browser / responsive results

Measured against the workspace dev server through the authenticated preview origin, real Chromium:

| Page | 390 px | 768 px | 1024 px | 1440 px |
|---|---|---|---|---|
| `/pricing` horizontal overflow | 0 | 0 | 0 | 0 |
| `/pricing` launcher present | no | no | no | no |
| `/pricing` H1 present | yes | yes | yes | yes |
| `/pricing` bottom clearance | 56 px (mobile rule) | 132 px | 132 px | 132 px |
| `/sign-up` launcher present | no | no | — | no |

Before the change, the same measurement found the launcher intersecting plan text at **all four widths**.

Production defect reproduced at 390 px before the fix: the partner-invite banner rendered as `36px 164px`, with its note paragraph at **5 lines**.

**Not verified visually:** the fixed invite banner itself. The local dev server has no database, so `/sign-up` correctly renders the "Registration isn't open right now" state and never mounts the form or banner. The fix is a CSS media-query change reviewed against the exact production DOM structure, but no rendered screenshot of the corrected banner exists. It must be checked on the deployed revision at ≤760 px.

**Not run:** any click-through of registration, verification, login, sign-out, password recovery, onboarding, booking, rescheduling, cancellation, CRM, team, Smart Cards or Master Admin. Those require the database and mailbox this environment does not have.

---

## 10. Customer journey status

| Step | Status | Why |
|---|---|---|
| Homepage, pricing, about, features, terms, privacy | PASS (production HTTP + browser render) | Live 200 and rendered |
| Registration | FIXED, NOT END-TO-END TESTED | Code path hardened; needs DB + sender to execute |
| Verification email / link / expiry / reuse | FIXED, NOT DELIVERED HERE | No sender or mailbox; 24 h expiry and single-use are Better Auth guarantees, asserted in tests |
| Verification resend | NEW, UNIT-TESTED | Endpoint and UI added |
| Login | NOT END-TO-END TESTED | Needs DB |
| Logout | NOT END-TO-END TESTED | Needs DB |
| Password recovery | NOT DELIVERED HERE | Endpoint already returned the correct anti-enumeration answer; delivery unverified |
| Onboarding, business profile, hours, availability | NOT END-TO-END TESTED | Needs DB |
| Service creation, booking page, public booking | NOT END-TO-END TESTED | Needs DB; covered by existing integration suites that cannot run here |
| Appointment creation, calendar, CRM, confirmation email | NOT END-TO-END TESTED | Needs DB + provider |
| Reschedule, cancel, history, employee assignment | NOT END-TO-END TESTED | Needs DB |

No journey is reported as passing because its endpoints exist.

---

## 11. Billing readiness

| Item | State |
|---|---|
| Canonical catalog in code | Single source, exact approved amounts |
| Live Stripe products/prices | 8/8 canonical prices present, active, live, correct intervals and amounts |
| Legacy v3 objects | Already inactive; retained as historical references |
| Duplicate Stripe objects created | None |
| Enrollment gates | `previewOnly: true`; `enrollment.enabled: false`; `BILLING_VALIDATED` unset; no recorded sandbox acceptance |
| Webhook signature validation | Enforced by the existing handler; unchanged |
| Webhook terminal events | **Still missing 7** (see §4) |
| Stripe test-mode acceptance | **Not started** — no `sk_test_`/`rk_test_` key available |
| Live charges, subscription changes, refunds | None performed |
| Archive manifest | Empty — nothing remains to archive. Do **not** archive `zenvio_individual_v3`, `zenvio_team_v3`, `zenvio_team_extra_v3`, `price_1Ub1VgQMz0wiUqo0UYVNvW7S`, `price_1Ub1VgQMz0wiUqo0jDrlP5hA`, `price_1Ub1VhQMz0wiUqo075WFAtf9`; they are inactive and may still be referenced by historical invoices. |

---

## 12. Email readiness

| Requirement | State |
|---|---|
| One authoritative readiness mechanism | Done — `mailReady()`, vault-first with env fallback |
| Registration cannot silently bypass verification | Done — signup fails closed when no sender; verification required whenever a sender exists |
| Verification emails actually send | Code confirmed and unit-tested with a mocked provider; **no real delivery demonstrated** |
| Tokens secure, expiring, single-use | 24 h expiry set; Better Auth consumes on use; no reuse path |
| Password reset works | Socket unchanged and correctly gated on readiness; **delivery unverified** |
| Failed delivery visible and recoverable | Provider errors stay actionable, `resendFailure` codes preserved, 200-without-id now fails, admin diagnostics and delivery queue unchanged, user-facing resend added |
| Scheduled email jobs | Runner and both schedulers unchanged; not executed here |
| Clear registration/onboarding errors | Added for unconfigured sender, unverified sign-in, and failed verification send |
| Unverified users blocked | Yes, whenever a sender is configured |
| No delivery claimed without provider confirmation | Yes — message id required |

**Missing credential:** production Vercel has no `RESEND_API_KEY` or `AUTH_EMAIL_FROM`. The vault may hold them (`INTEGRATION_ENCRYPTION_KEY` is set), but that cannot be read without an admin session.

---

## 13. Security results

- No security control was weakened, disabled or bypassed.
- Verification enforcement was **strengthened**, and it can no longer be bypassed by an environment/vault split.
- Webhook signature verification untouched.
- Tenant scoping, origin checks and role policy untouched; every `getAuth()` call was changed only to await the same instance.
- New `verify-resend` endpoint: same-origin enforced, rate limited, anti-enumeration response, no account state disclosed, no provider prose forwarded.
- No secrets were read, printed, logged, written or committed. The Vercel inventory was read as names and types only; secret values were not used.
- `Content-Security-Policy`, `X-Frame-Options`, `nosniff`, referrer and permissions headers are unchanged.
- **Not performed:** two-account cross-tenant penetration test. It requires a database and is covered by the existing integration suites, which could not run here. This remains the single most important security check to execute before launch.

---

## 14. Navigation, visual and integration status

**Navigation:** no dead, duplicate or legacy pricing links found on public or customer surfaces; no route was removed or moved. Only the floating chat's page set changed.

**Visual:** the three named defects are fixed in code, and two of them (launcher on pricing, launcher on auth) were measured after the fix at four widths. The invite banner fix is CSS-only and unverified visually. No redesign, no branding change.

**Integrations:**

| Integration | Status |
|---|---|
| Stripe (live) | Connected; catalog verified; webhook incomplete; no test acceptance |
| Resend | Configured out-of-band (vault presumed); not readable or testable here |
| Vercel | Connected; production READY on `3cdcf8c`; env inventory read |
| GitHub Actions scheduler | Workflow present, scoped to `tylperry1/Zenvio` main with OIDC; not executed |
| Vercel cron (calendar retry) | Declared in `vercel.json`; not executed |
| Neon/Postgres | Not reachable from here |
| Google / Microsoft calendar | Not verifiable (no OAuth accounts) |
| Twilio SMS | Disabled by design; unchanged |
| Apple/Google Wallet, NFC | Unconfigured; hardware-dependent paths unchanged |
| AI providers | Unconfigured; unchanged |

---

## 15. Production differences

- Production runs `3cdcf8c`, the same base commit as this workspace, **without** these changes.
- Deploying this branch changes runtime behavior in two visible ways:
  1. Public signup returns 503 with a clear message if no email sender is ready.
  2. Verification becomes mandatory whenever a sender is ready — **including for existing unverified accounts**, which will be asked to verify at sign-in and offered a resend.
- No schema migration is added, so the build's `migrate.mjs --if-configured` step applies nothing new from this branch. If migrations 106/107/110 are not yet applied in production, that deploy will apply them; 110 deletes two retired settings keys.
- Obsolete Vercel variable `PRICING_V3_VALIDATED=true` is read by nothing in the codebase. `BILLING_CHECKOUT_ENABLED=true` remains, but every other gate is closed.

---

## 16. Exact remaining owner actions

1. **Confirm email delivery before deploying (blocking for A).** In Master Admin → Connections, save an active Resend API key and a sender on a verified domain; or set `RESEND_API_KEY` and `AUTH_EMAIL_FROM` in Vercel for Production. Then send one self-addressed verification email and check `GET /api/jobs?probe=1` reports `configured: true` with `credentialStatus: "accepted"` and `domainStatus: "verified"`. **Without this, signup will return 503 after deploy.**
2. **Add the 7 missing billing webhook events** to the existing destination `we_1Ua4tqQMz0wiUqo0tvGA5VqC` (`https://gozenvio.com/api/billing/webhook`). Do not recreate the endpoint and do not remove existing events:
   `checkout.session.expired`, `checkout.session.async_payment_failed`, `charge.failed`, `invoice.payment_succeeded`, `customer.updated`, `customer.subscription.paused`, `customer.subscription.resumed`.
3. **Record database assurance.** In Neon, note the PITR window and take a manual snapshot. Run `SELECT name, applied_at FROM private.schema_migrations WHERE name LIKE '106%' OR name LIKE '107%' OR name LIKE '110%';` and confirm expected rows, indexes and constraints. Perform one restore into a scratch branch.
4. **Review migration 110 before approving a deploy** (it deletes the retired `pricing` and `pricing_v3_launch_promotion` keys).
5. **Stripe test-mode acceptance** (required before B). Add `STRIPE_SANDBOX_SECRET_KEY`, run the documented acceptance plan against a Preview deployment, then set `BILLING_VALIDATED=true` only after it is recorded.
6. **Toggle the persisted enrollment switch on only after (5).** Paid enrollment stays closed until then.
7. **Remove obsolete `PRICING_V3_VALIDATED`** from Vercel once the deploy is confirmed; it is no longer read.
8. **After deploy, run one real customer journey** with a safe test account on `gozenvio.com`: register → verification email → verify → sign in → onboarding → publish booking page → book → reschedule → cancel → confirm CRM/calendar/notification. Also run the two-account isolation check.
9. **Approve and perform the deploy** (see §17). Nothing was pushed, merged or deployed.

---

## 17. Deployment instructions (owner-approved only)

```bash
# 1. Review
git diff                       # 25 files, no secrets, no schema
npm run typecheck && npm test && npm run build

# 2. Publish the branch
git add -A
git commit -m "Harden email verification and fix launch visual defects"
git push origin freebuff/d284f4d9288638dd76612b7a
# open a PR into main

# 3. Merge to main -> Vercel production build
#    (build runs migration 001–110 with --if-configured; add nothing new here)

# 4. Verify
curl -s https://gozenvio.com/api/health
curl -s https://gozenvio.com/api/config
curl -s https://gozenvio.com/api/pricing
# then: register a safe account, receive and click the verification email,
#       sign in, publish a booking page, book, reschedule, cancel.

# 5. Rollback if needed
#    Vercel: promote the previous deployment (dpl_GDaYE2MjWnYazDnq1APfUhkub4r).
#    No migration from this branch needs reverting; 106/107 have rollback files,
#    110 does not (forward-fix only; the deleted settings keys are unread).
```

---

## 18. Definition of done — status

| Criterion | Status |
|---|---|
| A real customer can register | **Conditional** — requires owner action 1 |
| Verification works per policy | **Yes**, fail-closed, unit-tested; delivery unproven |
| Business can complete onboarding | Not verified here (no DB) |
| Booking page can be published | Not verified here (no DB) |
| Customer can book an appointment | Not verified here (no DB) |
| Appointment recorded, calendar and CRM updated | Not verified here (no DB) |
| Notifications delivered | Not verified (no provider/mailbox) |
| Reschedule and cancel | Not verified here (no DB) |
| Customer data is isolated | Code unchanged and previously covered; **not re-tested here** |
| Mobile and desktop usable | Pricing/auth measured at 4 widths; signed-in surfaces not tested |
| No critical security or data-integrity issue remains | Email bypass fixed; **cross-tenant retest outstanding** |
| Production deployment verified | **No** — deliberately not deployed |

**Bottom line:** the workspace is a clean, tested, deployable revision that fixes the highest-severity launch defect. It is not yet a proven production launch, because the environment could not exercise a database, a mailbox or a Stripe test key, and because two owner-side configuration items (email sender confirmation, billing webhook events) remain.

- **A. Core scheduling product: CONDITIONAL GO**
- **B. Paid subscription enrollment: NO-GO**
- **C. Advertising and affiliate monetization: NO-GO**
