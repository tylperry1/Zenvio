# ZENVIO_FUNCTIONAL_QA_REPORT

**Audit date:** 2026-12-06
**Commit:** `03be42e` · **Production:** https://gozenvio.com (older deployed build)
**Method:** source-level workflow tracing + 21 anonymous production GETs. No account, database, provider
credential, Stripe key or admin session was available.
**Execution status:** **No end-to-end workflow was executed.** Every row below is a static trace unless it is
explicitly marked “Executed”.

## 1. What was actually executed

| Check | Result | Evidence |
|---|---|---|
| Marketing pages `/`, `/about`, `/features`, `/pricing`, `/contact`, `/help`, `/support`, `/demo`, `/early-access`, `/privacy`, `/terms` | 200 HTML | anonymous GET |
| Auth pages `/sign-in`, `/sign-up`, `/reset-password` | 200 HTML | anonymous GET |
| Public booking/profile/portal unknown slugs | 200 with unavailable UI | anonymous GET |
| `/api/health` | 200 `{"status":"ok","accounts":"configured","version":"0.1.0"}` | anonymous GET |
| Private APIs (`/api/bookings`, `/api/clients`, `/api/workspace`, `/api/inbox`, `/api/usage`, `/api/admin/users`, `/api/admin/activity`, `/api/growth/balances`, `/api/messaging/consents`, `/api/jobs`) | 401 JSON | anonymous GET |
| `/admin/gelato` redirect | 307 to `/admin/suppliers?view=integrations` | anonymous GET |
| `/marketplace/orders` | 307 to `/sign-in` | anonymous GET |
| `/marketplace` | 404 (gated by `marketplaceVisible()`) | anonymous GET |
| Local suite | 650/650 tests pass; typecheck 0; build 0 | artifacts/audit |

That is the entire executed scope. Registration, sign-in, booking submission, payment, messaging, file
upload, team invitation, publishing and admin actions were **not executed**.

## 2. Workflow trace

Legend: **Static** = traced through code and APIs only. **Executed** = run against production anonymously.

### 2.1 Registration, verification, recovery — Static only
- Entry: `/sign-up` → `src/components/auth-form.tsx`; `/sign-in`; `/reset-password`.
- Better Auth config: `src/lib/auth.ts` — email+password, min 12 chars, max 128, DB rate limit 20/min/window,
  email verification required only when `mailConfigured()` (Resend key + sender) is true, reset revokes
  sessions, 30-day sessions refreshed daily, cookies via `nextCookies()`.
- Additional pair+IP throttle: `src/lib/auth-rate-limit.ts` (10/min per email+IP, 30/min per IP, hashed keys),
  called from the auth API facade.
- Deactivated accounts are refused at session creation (`databaseHooks.session.create.before`,
  `src/lib/auth.ts:7-13`) and again in `session()` (`src/lib/server.ts:44-49`).
- **Not tested:** actual signup, verification email delivery, token expiry/reuse, reset abuse, enumeration
  timing, cookie attributes on a live response.
- **Static risk observed:** verification enforcement flips with runtime mail configuration; no test proves the
  transition preserves access for already-unverified accounts. Marked for the security auditor.

### 2.2 Onboarding, business profile, publish — Static only
- Entry: `/app/business-profile`, `/app?view=…`, `/admin/setup`, `/app/identity/*`.
- `requirePageSession()` gates every workspace page (e.g. `src/app/app/identity/page.tsx:6`).
- Profile editing delegates to APIs under `/api/profile*`, `/api/profile-design*`, `/api/smart-profiles`.
- Publish state is read from `private.smart_profiles.published` / `private.profile_designs.published`
  (public loader `loadPublicProfile`).
- **Not tested:** save → preview → publish → open public URL; QR regeneration; legacy URL survival.

### 2.3 Public booking — Static only (unknown-slug branch executed)
- Entry: `/book/{host}` → `BookingProfile` (`src/components/booking-profile.tsx`), service step
  `/book/{host}/{event}`, `POST /api/book`.
- Server path: `reserve_booking_intake` / `reserve_booking_details` RPC through `postgresBackend`, inside a
  transaction with `zenvio.user_id` set and `set local role anon`; concurrency exclusion prevents double
  booking (`23P01` → 409 “That time was just booked”).
- Abuse controls: `protectBooking()` = 10/hour + 40/day per IP, optional Turnstile when both keys exist
  (`src/lib/booking-protection.ts:69-80`). Email+host limit of 5/hour is documented and enforced in SQL.
- Notifications: confirmation email queued transactionally, delivered via Resend when configured, retried
  with a 5-attempt limit (`README.md`, lifecycle/mail modules).
- **Executed:** unknown host returns 200 with “This profile isn’t available” (see ROUTE-02), not 404.
- **Not tested:** slot selection, CAPTCHA, submission, duplicate prevention under concurrency, confirmation
  email, `.ics`, calendar conflict checks.

