# ZENVIO 2.0 — FULL PRODUCTION QA & LAUNCH READINESS AUDIT

**Audit date:** December 2, 2026
**Production:** https://gozenvio.com
**Repository:** tylperry1/Zenvio (public)
**Audited commit:** `3c4502f1e269a787c89afdb841cd5318926cabdf` (`main`)
**Production deployment:** `dpl_FWWZVLRR9M3yd1pEBSe8yAhw1dir` — `READY` / `PROMOTED`, aliased to `gozenvio.com`
**Mode:** READ-ONLY against production. No source edit, commit, merge, deploy, migration, Stripe mutation, billing activation, flag change or production data write was made. All behavioural tests ran on an isolated local PostgreSQL instance and a local build of the audited commit.

---

## A. Executive verdict

### CONDITIONAL GO

Zenvio is safe to keep serving and safe to operate for existing workspaces. It is **not yet safe to treat paid acquisition as proven**, and four conditions must be closed first.

What is strong and was verified first-hand:

- `main` and production are the same commit. The deployment is `READY`/`PROMOTED`, aliased to `gozenvio.com`, with no queued or building deployment. Four older canceled builds and one older failed build exist in history and none affects the current alias.
- 20 production routes answer as expected, `/api/health` is green, and every protected API probed without a session returns `401`. A cross-origin booking/auth mutation returns `403`.
- Security headers are present on the HTML: CSP, HSTS (2 years), `X-Frame-Options: DENY`, `nosniff`, referrer policy and permissions policy.
- The full pricing catalog is exact in code and in `/api/pricing`: Starter `$9.99/$95.88`, Professional `$19.99/$191.88`, Team `$34.99/$335.88` with 3 seats, additional seat `$5.00/$48.00`.
- The booking journey works end to end on an isolated instance: booking with linked customer record → reschedule (revision bump, reminders cancelled and re-queued) → location change (guests and host both get "Appointment Location Updated") → cancel (reminders cancelled, cancellation notice queued to both parties).
- Two simultaneous bookings for one slot produced `201` + `409` with **exactly one confirmed row**, proving the database exclusion constraint.
- `npm run typecheck` exit 0, `npm test` **710 passed / 0 failed / 0 skipped**, `npm run build` exit 0.
- 20 sampled routes at 390/768/1024/1440 px show no horizontal overflow, no console errors and no placeholder copy — with one reproducible exception (`/app/clients`).

The conditions:

1. **Paid checkout is open in production but has never been executed live.** `/api/pricing` reports `previewOnly: false` and `enrollment.enabled: true`, and `/pricing` publishes the live catalog with "Zenvio is open for new workspaces". No live purchase, webhook cycle or entitlement grant has been observed. This needs Tyler's explicit confirmation and one controlled purchase + refund before paid traffic.
2. **Backup/PITR and production migration state are unverified.** No production database or Neon access was available to this audit. This is a recovery-readiness blocker, not a serving blocker.
3. **The deployed commit has never passed CI.** The workflow is `pull_request`-only; its last run (`b71050f`) failed at `tests/launch.integration.mjs`, and the five commits after it — including the deployed `3c4502f` — have no run at all.
4. **Scheduled work is not running at the configured cadence.** The workflow is `*/5` minutes, but GitHub executed it ~16 times in 7 days (2–3/day), last 18 hours before this audit. Time-window reminders (60 minutes before start) will usually never be created.

Nothing found justifies taking the site down. Nothing found proves the paid funnel or the reminder promise is ready for unmonitored scale.

---

## B. Overall scorecard

| Area | Score | Basis (all evidence in section C/D) |
|---|---:|---|
| Core scheduling | **8 / 10** | Booking → reschedule → location change → cancel verified on an isolated build; contact auto-created and linked; the exclusion constraint rejected a concurrent second booking (`201`/`409`, one confirmed row). Recurring series, waitlists, classes and team booking were inspected, not executed. Reminder reliability is scored separately below. |
| Authentication | **7 / 10** | Session-derived identity; 12-character minimum at signup; 24 h verification expiry; generic anti-enumeration copy; deactivated accounts rejected at session creation; account deletion requires password + typed confirmation. Gaps: no IP throttle at the app's auth layer, no lockout/backoff, no MFA, and live verification/reset mail was not executed. |
| Customer experience | **7 / 10** | Public pages, pricing, auth, help, about and a real booking page render clean at 390–1440 with no overflow or placeholder text; production pricing copy is current and consistent with the live catalog. `/marketplace` 404s by gate; `/app/clients` overflows at tablet/laptop widths. |
| CRM | **6 / 10** | A booking created a contact and linked it correctly; client list renders real data. Search/filter, duplicate prevention, merge and CSV export were inspected only; the page has a measured tablet layout defect. |
| Notifications | **6 / 10** | Notification rows and delivery jobs are created, revised, cancelled and re-queued correctly for confirm/reschedule/location/cancel; failure paths refuse to claim success without a provider message id. Real email/SMS delivery could not be observed, and the scheduler cadence breaks short-window reminders. |
| Security | **7 / 10** | Tenant scope comes from the session on every priority route reviewed; unauthenticated access returns 401 and cross-origin mutations 403; credentials are AES-256-GCM encrypted and tokens hashed. Not an exhaustive penetration test: RLS is not forced, one anonymous billable-cost path exists, and no two-account production test was run. |
| Data integrity | **7 / 10** | Migration checksums, per-file transactions and an advisory lock verified; double-booking exclusion constraint proven; booking history preserved through revisions. Production migration state and PITR are unverified, and data migrations run at build time with no rollback for 110/111. |
| Billing | **7 / 10** | Catalog, display, seat math and webhook contract are correct; the seven previously missing events are implemented and asserted; signature verification, idempotency and retired-price rejection are in place. The live charge → webhook → entitlement cycle is unproven and checkout is already open. |
| Administration | **6 / 10** | Master-admin gating is DB-backed and enforced per page and per API; unauthenticated admin APIs returned 401; no mock data was found. `/api/admin/launch/metrics` reproduces a `500`, and most admin screens were inspected rather than exercised. |
| Performance | **6 / 10** | Production TTFB 0.2–1.3 s on 20 routes; asset fingerprinting and preloads present. Every HTML response is `no-store`, so no public page is CDN-cached; no load test or Core Web Vitals capture exists. |
| Mobile experience | **8 / 10** | All sampled routes clean at 390 px, including the signed-in shell; the recent bottom-nav/assistant/toast fixes hold in this build. The tablet defect on Clients is the only measured overflow. |
| Production reliability | **8 / 10** | Correct deployment promoted on the audited SHA, health green, no pending or failed current deployment; one historical `function_creation_throttled` failure from an older commit. Deductions for an unvalidated deployed commit and a throttled scheduler. |

