# Zenvio 2.0 — API Security Audit

- **Date:** 2026-12-06
- **Scope:** all 163 `src/app/api/**/route.ts` handlers
- **Method:** static review, automated pattern scan, anonymous read-only probes
- **Not performed:** credentialed API testing, fuzzing, cross-tenant requests, load testing

## 1. Inventory summary

| Auth model | Routes (code-derived) | Notes |
|---|---|---|
| Admin (`adminSession`) | 38 | 18 are master-admin-only (no permission argument); 20 require a staff permission |
| Session (`session()`) | 73 | Route or its delegated library calls `session()` |
| Public / guest | 24 | Booking, pricing, config, health, reviews, visitor support, storefront, catalog |
| Scoped token | 16 | Portal, envelope signing, guest studio/upload, cancellation, waitlist offers |
| Webhook signature | 12 | Stripe, Resend inbound, Twilio/Telnyx, Daily, Gelato |
| **Total** | **163** | |

Additional observed controls:

- 121 POST handlers; 106 route files call `sameOrigin` directly. The remaining 17 are either
  signature-verified webhooks or libraries that perform the check (`support*`, `support-ops`,
  `support/visitor`, `support/attachment`).
- 31 route files apply a per-user/per-IP limiter (`allowRequest` / `allowAuthAttempt`).
- `body()` rejects non-JSON, non-object payloads and enforces a 16 KiB cap.
- No CORS headers are emitted; the API is same-origin.
- No route exposes raw SQL or a generic query endpoint. `postgres-backend.ts` is internal-only with
  table/column allow-lists and `eq.`-only filters.
- Every sampled private route returned `401` anonymously; `/api/jobs` also returned `401`.

## 2. Findings

### API-01 — Deployed API surface differs from the repository
- **Severity:** LOW
- **Routes:** `/api/catalog`, `/api/health`
- **Description:** `/api/catalog` exists in HEAD (`src/app/api/catalog/route.ts`, 1 line, public
  `currentCatalog()`), but production returns `404`. `/api/health` returns more fields in production
  than HEAD. This is deploy drift, not an API bug in HEAD, but it means the API inventory for production
  cannot be trusted to match source.
- **Evidence:** live probes; source files.
- **Impact:** clients built against HEAD may call routes that do not exist in production and vice versa.
- **Verification:** Confirmed by probing. **Remediation:** deploy parity; delete or document `/api/catalog`.

### API-02 — Public endpoints do not advertise CORS, which is correct but breaks cross-origin clients
- **Severity:** INFORMATIONAL
- **Description:** With no `Access-Control-Allow-Origin`, browser clients on other origins cannot call
  the API. This is a deliberate same-origin design, not a vulnerability. Embedding/partner integrations
  would need an explicit CORS allow-list.
- **Evidence:** header inspection; no CORS code in `next.config.ts`/middleware.

### API-03 — CAPTCHA is not configured in production
- **Severity:** LOW
- **Routes:** `/api/book`, `/api/support/visitor`, `/api/early-access`
- **Description:** `captchaSiteKey` is empty, so `requireCaptcha`/`protectBooking` are no-ops and only
  rate limits apply.
- **Evidence:** live `/api/config`; `src/lib/booking-protection.ts`.
- **Impact:** spam/abuse bounded by 10/h + 40/day per IP for bookings and 5/h + 20/day for visitor
  support; rotating IPs can still pollute queues.
- **Remediation:** configure Turnstile keys (Sites/production secrets) if abuse appears.

### API-04 — Expensive export endpoints have no rate limit
- **Severity:** LOW
- **Routes:** `/api/clients?export=csv` (50,000 rows), `/api/admin/activity` (5,000 rows),
  `/api/admin/financial-intelligence` (CSV)
- **Description:** authenticated users can repeatedly request large exports; no `allowRequest` guard.
- **Impact:** memory/CPU pressure and log noise from a compromised or scripted account.
- **Remediation:** per-user limiter and/or streamed, smaller batches.

### API-05 — Input validation is consistent but not schema-based
- **Severity:** INFORMATIONAL
- **Description:** Routes use explicit `string/email/uuid/integer/password/slug` helpers with length and
  format bounds; enums are allow-listed. There is no shared schema (e.g. zod), so a new route can omit a
  bound. No mass-assignment route was found: PATCH bodies are mapped field-by-field.
