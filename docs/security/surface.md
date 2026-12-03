# Zenvio — Public attack surface & production probes (track S)

Date: 2026-12-03. Auditor: subagent track S (read-only).
Production probed: https://gozenvio.com (Vercel deployment `dpl_FWWZVLRR9M3yd1pEBSe8yAhw1dir`).
Code read: workspace branch `freebuff/7b634b9f79b7a73c242fdc3a` (workspace is ahead of the deployed commit; see Limitations).

Raw probe output: `artifacts/security/probes/` (`probe.sh`, `*.code`, `*.headers`, `*.body`).

## Verdict for this track

No remotely exploitable authentication bypass, signature bypass, SSRF, open redirect, CORS
wildcard, or cross-tenant data exposure was found on the public surface. The webhook and
public-form controls are implemented correctly. The gaps are hardening issues (CSP
`unsafe-inline`, CAPTCHA not configured, soft 404s, minor information disclosure) plus one
operational note (Gelato token in a URL query string).

## Probe results (live, 2026-12-03 ~11:58 UTC)

| Probe | Request | Status | Notes |
|---|---|---|---|
| Home | `GET /` | 200 | HSTS `max-age=63072000`, CSP, XFO DENY, nosniff, Referrer-Policy, Permissions-Policy present |
| App shell | `GET /app` | 200 | Anonymous gets client shell that redirects to sign-in; see S5 |
| Auth session | `GET /api/auth/get-session` | 404 | By design: catch-all only serves `ok`, `verify-email`, `reset-password/*` |
| Direct sign-in | `POST /api/auth/sign-in/email` | 405 | Route exports GET only — direct Better Auth endpoints are not exposed |
| Direct sign-up | `POST /api/auth/sign-up/email` | 405 | Signup gate cannot be bypassed via the raw handler (good) |
| Wrapped signup | `POST /api/auth {action:"sign-up"}` | 400 | Invalid email rejected before any account work |
| Config | `GET /api/config` | 200 | `signupOpen:true`, `waitlistEnabled:true`, **`captchaSiteKey:""`** |
| Health | `GET /api/health` | 200 | `{"status":"ok","accounts":"configured","version":"0.1.0"}` |
| Catalog | `GET /api/catalog` | 404 | Route is workspace-only, not in the deployed build (deployment drift) |
| Pricing | `GET /api/pricing` | 200 | Public pricing payload only |
| Private APIs (no session) | `GET /api/account`, `/api/documents`, `/api/workspace`, `/api/admin/users`, `/api/inbox`, `/api/billing`, `/api/files?id=…`, `/api/uploads?id=…` | 401 | Uniform 401 + `Cache-Control: no-store` |
| Public reviews | `GET /api/reviews/public?host=nonexistent` | 200 | Empty summary; no enumeration signal |
| Public profile | `GET /api/profile?host=nonexistent` | 404 | Correct error |
| Booking page | `GET /book/nonexistent-probe-xyz-123` | 200 | Soft 404, see S3 |
| Profile page | `GET /p/nonexistent-probe-xyz-123` | 200 | Soft 404, see S3 |
| CORS preflight | `OPTIONS /api/account` + `Origin: https://evil.example` | 204 | **No `Access-Control-Allow-Origin`** header returned; browser blocks cross-origin read |
| CORS preflight | `OPTIONS /api/auth/get-session` + evil Origin | 204 | Same, no ACAO |
| TRACE | `TRACE /` | 405 | Disabled |
| Stripe billing webhook | `POST` no signature | 400 | `Invalid signature.` |
| Stripe marketplace webhook | `POST` no signature | 400 | `Invalid signature.` |
| Stripe growth webhook | `POST` no signature | 400 | `Invalid webhook signature or payload.` |
| Stripe Connect webhook | `POST` no signature | 400 | `Invalid signature.` |
| Resend webhook | `POST` no Svix signature | 401 | `Invalid webhook signature.` |
| Twilio webhook | `POST` no signature | 401 | `Invalid webhook signature.` |
| Telnyx webhook | `POST` no signature | 401 | `Invalid webhook signature.` |
| Daily video webhook | `POST` no signature | 503 | Reports “not configured” before checking signature (fail closed) |
| Gelato webhook | `POST` no token | 401 | Empty body |
| Early access | `POST` invalid email | 400 | Validated before the waitlist write |
| Cancel | `POST` invalid token | 400 | Validated |
| Sign | `POST` invalid token | 400 | Validated |
| Env / git / package | `GET /.env`, `/.git/config`, `/package.json` | 404 | Not exposed |
| Host header spoof | `GET /` with `Host: evil.example` | 404 | Vercel rejects unknown host; origin checks cannot be satisfied with a forged Host |