## C. Findings register

Severity: **P0** = actively breaking/losing data, **P1** = launch blocker for the stated scope, **P2** = material defect, **P3** = hardening/cleanup.

### P1

#### REL-01 — The deployed commit has never passed CI, and the last run failed
- **Severity:** P1 (release process)
- **Area:** Release engineering
- **Finding:** `.github/workflows/upgrade-validation.yml` triggers on `pull_request` and `workflow_dispatch` only. Its most recent run (`46785122282`, commit `b71050f`) failed at step 15, `node tests/launch.integration.mjs`; every later step (upgrade/release/experience/QA/browser/support suites) was skipped. The five commits after it — `f1dd7d0`, `7d86a81`, `a4e3e98`, `872f248`, and the deployed `3c4502f` — have **zero** workflow runs.
- **Evidence:** GitHub Actions API run list (562 total runs, newest `b71050f` failure 2026-12-02T01:10Z) and job detail showing step 15 `completed failure`, steps 16–25 `skipped`. The `legacy-fixtures` job passed.
- **Reproduction:** `gh run list --workflow upgrade-validation.yml` / the public Actions API.
- **Impact:** The exact commit serving customers was validated only by the local checks in this audit (typecheck/test/build and the targeted journey), not by the full integration + browser suite the project relies on. Regressions in the browser, document, envelope, Google and marketplace suites could be live and undetected.
- **Resolution:** Add a `push: branches: [main]` trigger (or run the workflow against `main` after merge), fix or quarantine the failing `launch.integration.mjs` step with evidence, and require a green run on the release commit before paid traffic.
- **Blocks launch:** Yes — paid acquisition. No — current site operation.
- **Who acts:** Developer; owner to require the gate.

#### BIL-01 — Paid checkout is open in production and has never been executed live
- **Severity:** P1 (business/revenue risk)
- **Area:** Billing / launch controls
- **Finding:** Production reports `previewOnly: false` and `enrollment.enabled: true` for Starter, Professional and Team on both monthly and annual periods, and `/pricing` publishes the live catalog with "Zenvio is open for new workspaces" and "Create free account" calls to action. The readiness chain in code is fail-closed and correct, but the live charge → `checkout.session.completed` → subscription sync → entitlement grant path has not been observed by this audit, and must not be exercised read-only.
- **Evidence:** `GET https://gozenvio.com/api/pricing` → `{"previewOnly":false,"enrollment":{"enabled":true,"plans":["starter","professional","business"],"periods":["monthly","annual"]}}`; rendered `/pricing` text confirms published prices and open signup. Gate logic: `src/lib/public-pricing-surface.ts` (`enrollmentEnabled && BILLING_VALIDATED && readiness.checkoutEnabled`), `src/app/api/subscription-enroll/route.ts` re-checks before creating Checkout.
- **Reproduction:** Open `/pricing` and inspect `/api/pricing`; no checkout was created.
- **Impact:** A defect in live Checkout, tax, proration or entitlement grant would surface on the first paying customer. Opening checkout without an explicit approval record is also a business decision made by configuration, not by code.
- **Resolution:** Owner confirms the open state is intentional (`BILLING_VALIDATED`, `launch_controls.checkoutEnabled`, `platform_settings.billing.enrollmentEnabled`). Then run one owner-controlled Starter purchase, verify the subscription row, entitlement, invoice and webhook record, and refund/cancel it. Until then, close checkout if paid traffic is not intended.
- **Blocks launch:** Yes — for paid acquisition.
- **Who acts:** Owner (charge + approval), developer on standby.

#### DB-01 — Production migration state, backup and PITR are unverified
- **Severity:** P1 (recovery readiness)
- **Area:** Data integrity / operations
- **Finding:** This audit had no production database, Neon console or Vercel env access. It therefore cannot confirm that all 111 migrations (through `111_billing_payment_recovery.sql`) are applied in production, that stored checksums match the repository, that Neon PITR is enabled, what the retention window is, or that a restore has ever been rehearsed. The repository's `backup-restore.integration.mjs` dump/restore drill is proof of the *procedure*, not of production retention.
- **Evidence:** `scripts/migrate.mjs` (checksums in `private.schema_migrations`), `.github/workflows/upgrade-validation.yml` running `tests/backup-restore.integration.mjs`; `docs/launch/release-acceptance.md` explicitly states the CI drill "is not proof of production Neon PITR retention."
- **Impact:** If production data were corrupted or a bad migration shipped, the available recovery point and time-to-restore are unknown.
- **Resolution:** Owner reads `schema_migrations` (names + checksums) and the Neon backup/PITR settings, records the retention window and restore owner, and performs one restore into a branch. Developer adds a read-only admin readiness surface for migration state.
- **Blocks launch:** Yes — operational readiness for real customer data.
- **Who acts:** Owner (Neon access); developer for the readiness surface.