- **Evidence:** `src/lib/server.ts`; sampled `bookings/edit`, `documents`, `support`, `admin/users`.
- **Recommendation:** keep the helpers; add a lint/test that every POST body field passes through one.

### API-06 — Error responses are uniform and do not leak internals
- **Severity:** INFORMATIONAL (positive)
- **Description:** `failure()` maps to generic messages, logs only the error name, and never returns SQL
  or stack traces. Provider errors are not forwarded to the browser (`/api/auth` explicitly normalizes
  Better Auth prose).
- **Evidence:** `src/lib/server.ts`, `src/app/api/auth/route.ts`.

### API-07 — Webhook endpoints are signature-verified and idempotent
- **Severity:** INFORMATIONAL (positive)
- **Description:** Stripe handlers call `constructEvent`; Daily uses an HMAC; provider events are
  recorded with digests before processing (Resend/Twilio paths). Sandbox webhook refuses live keys.
- **Evidence:** `src/app/api/*/webhook/route.ts`, `src/lib/stripe-webhook.ts`,
  `src/app/api/video/webhook/route.ts`.

### API-08 — Token-scoped endpoints use high-entropy tokens and scope every query
- **Severity:** INFORMATIONAL (positive)
- **Description:** Portal links, envelope signing, guest studio and guest uploads use 256-bit tokens
  (hashed or sealed server-side). Portal queries filter both host and client; attachments join the
  thread and exclude internal messages.
- **Evidence:** `src/lib/portal.ts`, `src/lib/studio/shopper.ts`, `src/lib/support-visitor.ts`,
  `src/app/api/portal/[token]/route.ts`.

### API-09 — Public visitor support endpoint discloses agent availability
- **Severity:** INFORMATIONAL
- **Route:** `GET /api/support/visitor`
- **Description:** returns `online` to any caller. See SEC-13.

### API-10 — No request-id / structured logging on API failures
- **Severity:** INFORMATIONAL
- **Description:** `failure()` logs only `error.name`; there is no correlation id propagated to the
  client. Incident triage depends on Vercel function logs. This is an observability gap, not a vuln.

### API-11 — `OPTIONS` is auto-generated and advertises only implemented methods
- **Severity:** INFORMATIONAL (positive)
- **Evidence:** `OPTIONS /api/bookings` → `Allow: GET, HEAD, OPTIONS`; `/api/clients` adds `POST`.

### API-12 — Rate limiting is concentrated on abuse-prone endpoints, not all writes
- **Severity:** LOW
- **Description:** 31/163 routes apply a limiter. Most authenticated CRUD endpoints rely on session
  ownership rather than throttling. This is acceptable for normal use but leaves scripted abuse of
  expensive writes (bulk imports, repeated document sends) unbounded.
- **Remediation:** add per-account limits to send/export/bulk endpoints.

## 3. Authentication/authorization matrix (sampled high-risk routes)

| Route | Method | Auth | Additional control | Verified |
|---|---|---|---|---|
| `/api/admin/users` | GET/POST | `adminSession("accounts")` | audit log, per-action validation | Code |
| `/api/admin/team` | GET/POST | `adminSession()` (master only) | audit, same-origin | Code |
| `/api/admin/support-ops` | GET/POST | `adminSession("support")` + capability | same-origin in lib | Code |
| `/api/admin/launch/providers` | GET/POST | master only | AES-GCM secrets, no secret values returned | Code |
| `/api/documents` | GET | `session()` | `user_id` on every query | Code |
| `/api/envelopes` | GET/POST | `session()` | ownership + signing turn | Code |
| `/api/files` | GET/POST | `session()` | ownership + scan status | Code |
| `/api/portal/[token]` | GET/POST | portal token | host+contact scoping, 120/min | Code |
| `/api/support/visitor` | POST | visitor token | same-origin, IP/email limits, origin check | Code |
| `/api/book` | POST | public | per-IP/email limits, optional CAPTCHA, DB constraints | Code + probe |
| `/api/cancel` | POST | cancellation token | same-origin, RPC scoped by token | Code |
| `/api/jobs` | GET | cron secret or GitHub OIDC | timing-safe compare, claim validation | Code + 401 probe |

## 4. Unverified API risks

