# Zenvio 2.0 — Independent Security Audit

- **Date:** 2026-12-06
- **Auditor:** independent, read-only audit
- **Repository:** tylperry1/Zenvio, branch `freebuff/7b634b9f79b7a73c242fdc3a`, HEAD `03be42e`
- **Production:** https://gozenvio.com (anonymous, read-only probes only)
- **Scope:** application security, authentication, authorization, tenant isolation, API security,
  injection, browser security, secrets, uploads, audit logging
- **Out of scope / not performed:** credentialed testing, live database inspection, destructive or
  load testing, payment/email/SMS delivery tests, actual penetration testing

## 1. Executive summary

Zenvio's security engineering is materially stronger than a typical pre-launch SaaS: server-side
session resolution on every request, database-resolved admin roles, capability-gated support tooling,
hashed rate-limit keys, content-sniffed uploads, HMAC/signature-verified webhooks, GitHub-OIDC job
authorization, and parameterized SQL with allow-listed identifiers. No Critical or High exploitable
vulnerability was confirmed by static review and anonymous probing.

Two issues dominate the residual risk:

1. **Production is not running the audited build.** Live evidence (CSP, `/api/health` body) proves the
   deployed release predates HEAD. The P1 nonce CSP and the minimized health response are committed
   but not live. Prior remediation claims therefore cannot be treated as deployed.
2. **Tenant isolation is application-enforced for most of the schema.** Only five legacy `public`
   tables have RLS policies; there is no `FORCE ROW LEVEL SECURITY` anywhere, and newer features query
   the schema as the owning database role with hand-written `user_id` filters. No missing filter was
   found in the routes reviewed, but a single future omission would be a cross-tenant breach with no
   database backstop.

Additionally, the platform's highest-value account (master admin, cross-tenant by design) has no
multi-factor authentication.

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 0 confirmed (1 release blocker: deployment drift) |
| Medium | 3 |
| Low | 7 |
| Informational | 6 |

## 2. Method and evidence standard

- Static review of `src/lib/auth.ts`, `src/lib/server.ts`, `src/lib/admin.ts`, `src/lib/auth-rate-limit.ts`,
  `src/lib/booking-protection.ts`, `src/lib/job-authorization.ts`, `src/lib/uploads.ts`,
  `src/lib/guest-uploads.ts`, `src/lib/support.ts`, `src/lib/support-ops.ts`, `src/lib/support-visitor.ts`,
  `src/lib/postgres-backend.ts`, `src/middleware.ts`, `src/lib/csp.ts`, and sampled API routes.
- Automated route scan over all **163** `src/app/api/**/route.ts` files for auth markers, same-origin
  checks, body limits, SQL interpolation and method surface.
- Anonymous HTTPS GET/OPTIONS probes against production (≤ 30 requests, 1 s spacing). No payload
  fuzzing, no authentication attempts, no writes.
- `npm ci`, `npm test` (650/650), `npm run typecheck` (0), `npx next build` (0), `npm audit` (1 low).
- Migration review: 109 files in `postgres/migrations`, plus the legacy `supabase/` directory.

Everything requiring a database, an account, an email inbox or provider credentials is marked
**Not tested — no authorized test environment**. No claim below rests on a prior QA report.

### Prior remediation reviewed (not assumed)

The repository's earlier audit listed F1–F7. Independent checks in HEAD:

| Item | HEAD state | Deployed state |
|---|---|---|
| F1 `next` 15.5.29 | `package.json` confirms | Not verifiable from outside |
| F2 `better-auth` 1.7.16 | `package.json` confirms | Not verifiable from outside |
| F3 `clientIp` prefers `x-vercel-forwarded-for` | `src/lib/booking-protection.ts` confirms | Not verifiable |
| F4 `/api/health` liveness-only | `src/app/api/health/route.ts` returns only `{status:"ok"}` | **Contradicted**: live body includes `accounts` and `version` |
| F5 least-privilege support defaults | `src/lib/support-options.ts` | Not verifiable |
| F6 nonce CSP on `/app`, `/admin` | `src/lib/csp.ts`, `src/middleware.ts` | **Contradicted**: live CSP uses `'unsafe-inline'`, no nonce |
| F7 auth throttle by email+IP | `src/lib/auth-rate-limit.ts` | Not verifiable |