#### OPS-01 — Scheduled jobs run 2–3 times a day instead of every 5 minutes
- **Severity:** P1 (notifications)
- **Area:** Background jobs / reminders
- **Finding:** `.github/workflows/scheduled-jobs.yml` is configured `cron: '2-57/5 * * * *'` (288 runs/day), but GitHub executed the workflow **16 times between Nov 25 and Dec 2** — roughly 2–3 per day — with the last run at `2026-12-01T19:56Z`, about 18 hours before this audit. Reminder envelopes are materialised only when `starts_at - interval` is already in the past (`materializeReminders` creates an envelope only for windows that have opened), so a 60-minute reminder is created only if a run happens inside that hour. At the observed cadence it usually will not be.
- **Evidence:** Actions API for workflow `400099894` (`total_since_nov25 = 16`, runs at 22:57, 03:38, 12:38, 20:55, 02:33, 12:16, 02:39, 19:56); workflow definition above; reminder creation window in `src/lib/lifecycle.ts`.
- **Reproduction:** Compare configured schedule with Actions run history; the job itself succeeds when it runs.
- **Impact:** 24-hour reminders arrive late; 60-minute reminders are frequently never sent. Retries and calendar sync jobs are delayed by hours. This directly breaks a customer-visible promise and is not covered by the passing tests, which call the scheduler directly.
- **Resolution:** Move the trigger to a scheduler that honours the interval (Vercel Cron, a paid Actions runner, or an external cron using the existing `CRON_SECRET` path), and add an alert when the last successful run is older than ~15 minutes. Re-test with a booking two hours out.
- **Blocks launch:** Yes — for advertising reminders/automation.
- **Who acts:** Owner (scheduler account/plan) + developer.

### P2

#### UX-01 — Customers page overflows horizontally at tablet and small-laptop widths
- **Severity:** P2
- **Area:** CRM layout
- **Finding:** `/app/clients` forces page-level horizontal scrolling: `documentElement.scrollWidth` is **866 px at a 768 px viewport** and **1120 px at a 1024 px viewport**. Every other sampled route is clean at those widths. The table and page header keep desktop widths inside a narrower shell, clipping the search field and rightmost columns.
- **Evidence:** Isolated build, signed-in fixture, Playwright measurement at 390/768/1024/1440; `clients 390:ok 768:OVERFLOW 866 1024:OVERFLOW 1120 1440:ok`; screenshot `/tmp/clients-768.png`.
- **Reproduction:** Sign in → `/app/clients` → set viewport 768 or 1024 → `document.documentElement.scrollWidth` exceeds `innerWidth`.
- **Impact:** Tablet users must scroll sideways to search or read the last columns; the page looks unfinished on iPad-class devices.
- **Resolution:** `min-width: 0` on the flex/grid parents, `overflow-x: auto` on the table wrapper, and allow the page header to shrink below ~1100 px. Add `/app/clients` to the responsive suite at 768/1024.
- **Blocks launch:** No (phones and desktop unaffected).
- **Who acts:** Developer.

#### ADM-01 — Admin launch-metrics endpoint returns 500
- **Severity:** P2
- **Area:** Administration / reporting
- **Finding:** `GET /api/admin/launch/metrics` returns `500 {"error":"Something went wrong. Please try again."}` against the isolated build with a master-admin session, while `/api/admin/launch/readiness` (200), `/api/admin/billing` (200) and `/api/admin` (200) succeed. The route aggregates several queries; `failure()` hides the cause, and no server log was reachable.
- **Evidence:** Reproduced on `http://localhost:3100` with the `owner@example.com` fixture session; the same handler is deployed at `src/app/api/admin/launch/metrics/route.ts`.
- **Reproduction:** Sign in as master admin → `GET /api/admin/launch/metrics`.
- **Impact:** Launch/revenue/provider reporting is unavailable to the operator at the moment it matters most. No customer-facing impact.
- **Resolution:** Surface a bounded server-side error code, reproduce against the production schema shape, and fix the failing aggregate; add a test that asserts 200 for a seeded workspace.
- **Blocks launch:** No, but it blocks operational visibility.
- **Who acts:** Developer.

#### AUTH-01 — No IP-based throttle on the application auth endpoint
- **Severity:** P2
- **Area:** Authentication / abuse resistance
- **Finding:** `/api/auth` enforces a per-(action, email) counter of 10 attempts per minute. There is no per-IP limit at this layer. Better Auth's own database limiter (20/minute/IP) lives in its HTTP router, which the app bypasses by calling `auth.api.*` directly. Production also reports `captchaSiteKey: ""`, so no CAPTCHA is in front of sign-in, reset or resend.
- **Evidence:** `src/lib/auth-rate-limit.ts` (hashed key on action+email, 60 s window), `src/app/api/auth/route.ts` (calls `auth.api.*`), `src/lib/auth.ts` (limiter configuration), production `GET /api/config` → `{"captchaSiteKey":""}`.
- **Reproduction:** Code trace; no production brute-force was attempted.
- **Impact:** Credential spraying across many distinct email addresses from one host is not throttled, on a public signup surface with no CAPTCHA.
- **Resolution:** Apply the existing `allowRequest(scope, clientIp(request), …)` helper to sign-in, recover and verify-resend, and keep the per-email counter as a second gate. Consider Turnstile before enabling paid traffic.
- **Blocks launch:** No, but recommended before marketing.
- **Who acts:** Developer; owner for CAPTCHA keys.