### 2.4 Reschedule / cancel — Static only
- Entry: `/reschedule` (token in fragment), `/cancel`, `/class-cancel`, `POST /api/bookings/edit`,
  `POST /api/cancel`; attendance via `POST /api/bookings/attendance` (reason ≥8 chars, ended confirmed
  appointment only).
- Guest authorization is by cancellation/reschedule token; portal authorization by portal token scoped to
  host + contact (`src/lib/portal.ts`).
- **Not tested:** token possession, expiry, re-use, cross-booking token substitution, notification fan-out.
- **Documentation drift:** root `README.md` still lists rescheduling as unimplemented while `/reschedule`,
  `/api/bookings/edit` and edit UI exist (QA-03).

### 2.5 CRM / clients — Static only
- Entry: `/app/clients`, `GET/POST /api/clients`, contact detail, consent panel
  (`src/components/client-center.tsx`).
- `GET /api/clients` is session-authorized and paginated; the new consent panel reads/writes
  `/api/messaging/consents` with normalized E.164 phone.
- **Not tested:** create/match/merge, duplicate detection, notes, CSV export, consent persistence, cross-tenant
  access attempts.

### 2.6 Calendar and external sync — Static only
- Entry: `/app/calendar`, `/app/connections`, `/api/calendars*` (8 routes), Google OAuth callback/retry,
  Microsoft callback, private ICS feed (`/api/calendars/feed`).
- Google sync uses PKCE, single-use state bound to user, encrypted tokens, stable event IDs, leases and
  bounded retries; conflicts fail closed when Google is unavailable (README).
- Retry cron is declared in `vercel.json` and authenticated by `CRON_SECRET`/GitHub OIDC
  (`src/lib/job-authorization.ts`).
- **Not tested:** OAuth connect/disconnect, busy-time conflict, event creation/cancellation, feed contents,
  cron execution on Vercel.

### 2.7 Team, roles, seats — Static only
- Entry: `/app/team`, `/team/accept`, `/api/teams`, `/api/admin/team`.
- Roles: owner / administrator / staff; permission map `src/lib/team-permissions.ts`; role changes and
  permissions resolved from DB; server action permission map covers invite/revoke/remove/reactivate/event/
  reassign/cancel/rename.
- **Not tested:** invite delivery, acceptance, permission enforcement on every endpoint, removal/revocation
  taking effect, seat counting.

### 2.8 Messaging, SMS consent — Static only
- Entry: `/app/inbox`, `/api/inbox`, `/api/messages`, `/api/messaging/consents`, Twilio/Telnyx/Resend
  webhooks.
- SMS remains gated by `TWILIO_MESSAGING_ENABLED`/vault credentials and consent records; inbound provider
  webhooks verify signatures (`src/lib/twilio.ts`, `resend-webhook.ts`).
- **Not tested:** send, delivery status, inbound webhook, STOP/START handling, consent gating of a real send,
  attachment download authorization.

### 2.9 Documents and signatures — Static only
- Entry: `/app/documents`, `/app/templates`, `/sign/envelope`, portal document list, `/api/documents`,
  `/api/envelopes`, `/api/envelope-sign`.
- 256-bit token stored hashed; atomic signing lock; content+receipt hashes; 14-day expiry; voiding. Uploaded
  PDFs and multiple signers are explicitly out of scope (README).
- **Not tested:** create → sign → download, expiry, concurrent signing, void, portal visibility.

### 2.10 Payments, estimates, portal, marketplace — Static only (public statuses executed)
- Entry: `/app/payments`, `/app/jobs`, `/portal/{token}`, `/purchase/complete`, `/marketplace*`,
  `/api/appointment-payments`, `/api/growth/*`, `/api/marketplace/*`.
- Stripe webhooks verify signatures; marketplace checkout validates DB prices, locks inventory, snapshots
  items, accepts confirmation only from signed webhook or authenticated reconciliation; checkout is disabled
  by default (README).
- **Executed:** `/portal/doesnotexist` 200 unavailable UI; `/marketplace` 404 while gated;
  `/marketplace/orders` 307 to sign-in; `/marketplace/p/x` 404.
- **Not tested:** checkout, payment, refund, order lookup, portal approval/pay/message, invoice reconciliation.

### 2.11 Analytics and link tracking — Static only
- Entry: `/app/identity/analytics`, `/app/marketing`, `/p/{slug}` view/click/lead routes, `/c/{token}`.
- Views are incremented per profile/day/channel (`src/lib/smart-cards.ts:191-192`); `/c` redirect records the
  card tap once and passes `from=c` to avoid double counting; bots filter through view-channel resolution.
- **Not tested:** real event generation, aggregation correctness, attribution, bot classification, exports.

### 2.12 Compliance/privacy and PWA — Static only
- Legal pages are static server-rendered; privacy request/deletion flows live in `src/lib/account-data.ts`
  and settings, with deletion refusals for retained records (README).
- PWA manifest/service worker exist and are served (`/manifest.webmanifest` 200, `/sw.js` 200 no-store).
- **Not tested:** consent capture, data export, deletion, retention, install/offline behaviour.

## 3. Findings

