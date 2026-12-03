# Zenvio 2.0 — Full Security Audit

**Date:** 3 December 2026
**Scope:** 163 API route handlers, 109 migrations (214 tables), auth/session/admin libraries, all provider webhooks, public forms, uploads, secrets, headers, client bundle, CI.
**Code audited:** workspace `freebuff/7b634b9f79b7a73c242fdc3a` (local HEAD `9f5938a`).
**Production probed (read-only):** https://gozenvio.com, deployment `3cdcf8c`.
**Method:** full code review of every route and data-access path, scripted SQL/tenant-predicate scan, migration RLS/grant analysis, dependency audit, and non-destructive live probes (no accounts created, no writes, no emails sent).

---

## Verdict

**No Critical or High-severity vulnerability was found.** The platform is materially above typical
security baseline for an app of this size: every mutating endpoint authenticates, every tenant
resource is scoped in the same SQL statement, every webhook verifies a signature before writing,
all secrets are encrypted at rest and none reach the browser, and SQL is fully parameterized.

This audit **cannot certify "fully secure"** in the absolute sense, and no audit can. It can certify:

| Area | Verdict |
|---|---|
| Authentication & session handling | **PASS** (with one session-cookie check that needs a real login) |
| Authorization / tenant isolation (163 routes) | **PASS** — no IDOR, privilege escalation or mass-assignment found |
| Payment & webhook integrity | **PASS** — server-side prices, signed + idempotent webhooks, ownership checks |
| Injection (SQL/command/template) | **PASS** — parameterized queries; allow-listed identifiers only |
| Secrets & client exposure | **PASS** — AES-256-GCM vault, hashed bearer tokens, no `NEXT_PUBLIC_` secret, `.env` untracked |
| Uploads & file serving | **PASS** — content sniffing, re-encode, size caps, forced download, sandbox CSP |
| Rate limiting & abuse controls | **PASS with gaps** — CAPTCHA unconfigured in production; per-IP limits only |
| Browser hardening (CSP/headers) | **PASS on authenticated consoles** — nonce CSP on `/app` and `/admin`; prerendered marketing pages keep a stable inline-allow policy; HSTS lacks `includeSubDomains` |
| Database defence-in-depth | **CONDITIONAL** — RLS is not `FORCE`d and runtime uses the table-owner role |
| Dependency posture | **PASS after this pass** — 2 moderate advisories patched; 1 low transitive remains |

Residual risk is **hardening and blast-radius**, not a known exploitable hole.

---

## Fixed in this pass (verified)

| # | Change | Why | Verification |
|---|---|---|---|
| F1 | `next` 15.5.28 → **15.5.29** | Three moderate Next advisories (Edge cookie duplication, SVG optimizer bypass, response injection). None reachable today (nodejs middleware, no `next/image`, no pass-through `Response`), but all fixed in a patch. | `npm audit` no longer reports `next` |
| F2 | `better-auth` 1.7.13 → **1.7.16** | Two moderate account-takeover advisories fixed in 1.7.16 (unverified OAuth email linking; stale email-change link). Neither flow is exposed today (GET-only catch-all, password auth only), but the exposure would return silently with any future OAuth/change-email work. | `npm audit` clean for `better-auth`; auth tests pass |
| F3 | `src/lib/booking-protection.ts` — `clientIp()` now prefers the edge-owned `x-vercel-forwarded-for` header | Rate-limit keys were derived from client-controllable `x-forwarded-for` first. A spoofed leading value could rotate the bucket and bypass booking/upload/CAPTCHA limits. | `tests/booking-protection.test.mjs` passes unchanged |
| F4 | `src/app/api/health/route.ts` — returns `{status:"ok"}` only | Unauthenticated endpoint disclosed stack version and whether accounts/DB were configured. | Typecheck + build; no test referenced the removed fields |

### P1 hardening (implemented in the same change set)