#### SEC-01 — Public address lookups can consume a workspace's billed address allowance anonymously
- **Severity:** P2
- **Area:** Integrations / cost abuse
- **Finding:** `/api/address/autocomplete` and `/api/address/validate` take a `host` query parameter, resolve the workspace from the public booking slug, and record billable Smarty usage against that workspace. Protection is per-IP only (60/min and 30/min); there is no session, CAPTCHA or proof the caller is actually on that booking page.
- **Evidence:** `src/app/api/address/autocomplete/route.ts`, `src/app/api/address/validate/route.ts`, `src/lib/address-workspace.ts` (workspace from `host`), `src/lib/smarty/client.ts` (billable usage attribution).
- **Impact:** Anyone who knows a public booking slug can burn that tenant's monthly address allowance from rotating IPs; worst case it falls back to the platform key.
- **Resolution:** Bind anonymous lookups to a booking-page session token issued by the booking route, or require CAPTCHA; keep per-IP limits.
- **Blocks launch:** No.
- **Who acts:** Developer.

#### DB-02 — Data migrations run during the production build, forward-only
- **Severity:** P2
- **Area:** Deployment / database
- **Finding:** `npm run build` executes `scripts/migrate.mjs --if-configured`, so every Vercel production build mutates the live schema before promotion. Migration 110 deletes two settings rows and rewrites coupon/add-on targets; 111 changes subscription columns. Neither has a down script (`postgres/rollback/` contains only 106 and 107).
- **Evidence:** `package.json` build script; `scripts/migrate.mjs`; `postgres/migrations/110_single_billing_catalog.sql`, `111_billing_payment_recovery.sql`; `postgres/rollback/` listing.
- **Impact:** A build that migrates and then fails leaves the previous deployment running against a newer schema. Rolling the app back before 110 would find the retired `pricing` settings key gone.
- **Resolution:** Run migrations as an explicit release step, add a tested rollback/restore path for 110/111 (or make them idempotent and backward-compatible), and gate promotion on the migration result.
- **Blocks launch:** No, but it is the highest-risk deployment practice found.
- **Who acts:** Developer.

#### DB-03 — Migration ordering and drift are not validated
- **Severity:** P2
- **Area:** Database
- **Finding:** The runner sorts filenames lexicographically and never compares numeric prefixes. Duplicate prefixes exist (`034_`, `037_`, `095_`, `096_`), numbering gaps exist (059/060/108/109), and a migration added later with a lower number will run after higher ones. A migration file deleted from the repository leaves an orphan checksum row that the runner never reports.
- **Evidence:** `scripts/migrate.mjs` (`readdir(...).sort()`), `postgres/migrations/` listing.
- **Resolution:** Enforce unique, monotonically increasing numeric prefixes in CI and fail on checksum rows with no matching file.
- **Blocks launch:** No.
- **Who acts:** Developer.

#### NOT-01 — "Email ready" does not mean the sender domain is verified
- **Severity:** P2
- **Area:** Notifications
- **Finding:** `mailReady()` only checks that a provider key and a sender address are non-empty. The admin diagnostics endpoint does query `/domains` and flags `test_sender`/`unlisted`/`unverified`, and signup fails closed at send time, but the headline readiness indicator can read "ready" with an unverified domain.
- **Evidence:** `src/lib/mail.ts` (`mailReady`), `src/lib/resend-diagnostics.ts`.
- **Impact:** Operators can believe email is launch-ready when the first real send will be rejected or land in spam.
- **Resolution:** Make readiness include the domain verification state, and show the diagnostics result next to the "delivery verified" badge.
- **Blocks launch:** No, but must be checked before paid traffic.
- **Who acts:** Owner (Resend) + developer.

### P3

