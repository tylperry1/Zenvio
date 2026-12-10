# Zenvio 2.0 — Penetration Test Report (Limited Dynamic Assessment)

- **Date:** 2026-12-06
- **Target:** https://gozenvio.com
- **Authorization:** read-only audit only. No intrusive, destructive, high-volume or credentialed testing was authorized.
- **Important:** this is **not a full penetration test**. It is a controlled, anonymous, read-only
  assessment combined with static code review. No exploit was executed, no authentication was attempted,
  no payload was sent, and no customer data was accessed.

## 1. Scope actually exercised

| Activity | Performed | Requests |
|---|---|---|
| Anonymous GET of public routes, headers, redirects | Yes | ~30, 1 s apart |
| Anonymous GET of private APIs (expect 401) | Yes | 10 |
| OPTIONS/Allow probing | Yes | 3 |
| Unknown-slug handling (soft 404) | Yes | 3 |
| Static review of auth/authz/upload/webhook code | Yes | n/a |
| Authentication bypass attempts | **No** | — |
| Credential stuffing / password spraying | **No** | — |
| SQLi/XSS/SSRF/template payloads against production | **No** (prohibited) | — |
| IDOR with two real tenants | **No** (no accounts/DB) | — |
| File-upload abuse | **No** (no account) | — |
| Rate-limit/load testing | **No** | — |
| Webhook forgery against production | **No** (would be intrusive) | — |

## 2. Results

### 2.1 Unauthenticated access to private APIs

All sampled private endpoints returned `401` JSON with no data:

```
/api/bookings 401   /api/clients 401   /api/admin/users 401
/api/growth/balances 401   /api/messaging/consents 401
/api/workspace 401   /api/inbox 401   /api/usage 401
/api/admin/activity 401   /api/jobs 401
```

No authentication bypass was observed. Server-side enforcement is present in code (`session()` is
called in the route or its library).

### 2.2 Unauthenticated console shells

`/app` and `/admin` return **HTTP 200** with a loading/console shell and no customer data (checked for
email patterns and record markers). Page-level redirects exist in HEAD (`src/app/app/page.tsx`,
`src/app/admin/page.tsx`). This is Next.js streaming behavior, not an auth bypass. Recorded as a
routing/status defect (see the route audit), not a vulnerability.

### 2.3 Method surface

`OPTIONS` returned `204` with `Allow: GET, HEAD, OPTIONS` for `/api/health` and `/api/bookings`, and
`GET, HEAD, OPTIONS, POST` for `/api/clients`. No unexpected verbs were advertised.

### 2.4 Security headers (live)

```
content-security-policy: default-src 'self'; script-src 'self' 'unsafe-inline' ... (no nonce)
strict-transport-security: max-age=63072000
x-frame-options: DENY
x-content-type-options: nosniff
referrer-policy: strict-origin-when-cross-origin (public) / no-referrer (/app)
permissions-policy: camera=(), microphone=(), geolocation=()
frame-ancestors 'none'
```

No `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, and no `object-src 'none'` in the
deployed policy. Matches SEC-04/SEC-10 in the security audit. The deployed policy does **not** match
HEAD's nonce policy (SEC-01).

### 2.5 Input handling probes

- Unknown booking host → `404 {"error":"This booking page is unavailable."}`.
- Unknown class ID → `404 {"error":"Class not found."}`.
- Unknown marketplace product → `404 {"error":"The marketplace is currently unavailable."}`.
- Unknown review host → `200 {"summary":{"total":0},"reviews":[]}` (no enumeration).
- Unknown portal token page → `200` soft-404 UI; token API returns `404` (see route audit).

No stack traces, SQL text, environment values or internal paths were returned.

### 2.6 Information disclosure

- `/api/health` leaks `accounts:"configured"` and `version:"0.1.0"` in production (SEC-05).
- `/api/support/visitor` reveals `online:false` (SEC-13).
- `/api/config` exposes only public configuration (captcha site key, signup/waitlist flags, social links),
  which is expected.

### 2.7 Webhooks and job endpoints

`/api/jobs` returned `401` anonymously. Static review confirms:
- Stripe webhooks: `stripe.webhooks.constructEvent` with provider signature (billing, marketplace,
  growth, appointment payments, sandbox).
- Daily video: timestamp + HMAC (`dailyWebhookValid`).
- Google/Microsoft calendar callbacks: single-use state bound to the signed-in user.
- Scheduled jobs: `CRON_SECRET` timing-safe comparison or GitHub OIDC JWT with issuer/audience/
  repository/workflow/claim-window validation and RS256 verification.

No forgery test was run against production (would require sending crafted requests).

## 3. Tests that could not be performed

1. Authenticated IDOR / cross-tenant access (no two-account environment).
2. Privilege escalation between staff permissions and master admin (no accounts).
3. CSRF with a real browser session (no session).
4. Session fixation/rotation and cookie flag inspection (no account).
5. Upload polyglot/malware handling (no account; sharp re-encode is verified in code).
6. Rate-limit bypass and distributed abuse (no load testing).
7. Webhook replay/dedup under real signatures (no provider secrets).

## 4. Assessment

Within the narrow scope exercised, no exploitable vulnerability was found. The absence of a full
penetration test means the platform has **not** been proven resistant to authenticated attacks,
cross-tenant attacks, or chained exploits. That proof requires an isolated staging environment with two
tenants, test provider keys and explicit authorization.