The F4/F6 contradictions are the basis of SEC-01.

## 3. Findings

### SEC-01 — Production runs an older build than the audited commit
- **Severity:** MEDIUM (release blocker; security-relevant drift)
- **Category:** Deployment / configuration integrity
- **Component:** Vercel production deployment
- **Route/component:** global headers, `/api/health`, `/app`, `/admin`
- **Description:** The live deployment does not match HEAD. Two independent signals:
  (a) `/api/health` returns `{"status":"ok","accounts":"configured","version":"0.1.0"}` while HEAD's
  route returns only `{"status":"ok"}`; (b) `/app` and `/admin` return
  `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com` with no nonce and omit
  `object-src 'none'`, while HEAD's `strictCsp()` emits a nonce and `object-src 'none'`.
- **Evidence:**
  ```
  $ curl -s https://gozenvio.com/api/health
  {"status":"ok","accounts":"configured","version":"0.1.0"}
  $ curl -sI https://gozenvio.com/app | grep -i content-security-policy
  ... script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com ...
  ```
  `src/app/api/health/route.ts` returns only `{status:"ok"}`; `src/lib/csp.ts` defines `strictCsp(nonce)`.
- **Reproduction:** fetch `/api/health` and the response headers for `/app`.
- **Actual vs expected:** actual = older build with weaker console CSP and extra health detail;
  expected = audited HEAD deployed, nonce CSP active on `/app` and `/admin`.
- **Impact:** Security fixes reviewed in this audit (CSP, health minimization, header parity) are not
  protecting production. Other unreviewed deltas between the deployed commit and HEAD may exist.
- **Recommended correction:** deploy the audited commit through the normal release process, then
  re-check `/api/health`, CSP nonce/theme hash on `/app` and `/admin`, and the deployed commit SHA.
  Add a post-deploy smoke check that asserts these.
- **Likelihood:** certain (observed). **Impact:** medium.
- **Verification:** Confirmed by anonymous dynamic probing + source comparison.
- **Remediation status:** Open (deployment action, not code).

### SEC-02 — Master admin has no multi-factor authentication
- **Severity:** MEDIUM
- **Category:** Authentication
- **Component:** `src/lib/auth.ts`, admin console
- **Description:** Better Auth is configured with email/password only. A search for
  `twoFactor|mfa|totp` across `src/lib/auth.ts`, `src/lib/admin.ts` and `src/app/api/auth` returns no
  matches. The master admin can read every tenant's account data, manage subscriptions, rotate provider
  credentials, impersonate support views and change pricing. A single phished or reused password is
  therefore a platform-wide compromise.
- **Evidence:** `src/lib/auth.ts` config contains `emailAndPassword`, `emailVerification`, `session`,
  `rateLimit`, `plugins:[nextCookies()]` — no second factor. `grep -rn 'twoFactor|mfa|totp'` → none.
- **Reproduction:** sign in with only email + password (requires an account; not performed).
- **Actual vs expected:** actual = single factor; expected (for a cross-tenant administrator) = TOTP or
  WebAuthn second factor, at minimum on master-admin sessions.
- **Impact:** Account takeover escalates to full platform and customer-data compromise.
- **Recommended correction:** enable Better Auth's two-factor plugin or an equivalent TOTP/WebAuthn
  factor for `platform_roles` holders; require re-authentication for credential rotation and destructive
  account actions.
- **Likelihood:** low–medium (credential phishing/reuse). **Impact:** high.
- **Verification:** Confirmed by code inspection; exploit not attempted.
- **Remediation status:** Open.

### SEC-03 — Tenant isolation has no database backstop for most of the schema
- **Severity:** MEDIUM
- **Category:** Authorization / multi-tenant isolation (defense in depth)
- **Component:** `postgres/migrations`, `src/lib/postgres-backend.ts`, direct `getPool()` queries
- **Description:** RLS is enabled only on a subset of tables, and policies exist only for five legacy
  `public` tables (`profiles`, `event_types`, `availability`, `contacts`, `bookings`). No migration
  contains `FORCE ROW LEVEL SECURITY`. The adapter switches to `authenticated` with
  `zenvio.user_id` set for those legacy tables, but most product features (support, inbox, documents,
  envelopes, marketplace, studio, growth, NFC, analytics, messaging) query with `getPool()` as the
  database owner and enforce ownership with explicit `WHERE user_id=$n` clauses.