| # | Change | Why | Verification |
|---|---|---|---|
| F5 | Nonce CSP for `/app` and `/admin` (`src/lib/csp.ts`, `src/middleware.ts`, `next.config.ts`) | Removes `script-src 'unsafe-inline'` from the consoles that hold customer data. Next stamps its scripts with a per-request nonce; the one custom inline script (theme boot) is allowed by its exact SHA-256 hash. Prerendered marketing pages keep the inline-allow policy because their flight payload is inlined at build time and no nonce can exist there. | `tests/security-hardening.test.mjs`; live production-server HTML: header nonce present and matched the `<script nonce=…>` attribute, theme hash matched the inline script, `unsafe-inline` absent from `script-src`, `object-src 'none'` present |
| F6 | Support capability defaults reduced to `inbox, reply` (`src/lib/support-options.ts`) | A new support employee can answer conversations but no longer sees customer contact, account history or subscription data until an administrator grants those capabilities. | `tests/security-hardening.test.mjs` asserts the exact default set |
| F7 | Auth throttle keyed by email **and** client IP, with a per-source ceiling (`src/lib/auth-rate-limit.ts` plus the three call sites) | One caller can no longer exhaust a victim's email budget and deny sign-in; a single host still cannot enumerate addresses across many emails (30/minute per source, 10/minute per email+IP). Keys remain SHA-256 hashes. | `tests/security-hardening.test.mjs` covers the pair limit, the source ceiling and hashed keys; early-access route test updated for the new IP argument |

Checks run after the changes, with exit codes:

```
npm audit --omit=dev --audit-level=moderate   → exit 0 (1 low, transitive node-forge)
npm test                                      → exit 0 (650 tests, 650 pass, 0 fail)
npm run typecheck                             → exit 0
npm run build                                 → exit 0 (Next production build)
```

`npm audit` now reports only **1 low**: `node-forge@1.4.3` via `passkit-generator` (RSA
multi-prime parsing). Zenvio signs its own Wallet passes with its own key; no attacker-supplied
key material reaches it. Upgrade when `passkit-generator` pulls `node-forge >= 1.4.4`.

> These changes are committed and pushed on the chat branch. Production still runs `3cdcf8c`;
> they require a normal review and deploy (deploy was out of scope).

---

## Findings

Severity reflects exploitability **in the current tree**, not theoretical impact alone.

> **Status:** M1, M3 and L1 are fixed in this pass (F5–F7). Their entries below describe the
> pre-fix state and remain as the record of what was found. M2, M4 and the Low/Info items are open.

### Medium

**M1 — Support capability defaults fail open** *(fixed — F6)* (`src/lib/support-options.ts:128-138`, `src/lib/support-ops.ts:26`)
An employee granted the `support` staff permission but with **no `private.support_agents` row** gets
`defaultSupportCapabilities` automatically: `inbox, reply, assign, notes, attachments,
customer_contact, customer_account, subscription_view`. That silently grants customer name/email,
account history and subscription visibility to someone the admin never configured.
*Fix:* default to `["inbox","reply"]` and require `customer_contact`, `customer_account` and
`subscription_view` to be granted explicitly. Provision a `support_agents` row on first login.

**M2 — RLS is defence-in-depth only; runtime role owns the schema** (`postgres/migrations/001_postgres.sql:8,84-101`, `src/lib/postgres-backend.ts:145-158`)
RLS is enabled on 69 of 214 tables (all tenant tables in `public`), but **0 tables use
`FORCE ROW LEVEL SECURITY`** and the app connects as the table owner. Policies apply only because
`postgresBackend()` executes `set local role authenticated`. Every other query (≈90% of the data
access, including all 145 `private.*` tables) relies solely on hand-written `user_id = $n`
predicates. Those predicates are present everywhere today — no bypass was found — but there is no
second layer to fail closed, and the `private` schema is protected only by `REVOKE ALL`.
*Fix:* split migrator/runtime roles (`NOBYPASSRLS`, explicit grants), add `FORCE ROW LEVEL SECURITY`
to `public` tenant tables, and add a CI assertion that every new table has `ENABLE` + `FORCE` RLS
and a policy.

**M3 — CSP allows inline script** *(fixed for `/app` and `/admin` — F5)* (`next.config.ts:28-33`)
`script-src 'self' 'unsafe-inline'` with no nonce. No exploitable sink exists today (all five
`dangerouslySetInnerHTML` uses are static or server-generated QR SVG), but CSP provides no script
mitigation if any future sink reflects guest names, notes or document titles.
*Fix:* per-request nonce via middleware plus `nonce` on Next scripts; then remove
`'unsafe-inline'`. Keep `style-src` inline until styles are externalized.