### QA-01 — Disabled features fail without a user-facing explanation — LOW
- **Category:** Workflow / feature-gating UX · **Routes:** `/marketplace`, any feature-flagged `/app/*`
- **Evidence:** middleware redirects a disabled feature page to `/app` with no message
  (`src/middleware.ts:46`), and a disabled marketplace renders `notFound()` (`src/lib/studio/page-access.ts:8`).
  API callers receive `{"error":"This feature is not available."}` with 404.
- **Actual:** a bookmarked or shared link silently lands on the dashboard or a bare 404. **Expected:** an
  explanatory “not available on this workspace” state or a redirect with a notice.
- **Impact:** users conclude the product is broken or lose context; support tickets.
- **Correction:** route disabled features to a shared unavailable page carrying the feature name and a
  support link; keep API 404s as they are.
- **Verification:** Confirmed static + production `/marketplace` 404. Feature-flag values not inspected.
- **Remediation:** Open · **Likelihood:** Medium · **Impact:** Low

### QA-02 — Booking and portal pages are client-rendered, so shared links have no outcome metadata — LOW
- **Category:** Functional/SEO · **Routes:** `/book/[host]`, `/portal/[token]`
- **Evidence:** both pages return a client shell; `/book/doesnotexist` returns title “Choose an appointment”
  regardless of validity, and `/portal/...` returns “Client portal” (production probes). Profile data is
  fetched in the browser (`src/components/booking-profile.tsx:30-40`, `src/components/client-portal.tsx:76`).
- **Actual:** link previews and crawlers see a generic title; status is 200 for invalid links.
  **Expected:** server-rendered metadata for valid resources and 404 for invalid ones (overlaps ROUTE-02).
- **Impact:** poor previews on the exact links businesses share; monitoring cannot detect dead links.
- **Correction:** resolve host/token server-side for metadata and status, then hydrate the interactive form.
- **Verification:** Confirmed anonymously; signed-in/valid-token variant not tested.
- **Remediation:** Open · **Likelihood:** Certain · **Impact:** Low

### QA-03 — README contradicts the shipped reschedule/edit capability — LOW
- **Category:** Documentation / misleading interface · **Component:** root `README.md`
- **Evidence:** `README.md` “Current limits” says “rescheduling … remain unimplemented”, while
  `src/app/reschedule/page.tsx`, `src/app/api/bookings/edit/route.ts`, the edit surface
  (`src/components/appointment-detail.tsx`) and `tests/appointment-edit-surface.test.mjs` exist.
- **Impact:** operators/testers may skip a shipped workflow or assume a guest cannot self-serve; audit and
  support decisions rest on stale docs.
- **Correction:** update the limits section to describe token-based reschedule/edit and its constraints.
- **Verification:** Confirmed static (docs vs routes). Workflow not executed.
- **Remediation:** Open · **Likelihood:** Certain · **Impact:** Low

### QA-04 — Health endpoint is liveness-only in HEAD but discloses configuration in production — INFORMATIONAL
- **Category:** Observability / drift · **Route:** `/api/health`
- **Evidence:** HEAD `src/app/api/health/route.ts` returns only `{status:"ok"}`. Production returns
  `{"status":"ok","accounts":"configured","version":"0.1.0"}`, i.e. an older build.
- **Impact:** production reveals configuration/version anonymously (minor), and a “healthy” response says
  nothing about database connectivity in either build. Operators should not use it as readiness.
- **Correction:** deploy HEAD; keep readiness (DB/provider checks) separate and authenticated.
- **Verification:** Confirmed dynamically + static. DB health not tested.
- **Remediation:** Mitigated in code, not deployed · **Likelihood:** Certain · **Impact:** Low

### QA-05 — Confirmation email depends on runtime mail configuration — INFORMATIONAL
- **Category:** Workflow robustness · **Component:** booking notification queue
- **Evidence:** confirmation/cancellation mail is queued transactionally and delivered through Resend when
  configured, retried on activity with a five-attempt/five-minute backoff (README; `src/lib/lifecycle.ts`,
  `src/lib/mail.ts`, `src/lib/resend-diagnostics.ts`).
- **Impact:** bookings still succeed without mail, but guests may never receive confirmation; the failure is
  visible only through admin diagnostics. Documented, not a defect.
- **Correction:** surface undelivered notifications in the owner UI and expose a resend action (partially
  present in admin process buttons).
- **Verification:** Static only; delivery not tested.
- **Remediation:** Open (operational) · **Likelihood:** Medium when mail is misconfigured · **Impact:** Medium

## 4. Coverage limitations

- **Not executed:** every authenticated workflow, every mutation, every webhook, email/SMS delivery, Stripe,
  file upload, calendar OAuth, team invite/accept, document signing, deletion/export.
- **No test data / database:** RLS, constraints, double-booking concurrency and migration state are unverified
  here (see DATABASE and TENANT reports).
- **No mobile/visual QA:** layout, overflow and touch targets were not observed (see UX report).
- Passing unit tests (650) are not evidence that these workflows succeed end to end; most are static contract
  tests and require a local Postgres for the integration subset, which was not available.