- **Evidence:**
  ```
  $ grep -rn 'force row level' postgres/ supabase/   → NONE
  $ grep -rhoE 'create policy ... on (public|private)\.[a-z_]+' postgres/migrations | ...
        4 public.event_types, 2 public.profiles, 2 public.bookings, 1 contacts, 1 availability
  ```
  `src/lib/postgres-backend.ts` sets `set local role authenticated` and `zenvio.user_id`; e.g.
  `src/app/api/clients/route.ts` uses `getPool().query(... WHERE c.user_id=$1)`.
- **Reproduction:** requires database access to demonstrate a missing filter; none found in the routes
  reviewed.
- **Actual vs expected:** actual = application-enforced isolation for most tables; expected = RLS (or
  equivalent) as a second layer for tenant-scoped tables.
- **Impact:** any future missed `user_id` predicate, mass-assignment path or new query becomes a
  cross-tenant data breach instead of a denied query.
- **Recommended correction:** enable RLS with per-tenant policies on every tenant-scoped table and
  `FORCE ROW LEVEL SECURITY` where the app role is the owner, or route all tenant queries through a
  `SET LOCAL ROLE` connection with policies. Add a CI check that fails when a tenant table has RLS
  disabled.
- **Likelihood:** latent. **Impact:** high if triggered.
- **Verification:** Confirmed by migration and query inspection; no concrete bypass found.
- **Remediation status:** Open (architectural).

### SEC-04 — Production console CSP still allows inline script
- **Severity:** LOW
- **Category:** Browser security / XSS mitigation
- **Component:** `/app`, `/admin` responses
- **Description:** The deployed policy uses `script-src 'self' 'unsafe-inline'` and does not include
  `object-src 'none'`. HEAD's nonce policy is not live (see SEC-01). No user-controlled HTML sink was
  found that would turn this into an exploit.
- **Evidence:** live header, reproduced in SEC-01; `dangerouslySetInnerHTML` is used only for
  server-generated QR SVG (`qrcode`) and the constant theme boot script
  (`src/components/theme-boot.tsx`, `src/app/page.tsx`).
- **Impact:** If an HTML injection were ever introduced, inline script execution would not be blocked.
- **Recommended correction:** deploy HEAD; keep `style-src 'unsafe-inline'` under review; add a
  regression check that authenticated routes carry a nonce and no `unsafe-inline` in `script-src`.
- **Verification:** Confirmed live. **Remediation status:** Mitigated in code, not deployed.

### SEC-05 — `/api/health` discloses version and account configuration
- **Severity:** LOW
- **Category:** Information disclosure
- **Component:** `/api/health`
- **Description:** Production returns the application version and whether accounts are configured.
  HEAD has already minimized this to liveness only, but the change is not deployed.
- **Evidence:** live body in SEC-01; HEAD route source.
- **Impact:** Minor reconnaissance aid (version fingerprinting, confirms live account backend).
- **Recommended correction:** deploy HEAD; keep detailed readiness behind `adminSession("health")`.
- **Verification:** Confirmed live. **Remediation status:** Mitigated in code, not deployed.

### SEC-06 — Email verification is conditional on runtime mail configuration
- **Severity:** LOW
- **Category:** Authentication / account integrity
- **Component:** `src/lib/auth.ts`
- **Description:** `requireEmailVerification: mailConfigured()` means that when `RESEND_API_KEY` or
  `AUTH_EMAIL_FROM` is absent, unverified email/password accounts can sign in. The production mail
  state cannot be read without credentials.
- **Evidence:** `src/lib/auth.ts` (`mailConfigured = Boolean(RESEND_API_KEY && AUTH_EMAIL_FROM)`).
- **Impact:** Unverified addresses can hold workspaces and receive booking notifications; address
  ownership is not proven.
- **Recommended correction:** decide explicitly whether verification is mandatory in production and
  make the gate a deployment invariant rather than a side effect of mail configuration.
- **Verification:** Confirmed by code; production configuration **Not tested**.
- **Remediation status:** Open (product decision).

### SEC-07 — CAPTCHA is disabled in production; booking/support abuse relies on rate limits only
- **Severity:** LOW
- **Category:** Abuse prevention
- **Component:** `/api/book`, `/api/support/visitor`, `/api/early-access`
- **Description:** `/api/config` returns `"captchaSiteKey":""`, so Turnstile is off. Protection is
  per-IP/email rate limiting (`10/hour`, `40/day` bookings; `5/hour`, `20/day` visitor chats).