**M4 — CAPTCHA is not configured in production** (`/api/config` → `captchaSiteKey:""`)
`booking-protection.ts` treats missing Turnstile keys as "no CAPTCHA", so public bookings, service
requests, support, uploads, growth checkout and gift-card redemption rely only on per-IP DB
counters. Scripted spam from rotating IPs is possible; no email-bomb path was found (delivery is
deduped per email).
*Fix:* set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` in the integration vault before any
marketing spend. The code enforces CAPTCHA as soon as they exist.

### Low

**L1 — Email-only auth throttle enables a 1-minute login lockout** *(fixed — F7)* (`src/lib/auth-rate-limit.ts:5-9`)
The key is `sha256(action + ":" + email)` with a limit of 10/minute. An attacker can keep any
victim's email at `429` by sending 10 failed sign-ins per minute (they cannot guess the password,
but they can deny login). The same pattern is used for `early-access-email`.
*Fix:* key on `email + client IP`, keep a separate per-IP ceiling, and count failures rather than
attempts. Do not let an unauthenticated party consume a victim's budget alone.

**L2 — Admin SQL scope aliases staff to `master_admin`** (`postgres/migrations/039_staff_access.sql:22-37`, `src/app/api/admin/route.ts:10-40`)
Inside a scoped call, any staff member whose `permissions` contains `zenvio.admin_scope` is treated
as `master_admin` by SQL, and every `admin_*` RPC checks only that string. Contained today: the
route maps each view to one matching RPC and is the only caller that sets a scope. A future route
reusing one scope for several RPCs becomes a cross-tenant leak.
*Fix:* pass the required area into each RPC and compare it inside the function, or give staff a
distinct role instead of aliasing to master admin. Give `view=insights` its own permission.

**L3 — Two signing audit reads are not self-scoped** (`src/app/api/documents/route.ts:36`, `src/app/api/envelopes/route.ts:76`)
`signing_activity` is read by `document_id` and `signature_events` by `envelope_id`, without
`user_id`. Safe because the parent row was just fetched with `AND user_id=$2` and 404s otherwise.
Fragile if the parent check is ever reordered.
*Fix:* add an `EXISTS (... AND user_id=$2)` predicate to both statements.

**L4 — Address update relies on a prior ownership check** (`src/app/api/clients/route.ts:174,214`)
`UPDATE private.addresses ... WHERE id=$1` has no `workspace_id`; the `contact_id` was verified
owned two statements earlier. A future contact-sharing feature would turn this into a cross-workspace
overwrite. *Fix:* carry `AND workspace_id=$3` through the lookup and the update.

**L5 — Calendar feed tokens are stored in plaintext** (`src/app/api/calendars/feed/route.ts:31-35`)
`private.calendar_feeds.token` is a UUIDv4 used directly as the bearer credential and compared in
SQL. 122 bits is unguessable, but every other bearer token in the app is stored as a SHA-256 hash.
*Fix:* store `sha256(token)` and look up the hash; rotate existing feeds.

**L6 — Gelato webhook secret travels in the query string** (`/api/marketplace/gelato/webhook?token=…`)
Verification is correct (SHA-256 of a 32-byte token, constant-time), but query strings land in access
logs and error reporting. *Fix:* accept `x-zenvio-webhook-token` as the primary channel, keep the
query form temporarily, and rotate the token if logs are shared.

**L7 — Auth `baseURL` silently falls back to `http://localhost:3000`** (`src/lib/auth.ts:19-24`)
If both `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` are missing in a deployment, cookies lose
`Secure`, reset links point at localhost, and origin checks use the wrong origin. Production is
correctly configured today. *Fix:* fail closed in production and set
`advanced.useSecureCookies: true` explicitly.

**L8 — Push notification click URL is not same-origin-restricted** (`public/sw.js` `notificationclick`)
A notification payload can navigate to an arbitrary URL. Payloads require a VAPID-signed push, so
this is a compromised-server/insider scenario. *Fix:* resolve the target against `self.location.origin`
and reject external/non-`/` paths.

**L9 — Soft 404s on public booking/profile pages** (`/book/<unknown>`, `/p/<unknown>`)
Both return HTTP 200 with a generic, `noindex` body. No enumeration oracle was found (bodies are
identical and the API returns 404), but it hurts crawler/monitoring semantics. *Fix:* `notFound()`
in the page when the slug lookup fails.

### Info

- `/app` returns a 200 shell to anonymous visitors before the client redirect. No data is embedded
  (every data API returns 401), but a server-side redirect would make the gate assertable.
- `admin/operations` returns Node version, environment and migration timeline to staff holding only
  one of six permissions; gate `healthDetails` behind `health`.