1. Object-level authorization with two real tenants (every ID-bearing GET/PATCH/DELETE).
2. Webhook replay/idempotency behavior with real provider signatures.
3. Rate-limit effectiveness under distributed load.
4. File-upload behavior with real accounts (polyglots, password-protected PDFs, decompression bombs).
5. Admin permission matrix behavior for a staff account with a restricted permission set.
6. Production parity for every route (see API-01).

## 5. Appendix — full route inventory

Auth model is code-derived. `Sensitivity` is a data-class label, not a vulnerability rating.

| # | Route | Methods | Auth model | Data sensitivity |
|---:|---|---|---|---|
| 1 | `/api/account` | GET, POST | Session | Medium |
| 2 | `/api/address/autocomplete` | GET | Session/host + IP limit | Low |
| 3 | `/api/address/validate` | POST | Session/host + IP limit | Low |
| 4 | `/api/admin/activity` | GET | Admin + permission | High |
| 5 | `/api/admin/alerts` | GET, POST | Admin + permission | High |
| 6 | `/api/admin/assistant` | GET, POST | Admin + permission | High |
| 7 | `/api/admin/billing` | GET, POST | Admin (master only) | High |
| 8 | `/api/admin/billing/webhooks` | GET, POST | Admin (master only) | High |
| 9 | `/api/admin/early-access` | GET | Admin + permission | High |
| 10 | `/api/admin/economics` | GET, POST | Admin (master only) | High |
| 11 | `/api/admin/email-preview` | GET, POST | Admin + permission | High |
| 12 | `/api/admin/entitlements` | GET, POST | Admin + permission | High |
| 13 | `/api/admin/feedback` | GET, POST | Admin + permission | High |
| 14 | `/api/admin/financial-intelligence` | GET, POST | Admin (master only) | High |
| 15 | `/api/admin/gelato` | GET, POST | Admin + permission | High |
| 16 | `/api/admin/launch/controls` | GET, POST | Admin (master only) | High |
| 17 | `/api/admin/launch/inbound` | GET | Admin (master only) | High |
| 18 | `/api/admin/launch/metrics` | GET | Admin (master only) | High |
| 19 | `/api/admin/launch/providers/probe` | POST | Admin (master only) | High |
| 20 | `/api/admin/launch/providers` | GET, POST | Admin (master only) | High |
| 21 | `/api/admin/launch/readiness` | GET | Admin (master only) | High |
| 22 | `/api/admin/launch/sms` | POST | Admin (master only) | High |
| 23 | `/api/admin/launch/stripe-sandbox` | POST | Admin (master only) | High |
| 24 | `/api/admin/launch/suppliers` | GET | Admin (master only) | High |
| 25 | `/api/admin/launch/video` | GET | Admin (master only) | High |
| 26 | `/api/admin/marketplace/economics` | GET | Admin + permission | High |
| 27 | `/api/admin/marketplace/image` | GET, POST | Admin + permission | High |
| 28 | `/api/admin/marketplace/personalization` | GET, POST | Admin + permission | High |
| 29 | `/api/admin/marketplace` | GET, POST | Admin + permission | High |
| 30 | `/api/admin/nfc` | GET, POST | Admin + permission | High |
| 31 | `/api/admin/operations` | GET, POST | Admin (master only) | High |
| 32 | `/api/admin/platform-social` | GET, POST | Admin (master only) | High |
| 33 | `/api/admin/pricing` | GET | Admin + permission | High |
| 34 | `/api/admin/provider-health` | GET, POST | Admin (master only) | High |
| 35 | `/api/admin` | GET, POST | Admin + permission | Low |
| 36 | `/api/admin/smarty` | GET, POST | Admin + permission | High |
| 37 | `/api/admin/subscriptions` | GET, POST | Admin + permission | High |
| 38 | `/api/admin/suppliers` | GET, POST | Admin + permission | High |
| 39 | `/api/admin/support-ops` | GET, POST | Admin + support capability | High |
| 40 | `/api/admin/support/attachment` | GET, POST | Admin + support capability | High |
| 41 | `/api/admin/support` | GET, POST | Admin + support capability | High |
| 42 | `/api/admin/support/stream` | GET | Admin + support capability | High |
| 43 | `/api/admin/team` | GET, POST | Admin (master only) | High |
| 44 | `/api/admin/users` | GET, POST | Admin + permission | High |
| 45 | `/api/app/stream` | GET | Session | Low |
| 46 | `/api/appointment-payments` | GET, POST | Session | High |
| 47 | `/api/appointment-payments/webhook` | POST | Webhook signature | High |
| 48 | `/api/assistant/actions` | POST | Session | Medium |
| 49 | `/api/assistant/chat` | POST | Session | Medium |
| 50 | `/api/assistant` | GET, DELETE | Session | Medium |
| 51 | `/api/auth/[...all]` | GET | Public | Medium |
| 52 | `/api/auth` | POST | Public + throttle | Medium |
| 53 | `/api/billing/addons` | GET, POST | Session | High |
| 54 | `/api/billing/plan-sync` | POST | Session | High |
| 55 | `/api/billing` | GET, POST | Session | High |
| 56 | `/api/billing/sandbox-webhook` | POST | Webhook signature | High |
| 57 | `/api/billing/webhook` | POST | Webhook signature | High |
| 58 | `/api/book` | GET, POST | Public + limits | Low |
| 59 | `/api/bookings/attendance` | GET, POST | Session | Medium |
| 60 | `/api/bookings/edit` | GET, POST | Session | Medium |
| 61 | `/api/bookings/recurring` | POST | Session | Medium |
| 62 | `/api/bookings` | GET | Session | Medium |
| 63 | `/api/bookings/waitlists/offer` | POST | Offer token | Medium |
| 64 | `/api/bookings/waitlists` | GET, POST | Session | Medium |
| 65 | `/api/calendar` | GET | Session | Low |
| 66 | `/api/calendars/external` | POST | Session | Medium |
| 67 | `/api/calendars/feed` | GET | Public | Medium |
| 68 | `/api/calendars/google/callback` | GET | Session | Medium |
| 69 | `/api/calendars/google/retry` | GET | Cron/OIDC | Medium |
| 70 | `/api/calendars/google` | GET, POST | Session | Medium |
| 71 | `/api/calendars/microsoft/callback` | GET | Session | Medium |
| 72 | `/api/calendars/microsoft` | GET, POST | Session | Medium |
| 73 | `/api/calendars` | GET, POST | Session | Medium |
| 74 | `/api/cancel` | POST | Public | Low |
| 75 | `/api/catalog` | GET | Public | Low |
| 76 | `/api/classes/enroll` | POST | Class token/session | Low |
| 77 | `/api/classes` | GET, POST | Session/public | Low |
| 78 | `/api/clients` | GET, POST | Signing token | Medium |
| 79 | `/api/config` | GET | Public | Low |
| 80 | `/api/documents` | GET, POST | Signing token | High |
| 81 | `/api/early-access` | POST | Public + pair throttle | Low |
| 82 | `/api/envelope-overages` | POST | Signing token | High |
| 83 | `/api/envelope-sign` | POST | Signing token | High |
| 84 | `/api/envelopes` | GET, POST | Signing token | High |
| 85 | `/api/feedback` | GET, POST | Session | Low |
| 86 | `/api/files` | POST, GET | Session | Medium |
| 87 | `/api/growth/balances` | GET, POST | Session | High |
| 88 | `/api/growth/checkout` | POST | Public | High |
| 89 | `/api/growth/gift-cards/redeem` | POST | Public + IP limit | High |
| 90 | `/api/growth/memberships` | GET, POST | Session | High |
| 91 | `/api/growth/offers` | GET, POST | Session | High |
| 92 | `/api/growth/webhook` | POST | Webhook signature | High |
| 93 | `/api/health` | GET | Public | Low |
| 94 | `/api/inbox/attachments` | GET, POST | Session | High |
| 95 | `/api/inbox` | GET, POST | Session | High |
| 96 | `/api/intake` | POST | Guest upload key/session | Low |
| 97 | `/api/jobs` | GET | Cron/OIDC | Low |
| 98 | `/api/lifecycle` | GET, POST | Signing token | Low |
| 99 | `/api/marketing/sources` | GET | Session | Low |
| 100 | `/api/marketing/visit` | POST | Public | Low |
| 101 | `/api/marketplace/artwork` | GET, POST | Session | High |
| 102 | `/api/marketplace/gelato/webhook` | POST | Webhook signature | High |
| 103 | `/api/marketplace/image` | GET | Public | High |
| 104 | `/api/marketplace/orders/guest` | POST | Public | High |
| 105 | `/api/marketplace/orders` | GET, POST | Session | High |
| 106 | `/api/marketplace/print-files` | GET | Public | High |
| 107 | `/api/marketplace/products` | GET | Public | High |
| 108 | `/api/marketplace` | GET, POST | Public | High |
| 109 | `/api/marketplace/studio/asset-image` | GET | Guest/user studio token | High |
| 110 | `/api/marketplace/studio/assets` | GET, POST, DELETE | Guest/user studio token | High |
| 111 | `/api/marketplace/studio/designs` | GET, POST | Guest/user studio token | High |
| 112 | `/api/marketplace/studio/proof` | GET | Guest/user studio token | High |
| 113 | `/api/marketplace/webhook` | POST | Webhook signature | High |
| 114 | `/api/messages` | GET, POST | Session | Low |
| 115 | `/api/messaging/consents` | GET, POST | Session | High |
| 116 | `/api/messaging/resend/inbound` | POST | Public | High |
| 117 | `/api/messaging/resend` | POST | Public | High |
| 118 | `/api/messaging/telnyx` | POST | Public | High |
| 119 | `/api/messaging/twilio` | POST | Public | High |
| 120 | `/api/nfc/batches` | GET, POST | Session | High |
| 121 | `/api/nfc/operations` | GET, POST | Session | High |
| 122 | `/api/nfc/overview` | GET | Session | High |
| 123 | `/api/nfc/tags` | GET, POST | Session | High |
| 124 | `/api/owner/setup` | POST | Public | Medium |
| 125 | `/api/pdf-templates` | GET, POST | Signing token | Low |
| 126 | `/api/portal/[token]/attachments` | GET | Portal token | High |
| 127 | `/api/portal/[token]` | GET, POST | Portal token | High |
| 128 | `/api/portal/[token]/stream` | GET | Portal token | High |
| 129 | `/api/portal/links` | POST | Portal token | High |
| 130 | `/api/pricing` | GET | Public | Low |
| 131 | `/api/profile-design/image` | GET | Session | Medium |
| 132 | `/api/profile-design` | GET, POST | Session | Medium |
| 133 | `/api/profile/details` | GET, POST | Session | Medium |
| 134 | `/api/profile/images` | GET, POST, DELETE | Session | Medium |
| 135 | `/api/profile/photo` | GET, POST, DELETE | Session | Medium |
| 136 | `/api/profile` | GET | Public | Medium |
| 137 | `/api/referrals` | GET, POST | Session | Low |
| 138 | `/api/reschedule` | POST | Session | Low |
| 139 | `/api/reviews/public` | GET | Public | Low |
| 140 | `/api/reviews` | GET, POST | Session | Low |
| 141 | `/api/reviews/submit` | POST | Review token/session | Low |
| 142 | `/api/service-requests` | GET, POST | Public | Low |
| 143 | `/api/sign` | POST | Public | Low |
| 144 | `/api/smart-profiles` | GET, POST | Session | Low |
| 145 | `/api/smart-profiles/wallet/[provider]` | POST | Session | Low |
| 146 | `/api/subscription-enroll` | POST | Session | High |
| 147 | `/api/subscription-preview` | POST | Session | High |
| 148 | `/api/support/attachment` | GET, POST | Session (support lib) | High |
| 149 | `/api/support` | GET, POST | Session (support lib) | High |
| 150 | `/api/support/stream` | GET | Session (support lib) | High |
| 151 | `/api/support/visitor` | GET, POST | Public visitor token | High |
| 152 | `/api/support/visitor/stream` | GET | Public visitor token | High |
| 153 | `/api/team-book` | GET, POST | Public | Low |
| 154 | `/api/teams` | GET, POST | Signing token | Medium |
| 155 | `/api/uploads` | POST, GET | Guest upload key/session | Medium |
| 156 | `/api/usage` | GET | Session | Low |
| 157 | `/api/video/meetings` | POST | Session | High |
| 158 | `/api/video` | GET | Session | High |
| 159 | `/api/video/usage` | GET | Session | High |
| 160 | `/api/video/webhook` | POST | Webhook signature | High |
| 161 | `/api/work-orders` | GET, POST | Session | Low |
| 162 | `/api/workflows` | GET, POST | Session | Low |
| 163 | `/api/workspace` | GET, POST | Session | Medium |