- **Evidence:** live `/api/config`; `src/lib/booking-protection.ts` (`captchaKeys()` returns null
  without both keys).
- **Impact:** Distributed or rotating-IP spam is bounded but not challenged; booking and support inbox
  pollution remains possible.
- **Recommended correction:** configure Turnstile keys if abuse is observed; keep the current limits.
- **Verification:** Confirmed live + code. **Remediation status:** Open (configuration).

### SEC-08 — Per-IP auth ceiling can cause collateral 429s behind shared NAT
- **Severity:** LOW
- **Category:** Availability / authentication
- **Component:** `src/lib/auth-rate-limit.ts`
- **Description:** The source ceiling is 30 attempts/minute per IP across all addresses. An attacker
  (or a busy office/NAT) can exhaust it and temporarily block legitimate sign-ins from the same IP.
  The email+IP pair limit correctly prevents victim-specific lockout.
- **Evidence:** `PAIR_LIMIT = 10`, `SOURCE_LIMIT = 30`, keys are SHA-256 hashes.
- **Impact:** Short-lived denial of sign-in for co-located users; no account lockout.
- **Recommended correction:** raise/scope the source ceiling by ASN or route, or return `Retry-After`.
- **Verification:** Confirmed by code; not load-tested. **Remediation status:** Open.

### SEC-09 — Large exports lack per-account rate limits
- **Severity:** LOW
- **Category:** Resource exhaustion
- **Component:** `/api/clients?export=csv`, `/api/admin/activity?export`, financial CSV
- **Description:** These endpoints can serialize up to 50,000 contact rows or 5,000 audit rows per call.
  No `allowRequest`/`allowAuthAttempt` guard is applied (31 of 163 routes use a limiter).
- **Evidence:** `src/app/api/clients/route.ts` (`LIMIT 50000`), `src/app/api/admin/activity/route.ts`
  (`LIMIT 5000`), `grep -rl 'allowRequest|allowAuthAttempt' src/app/api | wc -l → 31`.
- **Impact:** A compromised or malicious authenticated account can add memory/DB load; not a
  cross-tenant issue.
- **Recommended correction:** per-user limits on export routes and/or streaming with smaller batches.
- **Verification:** Confirmed by code. **Remediation status:** Open.

### SEC-10 — Some browser-hardening headers are absent
- **Severity:** LOW
- **Category:** Browser security
- **Component:** Global response headers
- **Description:** HSTS is `max-age=63072000` without `includeSubDomains`/`preload`; there is no
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, and
  `/.well-known/security.txt` returns 404. Existing controls are otherwise solid
  (`X-Frame-Options: DENY`, `frame-ancestors 'none'`, nosniff, Referrer-Policy, Permissions-Policy).
- **Evidence:** live header dump; `/.well-known/security.txt` → 404.
- **Impact:** Reduced isolation against cross-origin window attacks and no vulnerability-disclosure
  contact; low practical risk for this app.
- **Recommended correction:** add the headers after checking third-party flows (Stripe/Google), and
  publish `security.txt`.
- **Verification:** Confirmed live. **Remediation status:** Open.

### SEC-11 — Inline styles are allowed by CSP on every surface
- **Severity:** INFORMATIONAL
- **Category:** Browser security
- **Description:** `style-src 'self' 'unsafe-inline'` is required by the current styling approach;
  `script-src 'unsafe-inline'` remains on prerendered public pages because their flight payload is
  inlined at build time. This is a documented architectural trade-off, not a finding of exploitability.
- **Evidence:** `src/lib/csp.ts` comments and `publicCsp()`.
- **Recommended correction:** none required for launch; revisit if a nonce-compatible public rendering
  strategy is adopted.

### SEC-12 — Session cookie attributes are defaults, not explicitly pinned
- **Severity:** INFORMATIONAL (verification gap)
- **Category:** Session management
- **Description:** No explicit cookie configuration exists in `src/lib/auth.ts`; Better Auth defaults
  are relied upon. The visitor cookie is explicitly `HttpOnly; SameSite=Lax; Secure` on HTTPS and
  `Path=/api/support` (`src/lib/support-visitor.ts`). Session cookie flags could not be observed
  without an account.