- `sameOrigin()` compares against the Host-derived origin. Vercel rejects forged Hosts (verified
  404), and cookies are host-scoped, so this is not exploitable; pinning configured origins is safer
  behind another proxy.
- HSTS is `max-age=63072000` without `includeSubDomains`/`preload`; no COOP/CORP. Add at the edge
  only once every subdomain is HTTPS-only.
- CI runs `npm audit --audit-level=high`, so moderate regressions pass. Lower to `moderate`, or add
  a weekly audit job.
- `INTEGRATION_ENCRYPTION_KEY` has no key-id/rotation path, and GCM ciphertext is not bound to its
  secret name (no AAD). Post-compromise hardening only.
- CI actions use floating `@v4` tags in the PR workflow; pin to commit SHAs.

---

## Controls verified as correct

**Authentication.** Email/password only, 12–128 characters, verification configurable, reset
revokes sessions, deactivated accounts are rejected on session read *and* session creation. The
Better Auth catch-all (`/api/auth/[...all]`) exports **GET only** and allow-lists `ok`,
`verify-email`, `reset-password/*`; direct `POST /api/auth/sign-up/email` and
`/api/auth/sign-in/email` return **405 in production** (verified live). The signup gate and
`MASTER_ADMIN_EMAIL` reservation therefore cannot be bypassed through the raw handler — the usual
Better Auth hole is closed.

**Authorization and tenant isolation (163 routes).** Identity is always a session user id, an admin
permission resolved from the DB on every request, a hashed bearer token, a verified webhook
signature, or pinned GitHub OIDC. Every resource lookup carries `user_id`/`owner_id`/
`organization_id`/`contact_id` in the same statement, or performs an ownership check immediately
before it. Spot-verified in depth: portal links (host **and** client), inbox attachments
(`accessibleThread`), support attachments (capability gate, internal notes excluded), signing
envelopes (turn + content hash), R2 files (`id AND user_id`), teams (role + `assertMemberControl`),
admin users/team (master-admin-only mutations, self/owner protections), assistant actions
(single-use approval, execution re-scoped to the owner). No request field reaches a column name or
an unvalidated table.

**Money.** Checkout builds line items from server-side Stripe price IDs after
`verifyChangePrices`; v4 changes require a signed quote that is recomputed against the same
proration date; growth checkout resolves price and coupon server-side under an advisory lock;
add-on prices come from the DB row, never the request. Webhooks validate signature, livemode/
account, amount and ownership before settling.

**Webhooks.** Stripe `constructEvent` (300 s tolerance) for billing, marketplace, growth, Connect
and sandbox; Svix HMAC + 5 min skew (Resend); HMAC-SHA1 canonical URL (Twilio); Ed25519 + 5 min
(Telnyx); HMAC-SHA256 + 15 min (Daily); hashed constant-time token (Gelato). Missing secret =
503, never "accept unsigned". All are idempotent (event tables, advisory locks, payload-hash
comparison). Live probe: all nine reject unsigned requests (400/401/503).

**Injection.** Every request value is a bind parameter. Dynamic SQL is limited to server-built
allow-lists (`postgresBackend` validates table, columns and `eq.` filters; `studio/service.ts` uses
a fixed ownership fragment; admin search columns come from `%w` maps). All `SECURITY DEFINER`
functions in 109 migrations set `search_path=''` (0 exceptions). No `using (true)` policies, no
`TO anon` policies, no `DISABLE ROW LEVEL SECURITY`.

**Secrets.** `.env` untracked (only `.env.example`, names/comments). No `NEXT_PUBLIC_` secret (only
`NEXT_PUBLIC_APP_URL`). AES-256-GCM with random IV + auth tag; admin surfaces return
`{key,label,configured,updatedAt}` only. Portal, signing, invite, gift-card and class tokens are
stored hashed. No token/secret logging. R2 keys validated against `owners/<uuid>/<uuid>` and signed
URLs capped at 60 s.

**Uploads.** Streamed size caps (Content-Length not trusted), content sniffing, re-encode (strips
EXIF), PDF stored as attachment, SVG sanitized before rasterization, downloads sent with
`Content-Disposition: attachment` and `CSP: default-src 'none'; sandbox`.