| ID | Area | Finding | Evidence | Resolution | Actor |
|---|---|---|---|---|---|
| SEC-02 | Security | `sameOrigin` compares `Origin` with `request.nextUrl.origin`, which derives from the request `Host` header rather than a fixed canonical origin. Browser CSRF is still blocked; this is defense-in-depth. | `src/lib/server.ts` (`sameOrigin`) | Compare against `NEXT_PUBLIC_APP_URL`/an allowlist of production hosts. | Developer |
| SEC-03 | Security | `/api/health` discloses `accounts: "configured"` and `version` unauthenticated. | Production body `{"status":"ok","accounts":"configured","version":"0.1.0"}` | Return bare status publicly; keep detail admin-only. | Developer |
| SEC-04 | Data | RLS is enabled on `public.*` but never `FORCE`d and the app connects as the owning role, so policies do not act as a second gate. Isolation rests on route-level `WHERE user_id=…`. | Migration grep for `FORCE ROW LEVEL SECURITY`; `src/lib/postgres-backend.ts` | Add FORCE RLS for the app role, or document the design and keep the route predicate tests. | Developer |
| SEC-05 | Security | Public `/api/book*` rate limits are per-IP only (10/hour, 40/day); a shared NAT can throttle a whole office. This was observed locally as `429` after repeated audit attempts. | `src/lib/booking-protection.ts` | Keep, but consider a per-email dimension and clear operator-facing copy. | Developer |
| AUTH-02 | Auth | The auth counter resets every 60 s with no backoff or lockout, so 14,400 guesses/day per address remain possible. | `src/lib/auth-rate-limit.ts` | Progressive delay + lockout after repeated failures. | Developer |
| AUTH-03 | Auth | `private.auth_attempts` is never pruned, while `/privacy` promises roughly two days of retention. | `src/lib/auth-rate-limit.ts`; `src/app/privacy/page.tsx` | Add a scheduled cleanup. | Developer |
| AUTH-04 | Auth | Verification/reset links are built from the request origin and no `trustedOrigins` is configured; alternate deployment aliases are not canonicalised for links. | `src/app/api/auth/route.ts`; `src/middleware.ts` | Pin links and callback URLs to `NEXT_PUBLIC_APP_URL`. | Developer |
| BIL-02 | Billing | `BILLING_CHECKOUT_ENABLED` is documented as the paid-checkout switch but is only consulted on a branch that unconditionally returns 409; the real switches are the launch control and `platform_settings.billing.enrollmentEnabled`. | `src/app/api/billing/route.ts`; `.env.example` | Remove the dead switch or wire it to the same gate. | Developer |
| BIL-03 | Billing | Readiness requires sandbox + lifecycle acceptance records within 30 days, so checkout silently re-closes a month after the last acceptance run, with no expiry warning. | `src/lib/launch-controls.ts`; `src/lib/billing-readiness.ts` | Show the expiry date and warn before it lapses. | Developer |
| BIL-04 | Billing | Master Admin still shows legacy plan labels ("Individual (v3)", "Teams (v3)") and a legacy price-mapping table; aliases resolve to current plans, so no customer sees obsolete pricing. | `src/components/admin-subscriptions.tsx`, `src/components/entitlement-admin.tsx` | Relabel or remove. | Developer |
| ADM-02 | Admin | The admin layout does not guard; each page must remember `requirePageSession`. All current pages comply. | `src/app/admin/layout.tsx` | Add a layout-level guard as a second line of defence. | Developer |
| ADM-03 | Admin | Five admin endpoints have no UI consumer: `provider-health`, `launch/readiness`, `launch/metrics`, `launch/suppliers`, `launch/video`. | Component grep | Either surface them or remove them. | Developer |
| ADM-04 | Admin | Signed-out `/admin` and subroutes return HTTP 200 with a streamed redirect payload rather than a 3xx. Body contains only the loading shell; no data leak found. | `curl -I https://gozenvio.com/admin` → 200 | Return a real redirect for monitoring/cache hygiene. | Developer |
| UX-02 | UX | `/app` renders no `h1` at 390 and 1440 px (other routes do). | Playwright `h1: 0` on `/app` | Ensure the dashboard has one primary heading. | Developer |
| UX-03 | UX/Docs | `/marketplace` 404s because the storefront is gated off, and `/book` has no index route. README still describes catalog browsing as working. | Production curls; `src/lib/marketplace-visibility.ts`; `src/app/book/[host]` only | Enable deliberately or correct the docs; optional `/book` landing redirect. | Owner/developer |
| UX-04 | Content | `/pricing` renders a large hero claim ("Everything Your Business Needs. Just $19.99 a Month.") above a five-plan catalog, which is accurate but can read as a single-price offer; confirm the marketing intent. | Rendered production text | Owner copy review. | Owner |
| NOT-02 | Notifications | A Resend `delivered` webhook does not promote notification attempts from `accepted` to `delivered`, so reporting under-claims success (never over-claims). | `src/lib/resend-webhook.ts`; `notification_attempts` | Promote on `delivered` for accurate reporting. | Developer |
| PERF-01 | Performance | Every HTML response, including public marketing pages, is `cache-control: private, no-cache, no-store`. Public pages are never CDN-cached; TTFB measured 0.2–1.3 s. | Production response headers | Allow short shared caching for static marketing routes if pricing is not per-request. | Developer |
| PERF-02 | Dependencies | `npm audit --omit=dev` reports 2 vulnerabilities: `next` (moderate, fix requires 15.5.29 outside the stated range) and `node-forge` (low). `--audit-level=high` passes. | `npm audit` | Plan the Next patch release; patch `node-forge` transitively. | Developer |
| PERF-03 | Performance | No load test or Core Web Vitals capture exists for the signed-in shell or the booking page. | Repository search | Add a synthetic check on the booking page before paid traffic. | Developer |
| DB-04 | Data | Migration 110 rewrites `catalog_targets` only where NULL or overlapping v3/v4, then requires exactly `{plans}`. A pre-existing coupon row with an empty array would make the migration fail at build time. Not testable without production data. | `110_single_billing_catalog.sql`; earlier constraint allowed `'{}'` | Pre-check and normalise empty arrays; verify in production before the next build. | Developer/Owner |
| REL-02 | Release | One historical production deployment for `120397d` ended `ERROR` with `function_creation_throttled`; unrelated to this release and not current. | Vercel deployments `state=ERROR` | No action beyond awareness. | — |

### Verified strengths (evidence, not assumption)

- **Tenant scoping:** every priority route reviewed (`clients`, `bookings`, `bookings/edit`, `cancel`, `reschedule`, `inbox`, `documents`, `envelopes`, `portal`, `teams`, `workspace`, `appointment-payments`, `assistant`, `nfc`, `support`, `admin/*`) derives the tenant from the session or a hashed token and adds an ownership predicate. Unauthenticated calls to `/api/admin`, `/api/clients`, `/api/bookings`, `/api/inbox` returned 401 in production.
- **No SQL injection surface found:** all interpolated SQL comes from constant fragments; values are bind parameters. The only `dangerouslySetInnerHTML` uses are a generated QR SVG and the static theme boot script.
- **Credential handling:** Integration Vault uses AES-256-GCM with a random IV per value; portal, guest-upload, invite and signing tokens are stored only as SHA-256 hashes. Admin user deletion requires typing the exact email; account deletion requires the password plus typed `DELETE`.
- **Webhook security:** Stripe signature verification on the raw body with mode checking; Resend/Twilio/Telnyx/Daily/Gelato signatures verified; per-event idempotency claims committed before business work; duplicates acknowledged.
- **Billing integrity:** retired or grandfathered Stripe prices are rejected for new purchases (`verifyChangePrices` requires `catalog_version`, active price, exact amount, interval and `interval_count === 1`); proration uses a server-computed Stripe invoice preview behind a signed, expiring token.
- **No false delivery claims:** account mail requires a provider message id; delivery jobs become `sent` only on provider acceptance, timeout/crash becomes `uncertain` and is not auto-retried; bounce/complaint suppression is applied before send.
- **Booking history:** edits bump `revision` and write `private.booking_activity` with previous/new values; cancellation preserved the row and its history in the isolated journey.