- **Recommended correction:** pin `httpOnly`, `secure`, `sameSite` and cookie name explicitly so a
  dependency default change cannot weaken them; add a test.
- **Verification:** Not tested live (no account).

### SEC-13 — Public support endpoint reveals staff presence
- **Severity:** INFORMATIONAL
- **Category:** Information disclosure
- **Description:** `GET /api/support/visitor` returns `{ticket:null, online:false}` to anyone,
  exposing whether a support agent is currently available.
- **Evidence:** live probe; `src/lib/support-visitor.ts` (`online: await supportOnline()`).
- **Impact:** Negligible; arguably intended product behavior.

### SEC-14 — Legacy/dead surfaces increase review and attack surface
- **Severity:** INFORMATIONAL
- **Category:** Attack surface / hygiene
- **Description:** `/api/catalog` exists in HEAD but returns 404 in production (or vice versa depending
  on deploy); `supabase/` retains legacy SQL; `.audit-main/` is a 19 MB detached worktree with a full
  duplicate of the source; `public/` holds 211 files (4.8 MB). No credentials or `.env` files are
  tracked (only `.env.example`), and a secret-pattern scan found only documentation/test fixtures.
- **Evidence:** `ls -a`, `git log -- '.env*'` shows only `.env.example`, secret-pattern grep hits are
  confined to `.audit-main` and tests.
- **Recommended correction:** remove dead routes/files and the detached worktree; keep one source tree.

### SEC-15 — No step-up authentication and partial audit coverage for destructive admin actions
- **Severity:** INFORMATIONAL
- **Category:** Administrative security / logging
- **Description:** Sensitive admin operations are permission-gated and several write to
  `private.operation_log` / `private.admin_audit_log` (users, entitlements, support, billing). There is
  no re-authentication before credential rotation, account deletion or refunds, and audit coverage is
  not uniform across every admin mutation.
- **Recommended correction:** require recent re-auth for destructive/credential actions and assert an
  audit row for each such handler in tests.
- **Verification:** Partial code review; not exhaustively enumerated.

### SEC-16 — Positive controls verified during this audit
- **Severity:** INFORMATIONAL (control assurance)
- **Description:**
  - `body()` enforces `application/json`, a 16 KiB cap, non-array objects and JSON parsing.
  - `readUpload()` caps bytes without trusting `Content-Length`; `normalizeAttachment()` sniffs content,
    re-encodes images (strips metadata) and serves downloads with `attachment`, `nosniff` and a sandbox CSP.
  - Guest uploads are bound to a hashed browser key and claimed atomically; unclaimed files expire.
  - Stripe webhooks use `constructEvent`; Daily video uses an HMAC; GitHub Actions jobs use OIDC claim
    validation + RS256 verification with a 10-minute token lifetime.
  - Admin roles and staff permissions are resolved from the database on every request, so revocation is
    immediate; 18 admin routes are master-admin-only by design (no permission argument).
  - All 17 mutating routes that do not call `sameOrigin` directly are either signature-verified webhooks
    or delegates whose library performs the same-origin check (`support*`, `support-ops`).
  - Owner bootstrap requires a ≥32-byte token compared with `timingSafeEqual`, is advisory-locked and
    single-use; the reserved address cannot self-register.
  - Integration secrets are AES-256-GCM encrypted with a server key; GET endpoints expose only
    configured booleans.
  - `dangerouslySetInnerHTML` appears only for server-generated QR SVG and a constant theme script.

## 4. Authentication review detail

| Control | State | Evidence |
|---|---|---|
| Password minimum | 12 chars (`1` on sign-in only, to avoid locking legacy users) | `src/lib/auth.ts`, `src/app/api/auth/route.ts` |
| Session lifetime | 30 days, refresh at most daily, cookie cache off | `src/lib/auth.ts` |
| Password reset | Token flow; revokes sessions; generic response | `src/lib/auth.ts`, `/api/auth` action `recover` |
| Email verification | On signup when mail configured; auto-sign-in off | `src/lib/auth.ts` |
| Enumeration | Sign-in errors normalized to "Email or password is incorrect"; recovery always generic | `src/app/api/auth/route.ts` |
| Brute force | Better Auth DB limiter 20/min + custom 10/min pair + 30/min IP | `src/lib/auth.ts`, `src/lib/auth-rate-limit.ts` |
| Account deactivation | Blocks session creation and every `session()` call | `src/lib/auth.ts`, `src/lib/server.ts` |
| Logout | `auth.api.signOut`; cookies forwarded from Better Auth | `/api/auth` |
| MFA | **Absent** | grep |
| OAuth | Google/Microsoft used for calendars, not user login | `src/lib/google-calendar.ts` |