## Findings

### S1 — CSP allows inline script execution (Low, hardening)
`next.config.ts` sets `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com`
(confirmed on the live `content-security-policy` header). Any HTML-injection bug would
therefore execute, because CSP provides almost no script mitigation. `style-src` also allows
`unsafe-inline`. No injection sink was found (the only `dangerouslySetInnerHTML` uses are a
static theme bootstrap and server-generated QR SVG), so this is defense-in-depth.
**Fix:** move to a nonce/hash-based CSP (Next middleware nonce, remove `unsafe-inline`), or at
minimum document the accepted risk and add `object-src 'none'; base-uri 'none'` hardening.

### S2 — CAPTCHA is not configured in production (Low, abuse)
`/api/config` returns `captchaSiteKey:""`, and `src/lib/booking-protection.ts` treats missing
Turnstile keys as “no CAPTCHA”. Public form endpoints therefore rely only on per-IP DB
counters: booking 10/h + 40/day, service requests same, visitor support 5/h + 20/day,
address lookups 60/min, gift-card redeem 10/h, marketplace guest order 60/h.
**Impact:** scripted spam of bookings, service requests and support queues from many IPs;
no email-bomb path was found (confirmation mail is deduped per email).
**Fix:** set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` in the integration vault before
marketing spend; the code already enforces CAPTCHA once present.

### S3 — Soft 404 on public booking/profile pages (Low)
`/book/<unknown>` and `/p/<unknown>` return HTTP 200 and a generic page, not 404/410.
Both are `noindex` (`X-Robots-Tag`) and the API (`/api/profile`) correctly returns 404, and
the page body is identical for existing vs non-existing slugs (no enumeration oracle found).
**Impact:** broken-link confusion, bad crawler/cache semantics, monitoring blind spot.
**Fix:** return `notFound()`/HTTP 404 from the page when the profile lookup fails.

### S4 — `/api/health` discloses internals (Info)
Unauthenticated body: `{"status":"ok","accounts":"configured","version":"0.1.0"}`.
**Impact:** confirms database/auth configuration and gives a version banner.
**Fix:** return only `{status:"ok"}` publicly, or require a health token for detail.

### S5 — `/app` renders a 200 shell to anonymous visitors (Info)
`GET /app` returns 200 with the workspace shell and a client-side redirect to sign-in.
No data is embedded (all data APIs return 401), so this is not a leak, but it differs from
the documented “anonymous → 307 /sign-in” behavior and makes auth-gating harder to assert.
**Fix:** server-side redirect when there is no session, so the shell is never served.

### S6 — Gelato webhook secret is carried in the URL query (Low)
`POST /api/marketplace/gelato/webhook?token=…` verifies the token correctly (SHA-256 of the
32-byte token, constant-time compare), but query strings are routinely captured in access
logs, proxies and error reporting. The token is a webhook-only credential, not a user secret.
**Fix:** accept the token from a header (`x-zenvio-webhook-token`) and keep the query form
only for backward compatibility; rotate if logs are shared with third parties.

### S7 — HSTS lacks `includeSubDomains` / `preload` (Info)
Live header: `strict-transport-security: max-age=63072000`. Good baseline, but subdomains
are not covered and preload is not requested.
**Fix:** add `includeSubDomains; preload` once every subdomain is HTTPS-only.

### S8 — Origin check depends on the request Host (Info, verified not exploitable)
`src/lib/server.ts` `sameOrigin()` compares `Origin` with `request.nextUrl.origin`, which is
derived from the Host header. A forged Host is rejected by Vercel (404, verified), and
session cookies are host-scoped. Still, pinning allowed origins from
`NEXT_PUBLIC_APP_URL`/`BETTER_AUTH_URL` is safer if the app is ever fronted by another proxy.
**Fix (optional):** compare against a configured allowlist rather than the derived origin.

## Controls verified as correct (positive results)

- **Webhook signatures:** every provider webhook verifies before any write — Stripe
  `constructEvent` (300 s tolerance) for billing/marketplace/growth/Connect/sandbox, Svix HMAC
  + 5 min skew for Resend, HMAC-SHA1 canonical URL for Twilio, Ed25519 + 5 min for Telnyx,
  HMAC-SHA256 + 15 min for Daily. All comparisons are constant-time; Gelato compares hashes.
  No secret means 503/fail-closed, never “accept unsigned”.
- **Idempotency/replay:** Stripe events are stored and de-duplicated; Resend/Twilio/Telnyx use
  `provider_webhook_events` with claim + replay; Gelato de-dupes by event id; Daily stores a
  payload hash and rejects changed references; growth uses an advisory lock + event table.
- **CSRF:** all mutating browser routes run `sameOrigin`/`sameOriginBrowser` (or an admin,
  signature, or job-authorization guard). The two routes without a local guard
  (`/api/admin/support-ops`, `/api/support/visitor`) enforce it inside their libraries.
  Requests with no `Origin` are rejected (fail closed).
- **CORS:** no `Access-Control-Allow-Origin` is emitted, including for a hostile Origin, so
  cross-origin JavaScript cannot read API responses.
- **SSRF:** Smarty calls are built only from fixed official hosts
  (`us-autocomplete-pro.api.smarty.com`, `us-street.api.smarty.com`); no public endpoint
  fetches a user-supplied URL. Calendar OAuth uses provider endpoints with a user-bound,
  single-use `state` and PKCE.
- **Open redirect:** OAuth callbacks redirect to a fixed path on `NEXT_PUBLIC_APP_URL` (https
  only, loopback excluded) or the request origin; `/api/profile` returns a slug, not a URL.
- **Uploads:** content-sniffed (JPEG/PNG/WebP re-encoded, PDF passed as download), 4–5 MB
  caps enforced by streaming, SVG sanitized, downloads sent with
  `Content-Disposition: attachment` plus `CSP: default-src 'none'; sandbox`.
- **Service worker:** caches only `/_next/static/*` and `/brand/*`; navigations, APIs,
  documents and streams are never cached (verified in `public/sw.js`).
- **Headers:** HSTS, CSP, XFO DENY, nosniff, Referrer-Policy, Permissions-Policy, no
  `X-Powered-By`, no directory listing, `.env`/`.git`/`package.json` not served, TRACE off.
- **Error handling:** failures return generic JSON with `no-store`; no stack traces,
  provider payloads or signature details are echoed.

## Limitations

- **Code/deployment drift:** the workspace adds routes not in the live build (e.g.
  `/api/catalog` is 404 live but exists in the workspace); live results describe the deployed
  commit, code results describe the workspace. Re-run probes after the next deploy.
- **No authenticated probes:** no account was created, so session-cookie attributes
  (`Secure`, `HttpOnly`, `SameSite`, `__Secure-` prefix) are inferred from Better Auth
  defaults and `src/lib/auth.ts` (no cookie override) rather than observed. The only cookie
  observed in code is the support visitor cookie: `HttpOnly; SameSite=Lax; Path=/api/support;
  Secure` on https (`src/lib/support-visitor.ts`).
- **No load/DoS testing:** rate limits were read from code, not exhausted, to avoid abusing
  production and third-party quotas.
- **No third-party dashboard review:** webhook endpoint configuration in Stripe/Resend/
  Twilio/Telnyx/Daily/Gelato was not inspected; the audit covers the receiving code only.