## D. Verified versus unverified

### D1. Release state — verified directly

| Item | Value | Source |
|---|---|---|
| Production commit | `3c4502f1e269a787c89afdb841cd5318926cabdf` | Git `rev-parse` + Vercel deployment metadata |
| Production deployment | `dpl_FWWZVLRR9M3yd1pEBSe8yAhw1dir` | Vercel API |
| State | `READY`, `readySubstate: PROMOTED`, alias assigned | Vercel API |
| Alias | `gozenvio.com` (and `zenvio-git-main-…vercel.app`) | Vercel metadata |
| `main` vs audited branch | identical (0 ahead / 0 behind), `HEAD` is an ancestor of `main` | Git |
| PR #112 | **Already merged** 2026-12-01T23:54:56Z by `freebuff-web[bot]`, base `main`, head `freebuff/d284f4d9288638dd76612b7a`, merge commit `46a823b` | GitHub API |
| Queued / building deployments | none | Vercel `state=QUEUED` → 0, `state=BUILDING` → 0 |
| Canceled deployments | four historical `CANCELED` builds, newest `3ad66fc` (2026-12-01, superseded docs commit); none is aliased or current | Vercel `state=CANCELED` |
| Failed deployments | one historical `ERROR` (`function_creation_throttled`, commit `120397d`), not current | Vercel `state=ERROR` |
| Health | `{"status":"ok","accounts":"configured","version":"0.1.0"}` | `GET /api/health` |

### D2. Proven by direct execution or live observation

- Production HTTP: 20 routes measured. All expected pages returned 200 with correct HTML; `/marketplace` and `/book` returned 404 (explained in UX-03); `/api/health` 200. TTFB 0.2–1.3 s.
- Production headers: CSP, HSTS `max-age=63072000`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/mic/geolocation denied).
- Production authorization: `/api/admin`, `/api/admin/users`, `/api/admin/billing`, `/api/clients`, `/api/bookings`, `/api/inbox` → **401** without a session. A `POST /api/auth` with no/foreign Origin → **403**.
- Production catalog: all eight figures exact in `/api/pricing`; Team seats = 3; extra seat `$5.00/$48.00`; `previewOnly:false`, enrollment enabled for all three plans and both periods.
- Production config: `accounts:true`, `signupOpen:true`, `waitlistEnabled:true`, `captchaSiteKey:""`.
- Production pricing page: publishes the catalog, states paid annual billing, and shows "Zenvio is open for new workspaces"; no obsolete prices found in the rendered copy.
- Local checks on the audited commit: `npm run typecheck` **0**; `npm test` **710 pass / 0 fail / 0 skipped**; `npm run build` **0**; `npm audit --omit=dev --audit-level=high` **0** (2 lower-severity advisories).
- Isolated end-to-end journey (local PostgreSQL 55432, app from the audited build):
  - `GET /api/book` returned 28 slots for 2026-12-04.
  - `POST /api/book` **201**, booking row `confirmed`, `revision 0`, `contact_id` populated and the contact email matched the guest; confirmation + reminders + workflow jobs created for guest and host.
  - Unauthenticated `POST /api/bookings/edit` → **401**.
  - `POST /api/reschedule` (`move`) **200**: revision `0 → 1`, old reminders `cancelled`, new reminders and `booking_changed` queued at revision 1 to guest and host.
  - `POST /api/bookings/edit` with a structured service address **200**: booking location updated; `appointment_location_update` notifications queued to **both** guest and host, each carrying kind `booking_changed` (subject "Appointment Location Updated: Discovery call").
  - `POST /api/cancel` with the cancellation token **200**: status `cancelled`, revision `2`, all reminders/reschedules `canceled`, `booking_cancelled` queued to both parties.
  - Concurrent identical-slot bookings: **201 + 409**, error copy "That time was just booked. Please choose another.", and **exactly one** confirmed row in the database.
- Responsive measurement (isolated build, signed-in fixtures) at 390/768/1024/1440 on 20 routes: no overflow, no console errors, no lorem/TODO/placeholder text, and the public booking page renders. `/app/clients` is the single exception (UX-01).

### D3. Inspected in code but not executed

- Recurring series, waitlist queue/offer, class enrolment, team booking, attendance marking, manual appointment creation.
- Registration → verification email → sign-in round trip; password reset round trip; account deletion/export; duplicate-account and resend-verification behaviour; deactivated-account rejection (inspected, not exercised).
- Stripe live or test-mode Checkout, plan/seat changes, cancellation-at-period-end, coupon redemption, proration invoices, refunds, failed-payment grace.
- Resend/Twilio/Telnyx real sends, bounce/complaint handling, inbound email.
- Google/Microsoft calendar create/update/delete, busy-time filtering.
- Marketplace/Gelato, NFC studio, e-sign envelopes, documents, video rooms, wallet passes, AI assistant actions, support desk, staff-permission delegation.

### D4. Could not be verified — exact missing access

| Missing access | What it prevents |
|---|---|
| Production database / Neon console | Migration state and checksums, row counts, subscription state, PITR retention, restore rehearsal, two-account production data isolation. |
| Stripe dashboard (live) | Duplicate active products/prices, live endpoint event coverage, tax settings, real coupon and subscription objects. |
| Resend dashboard / a seed mailbox | Verified domain, sender identity, inbox placement, SPF/DKIM/DMARC alignment, webhook delivery records. |
| Google / Microsoft test accounts | Two-way calendar sync and busy-time filtering. |
| Vercel env var values and runtime logs | Confirmation of `BILLING_VALIDATED`, `RESEND_API_KEY`, `CRON_SECRET`, scheduler provider, and the stack trace behind the admin metrics 500. The integration became unavailable part-way through the audit. |
| A second real account | Controlled cross-tenant UI test on production. Isolation was proven by code tracing plus 401s, not by two live sessions. |
| A physical phone | iOS/Android safe-area, keyboard and install-prompt behaviour. |