Not tested: password-reset token replay, session fixation/rotation, cookie flags, concurrent session
revocation, and MFA bypass (no MFA). These require an isolated account environment.

## 5. Authorization review detail

- `session()` verifies the Better Auth session server-side and rejects deactivated accounts on every
  call; there is no client-side-only protection on API routes.
- `adminSession()` resolves `current_platform_role` / `current_staff_access` from Postgres per request;
  the master admin is the only role that passes with no permission argument. Staff permissions are
  validated with `isStaffPermission` before storage and on read.
- Team workspace permissions (`members`, `pages`, `appointments`, `settings`, `schedule`) are resolved
  from the team role and enforced in team routes; ownership cannot be delegated to non-owners.
- Support tooling adds a second capability layer (`inbox`, `reply`, `notes`, `attachments`, `assign`,
  `merge`, `escalate`, `analytics`, `sla_manage`, `agent_manage`, `customer_contact`,
  `customer_account`, `subscription_view`, `billing_view`). Contact fields and visitor token secrets
  are stripped when the capability is absent.
- Authorized cross-tenant access exists by design for master admin and support staff; it is not an IDOR.
  All such reads are audited or capability-gated.

## 6. Secrets and environment

- No `.env` file is tracked; history contains only `.env.example`.
- A scan for Stripe/Resend/AWS/GitHub/private-key patterns found no live credentials in the current tree;
  hits were documentation strings and test fixtures (including inside `.audit-main`).
- `process.env` usage is server-side except for `NEXT_PUBLIC_APP_URL`; no provider secret is referenced
  from a client component (verified by searching for `process.env` in `src/components` and
  `NEXT_PUBLIC_*` names).
- Encrypted provider credentials live in `private.integration_secrets`; environment variables are a
  fallback. Losing `INTEGRATION_ENCRYPTION_KEY` makes them unreadable, as documented.

## 7. Logging and error handling

- `failure()` returns uniform messages and logs only the error name; no token, email or SQL is logged.
- `console.log` is absent from `src`; `console.error` calls are limited to failure names/operation names.
- Sensitive actions write to `private.operation_log` or `private.admin_audit_log` (support actions,
  balance adjustments, entitlements, user deactivation, staff management, owner bootstrap, pricing).
  Coverage is not uniform and is listed as SEC-15.
- Support notifications deliberately exclude message bodies and only link back into Zenvio.

## 8. What remains unverified

1. Live RLS behavior and actual grants in production (`rolbypassrls`, table ownership).
2. Cross-tenant access with two real accounts/businesses (UI, direct URL, API, exports, search).
3. Session cookie flags, fixation/rotation and revocation timing.
4. Password-reset token replay and verification-token misuse.
5. Email/SMS/payment provider behavior in production.
6. CAPTCHA and Turnstile verification with real keys.
7. Rate-limit behavior under load.
8. Admin audit completeness across all mutation handlers.
9. Whether production is running the audited commit (evidence says no).
10. Actual penetration testing (not performed; see `ZENVIO_PENETRATION_TEST_REPORT.md`).

## 9. Recommended order of remediation

1. Deploy the audited commit and prove parity (SEC-01, SEC-04, SEC-05).
2. Add MFA for master admin (SEC-02).
3. Put RLS/tenant policies or a role-isolated data layer behind all tenant tables (SEC-03).
4. Decide and enforce email-verification policy (SEC-06).
5. Add export rate limits, cookie pinning and header/security.txt hardening (SEC-09, SEC-10, SEC-12).
6. Remove dead surfaces and the duplicate worktree (SEC-14).

## 10. Verdict for this domain

**No Critical or High exploitable vulnerability confirmed.** The application is not cleared for
unrestricted production until the deployed build matches the audited code and the tenant-isolation
backstop is addressed. Domain verdict: **CONDITIONAL** — see the final release readiness report.