**Transport/browser.** HSTS, CSP, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy,
Permissions-Policy, no `X-Powered-By`, no CORS headers (hostile `Origin` gets no ACAO), TRACE 405,
`.env`/`.git`/`package.json` not served, forged Host rejected 404. Service worker caches only
`/_next/static/*` and `/brand/*` — never pages, APIs or documents. Mutating browser routes enforce
same-origin (the two without a local guard enforce it inside their library). Session cookies are
`HttpOnly; SameSite=Lax; Secure` by Better Auth default (see limitation).

**Jobs.** `/api/jobs` and the calendar retry accept either a SHA-256 compare of `CRON_SECRET` or a
GitHub OIDC token pinned to repository id, owner id, `refs/heads/main`, exact workflow ref,
`github-hosted` runner, 10-minute lifetime and the expected audience.

---

## Remediation plan

**P0 — before accepting payments / promoting the launch**
1. Set `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` (M4). Code already enforces it.
2. Deploy the four fixes in this pass (F1–F4); re-run the live header/probe set afterwards.
3. Confirm the Stripe billing webhook subscribes to `checkout.session.expired`,
   `checkout.session.async_payment_failed` and `charge.failed` (carried from the launch audit —
   endpoint `we_1Ua4tqQMz0wiUqo0tvGA5VqC` was missing them).

**P1 — first hardening sprint**
4. Split DB roles and add `FORCE ROW LEVEL SECURITY` + CI table assertion (M2).
5. ~~Nonce-based CSP and remove `script-src 'unsafe-inline'` (M3).~~ **Implemented** for the authenticated consoles (F5).
6. ~~Change support capability defaults to least privilege (M1).~~ **Implemented** (F6).
7. ~~Re-key the auth throttle by email **and** IP, counting failures (L1).~~ **Implemented** (F7).
8. Pin admin RPC scopes inside SQL (L2).

**P2 — backlog**
9. Self-scope the two signing audit reads (L3) and the address update (L4).
10. Hash calendar-feed tokens (L5); move the Gelato token to a header (L6).
11. Fail closed on missing `BETTER_AUTH_URL` in production and set `useSecureCookies` (L7).
12. Restrict service-worker navigation to same origin (L8); return real 404s (L9).
13. Add COOP/CORP, HSTS `includeSubDomains`/`preload`, gate admin `healthDetails`, pin CI actions,
    lower the audit gate to `moderate`.

---

## What could not be verified

- **Live database behaviour.** No `DATABASE_URL` was available. RLS enforcement, the runtime role's
  `rolbypassrls`/ownership, applied-migration state, PITR and backup restore are reasoned from the
  migrations and adapter code, not executed. Highest-value confirmation: a two-account test that
  `SET ROLE authenticated` returns zero rows for the other tenant, plus `SELECT rolbypassrls,
  rolsuper FROM pg_roles WHERE rolname = current_user`.
- **Authenticated journey.** No account or inbox was created (would have produced production
  customer data without authorization). Session-cookie attributes, admin UI behaviour, password
  reset delivery, MFA/step-up and cross-tenant UI states were not exercised live.
- **Email and provider dashboards.** Delivery, suppression and webhook endpoint configuration in
  Stripe/Resend/Twilio/Telnyx/Daily/Gelato were not inspected; only the receiving code is covered.
- **Load/DoS.** Rate limits were read from code, not exhausted, to avoid abusing production and
  third-party quotas. No volumetric or slowloris testing.
- **Deployment drift.** Production runs `3cdcf8c`; the workspace is ahead (e.g. `/api/catalog` is
  404 live but exists in code). Live results describe the deployed commit, code results describe
  the workspace. Re-run probes after the next deploy.
- **CSP in a real browser.** The nonce, script attribute and theme-script hash were verified against
  locally rendered production HTML, but no browser session was run to confirm zero CSP violations
  or that every interaction on the consoles still hydrates. Do one signed-in pass after deploy.

---

## Evidence index

- Track reports: `docs/security/{authz,database,surface,deps}.md`. Raw probe output is
  local-only under the git-ignored `artifacts/security/probes/`.
- Key reviewed files: `src/lib/{auth,server,admin,postgres-backend,booking-protection,uploads,portal,support,support-options,studio/assets,launch/r2,launch/daily-usage,job-authorization}.ts`,
  `src/app/api/auth/[...all]/route.ts`, `src/app/api/auth/route.ts`, `next.config.ts`,
  `src/middleware.ts`, `public/sw.js`, `postgres/migrations/{001,027,039,095}.sql`.