## Feature inventory (actual platform, as deployed)

| Capability | Status | Evidence |
|---|---|---|
| Scheduling, booking pages, reschedule, cancel, notifications | **Implemented** | Verified journey; routes under `src/app/api/book*`, `src/app/book/[host]` |
| CRM / clients | **Implemented** | `src/app/api/clients`, `/app/clients`; contact auto-created on booking (verified) |
| Smart Cards, QR, vCard | **Implemented** | `src/app/p/[slug]/{qr,vcard,click,lead}`, `src/app/app/smart-cards`; wallet passes gated by env |
| Documents / envelopes / e-sign | **Implemented** | `src/app/api/{documents,envelopes,envelope-sign}`, `/sign/envelope` |
| Inbox / messaging (email) | **Implemented** | `src/app/api/inbox`, Resend inbound route |
| SMS | **Implemented, disabled by default** | Telnyx gated by `TELNYX_MESSAGING_ENABLED` + flag + per-workspace registration; Twilio legacy inbound only |
| Waitlists, classes, recurring series | **Implemented** | `api/bookings/waitlists`, `api/classes`, `api/bookings/recurring` |
| Jobs / work orders, automation | **Implemented** | `api/work-orders`, `api/workflows`, `/app/jobs`, `/app/automation` |
| Growth: offers, gift cards, memberships, balances, referrals | **Implemented; checkout gated** | `api/growth/*`, `lib/referrals.ts`; growth checkout needs its own validation flags |
| Marketplace / print-on-demand | **Implemented but hidden in production** | `/marketplace` → 404; `marketplaceVisible()` requires an explicit platform setting |
| NFC studio | **Implemented** | `api/nfc/*`, `/app/smart-cards/nfc-studio`, admin monitor |
| Video meetings | **Partial / off unless configured** | Daily adapter behind `DAILY_VIDEO_ENABLED` + key; otherwise unavailable and pass-through links |
| AI assistant | **Implemented** | `api/assistant/*`, entitlement-gated; no live model call made in this audit |
| **Advertising** | **Not implemented** | No module, table, route or screen; only a privacy-policy mention |
| **Affiliate monetization / payouts** | **Not implemented** | No affiliate links, commissions or seller payouts; "payouts" in the UI means Stripe Connect status for the host's own appointment payments |
| **Revenue Center** | **Not implemented** | No route or component; owner revenue lives in master-only Financial Intelligence |
| Campaigns | **Partial** | UTM link builder + attribution reporting only; no outbound send or scheduling |
| Master Admin console | **Implemented, one broken endpoint** | DB-backed roles, per-page and per-API enforcement; metrics 500 (ADM-01) |

## E. Launch blockers

Only genuine blockers, ranked:

1. **BIL-01 — Paid checkout is open but the live money path is unproven.** Either confirm the opening is intentional and execute one controlled purchase + refund, or close checkout. This is the single reason paid acquisition is not GO.
2. **DB-01 — Production backup/PITR and applied-migration state are unverified.** Real customer data has no proven recovery point.
3. **REL-01 — The deployed commit never passed CI; the last run failed.** The project's own full suite (documents, envelopes, Google, marketplace, browser, support) has not validated this build.
4. **OPS-01 — Scheduled work runs 2–3 times a day, not every 5 minutes.** Short-window reminders will be missed. Do not promise reminders/automation until the trigger is fixed and observed.

Everything else in section C is a material defect or hardening item, not a blocker for operating the site.

## F. Owner action list (Tyler)

These require your access, credentials, approval or a decision; none can be completed by a developer alone.

1. **Decide the checkout state.** Confirm that `previewOnly:false` / enrollment enabled is intentional, that `BILLING_VALIDATED` was approved, and that the live catalog is what you want customers to see. If not, close checkout now.
2. **Run one live Starter purchase and refund it.** Verify the subscription row, entitlement, invoice, and webhook record. This is the only way to prove the paid funnel.
3. **Confirm Stripe live endpoint coverage.** Check the existing destination for `https://gozenvio.com/api/billing/webhook` has all 16 required events, including the seven formerly missing: `checkout.session.expired`, `checkout.session.async_payment_failed`, `charge.failed`, `invoice.payment_succeeded`, `customer.updated`, `customer.subscription.paused`, `customer.subscription.resumed`. Do not create a second endpoint.
4. **Verify production database recovery.** Read `private.schema_migrations` (names + checksums), confirm 110/111 are applied, record the Neon PITR retention window and restore owner, and restore one branch as a drill.
5. **Fix the scheduler.** Choose a trigger that honours a 5-minute cadence (Vercel Cron, paid Actions minutes, or an external cron against the existing `CRON_SECRET` endpoint) and confirm at least 12 consecutive runs.
6. **Prove email.** Send a booking confirmation to a seed mailbox; inspect SPF/DKIM/DMARC and spam placement; confirm the Resend domain and sender are the ones the app uses.
7. **Authorize one Google and one Microsoft test account** for a book → reschedule → cancel cycle, and confirm busy-time filtering.
8. **Decide Marketplace and SMS scope.** `/marketplace` is hidden (404) and SMS is disabled; neither should appear in sales material until deliberately launched.
9. **Keep advertising, affiliate payouts and Revenue Center out of launch messaging.** They do not exist in the product; only first-party referral credits do.
10. **Approve the Customers tablet fix and the admin metrics fix** as the next small release.

## G. Developer action list

After audit approval, in this order:

1. **UX-01** — fix `/app/clients` overflow: `min-width:0` on the shell content flex/grid parents, `overflow-x:auto` on the client table wrapper, header allowed to shrink below 1100 px. Add `/app/clients` to the responsive browser suite at 768/1024.
2. **ADM-01** — reproduce `/api/admin/launch/metrics` locally (it returns 500 today), add a bounded error code and a seeded 200 test.
3. **AUTH-01** — apply `allowRequest(scope, clientIp(request), …)` to sign-in, password recovery and verify-resend; keep the per-email limiter as a second gate.
4. **SEC-01** — bind anonymous Smarty autocomplete/validate calls to a booking-page token or CAPTCHA so a public slug cannot spend a tenant's allowance.
5. **OPS-01** — with the owner, replace the GitHub cron trigger; add an alert when the last successful run is older than 15 minutes; add a regression test for a 60-minute reminder created inside the window.
6. **DB-02 / DB-03** — move migrations out of `next build` into an explicit release step; add rollback or a tested forward-compatible path for 110/111; enforce unique numeric prefixes and detect orphan checksums in CI.
7. **REL-01** — add a `push` trigger for `main` (or an explicit post-merge dispatch), fix the `launch.integration.mjs` failure, and require green before promotion.
8. **SEC-02 / SEC-04** — compare `Origin` to a canonical app origin; add `FORCE ROW LEVEL SECURITY` for the app role or document and test the route-level isolation contract.
9. **UX-02** — give `/app` a single `h1`.
10. **NOT-02** — promote notification attempts to `delivered` on the Resend `delivered` event.
11. **PERF-01** — allow short shared caching on public marketing routes if pricing is not personalised per request.
12. **PERF-02** — plan the Next.js patch (audit fix requires `15.5.29`, outside the current range) and update `node-forge` transitively.
13. **Tests** — add coverage for location-change copy (previous vs new address, replacement-guest redaction), the concurrent double-booking 409, and the tablet Clients layout. These paths are correct today but only the isolated journey exercised them.

No source file was changed during this audit.

## H. Release recommendation — PR #112

**PR #112 should neither be merged nor revised: it is already merged.**

- State: `closed`, `merged: true`, merged 2026-12-01T23:54:56Z by `freebuff-web[bot]`.
- Base `main`; head `freebuff/d284f4d9288638dd76612b7a`; merge commit `46a823b`.
- Its content ("Harden email verification and clear launch layout defects") is part of `main` and of the audited production build `3c4502f`.

Recommendation: **keep `main` as deployed; do not revert.** The release itself is sound. Treat the items in section G as a small follow-up release, and treat paid traffic as gated on section F items 1–6.

If a new PR is opened for the fixes, it must be the one that finally runs `Upgrade validation` on a `main`-bound commit, and it must go green before promotion.

## I. Final launch checklist (ordered)

1. Owner confirms the checkout/enrollment decision and either approves a live purchase test or closes checkout (BIL-01).
2. Owner executes one live Starter purchase, verifies subscription + entitlement + invoice + webhook record, then refunds (BIL-01).
3. Owner confirms the existing Stripe endpoint has all 16 events, including the seven previously missing (section F3).
4. Owner verifies production migration state and Neon PITR, and completes one restore drill (DB-01).
5. Owner/developer move scheduled jobs to a reliable 5-minute trigger and observe at least 12 consecutive runs (OPS-01).
6. Owner sends a seed booking confirmation and verifies inbox placement and authentication (NOT-01).
7. Developer ships the Clients tablet fix and the admin launch-metrics fix (UX-01, ADM-01).
8. Developer adds the auth IP throttle and the Smarty lookup binding (AUTH-01, SEC-01).
9. Add a `main` CI trigger, fix the failing `launch.integration.mjs` step, and get a green `Upgrade validation` run on the release commit (REL-01).
10. Re-run `npm run typecheck && npm test && npm run build` and the browser suites on that commit.
11. Deploy, confirm the new deployment is `READY`/`PROMOTED` on `gozenvio.com`, and repeat the 20-route production probe plus the 390/768/1024/1440 responsive measurement.
12. Only then open paid acquisition. Until steps 1–6 and 9–11 are complete, market the product as free/open-signup with paid plans "available", not as a proven paid funnel.

---

## Method and limitations

- Release state was read directly from Git, the GitHub API and the Vercel API — not from any prior report. PR #112's state came from the GitHub API, not from its description (which still says "not merged").
- Production behaviour was measured with real HTTP requests. No production write, login, migration, Stripe call or email send was performed.
- Behavioural verification used an isolated local PostgreSQL 16 instance on port 55432, migrations applied by the repository's own runner, and a local production build of the audited commit with `ZENVIO_ISOLATED_FIXTURES=true`. The eight audit-created bookings/contacts are isolated test rows; nothing in production was touched. Rate-limit rows in the *local* fixture database were cleared between attempts so the journey could complete — this was a local test convenience and is not proposed for production.
- Responsive checks used headless Chromium at 390/768/1024/1440 against the isolated build with fixture accounts, because the production workspace requires credentials this audit does not hold. They are representative of the same build but are not production pixel measurements.
- Parallel static reviews covered auth, tenant security, billing, scheduling, administration/feature inventory and database/delivery. Their claims were accepted only where they cited code that this report re-checked or where the behaviour was reproduced here. Claims that could not be reproduced (production database row counts, live admin screens, Stripe mapping counts, live provider acceptance) were **excluded** rather than reported as fact.
- No external penetration test, load test, accessibility audit or Core Web Vitals field capture was performed.
- `npm test` passes 710 tests, but most of those are source-contract assertions. The integration and browser suites that exercise the real database were run only in the targeted form described in section D2, not as the full CI matrix.

