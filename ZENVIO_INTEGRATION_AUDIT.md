# Zenvio Integration and Webhook Audit

- Audit date: 2026-12-06
- HEAD `03be42e`; method: static review of routes/libraries, migration review, anonymous production GETs
- No provider credentials, webhook secrets, live webhook configuration, or sandbox accounts were available
- No message, email, payment, supplier order, calendar event, or video room was created in production

## 1. Integration inventory

| Provider | Purpose | Credential source | Inbound verification | Outbound resilience | Status |
|---|---|---|---|---|---|
| Stripe (Billing) | Subscriptions, add-ons, portal | Vault `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | `constructEvent` + live/test mode check | 15 s timeout, 2 network retries | Static pass |
| Stripe (Marketplace) | Product checkout, refunds | Vault `STRIPE_MARKETPLACE_WEBHOOK_SECRET` | `constructEvent`, 1 MB cap | Stripe SDK retries | Static pass |
| Stripe (Growth) | Customer-product Connect checkout | Vault `STRIPE_GROWTH_WEBHOOK_SECRET`, Connect account | `constructEvent` + `event.account` scope | Stripe SDK retries | Static pass |
| Stripe (Appointment payments) | Host payment collection | Vault `STRIPE_CONNECT_WEBHOOK_SECRET` | `constructEvent` | Stripe SDK retries | Static pass |
| Resend (transactional) | Auth and booking email | Vault `RESEND_API_KEY`, `AUTH_EMAIL_FROM` | Outbound only | 15 s timeout, idempotency key, durable queue | Static pass |
| Resend (inbound) | Email replies into Inbox | Vault `RESEND_INBOUND_WEBHOOK_SECRET` | Svix HMAC, 5 min skew, replay window | 10 s fetch timeout, 503 for retry | Static pass |
| Twilio | SMS delivery and replies | Vault account SID/token/sender/service | HMAC-SHA1 `X-Twilio-Signature` | 15 s timeout, status callback | Static pass |
| Telnyx | SMS delivery and replies | Vault API key + Ed25519 public key | Ed25519 signature, 16 KB cap | Provider retries | Static pass |
| Google Calendar | OAuth, busy checks, event sync | Vault client ID/secret, per-user encrypted tokens | OAuth state hash + PKCE | 12 s timeout, 8 attempts, 5 min backoff | Static pass |
| Microsoft Calendar | OAuth, busy checks, event sync | Vault client ID/secret, encrypted tokens | OAuth state | 12–15 s timeout, 8 attempts | Static pass |
| Daily | Video rooms and participant tokens | Vault `DAILY_API_KEY`, `DAILY_WEBHOOK_HMAC` | HMAC webhook | 15 s timeout, room reservation | Static pass |
| Gelato | Print-on-demand supplier | Vault `GELATO_API_KEY` | Webhook/status polling | 15 s timeout, bounded retry/backoff | Static pass |
| Smarty | Address autocomplete/validation | Vault auth ID/token + optional embedded key | N/A | Timeout in client | Static pass |
| Web Push | Admin/browser alerts | VAPID env or sealed generated pair | N/A (outbound) | 10 s timeout, 404/410 cleanup | Static pass |
| Upload scanner | Optional file scanning | Vault scanner key | N/A | Best effort | Not exercised |

## 2. Findings

### INT-01 — Twilio webhook signature URL falls back to the request Host
- **Severity:** LOW
- **Category:** Webhook configuration / availability
- **Component:** `src/app/api/messaging/twilio/route.ts` (`canonicalWebhookUrl`)
- **Description:** The signed URL is built from `NEXT_PUBLIC_APP_URL` when set, otherwise from
  `request.nextUrl.origin`. If the env is missing or differs from the URL configured in Twilio, every
  callback fails signature verification. An attacker cannot forge the HMAC without the auth token, so
  this is a misconfiguration/availability issue, not a bypass.
- **Evidence:** `canonicalWebhookUrl` uses `process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin`.
- **Impact:** SMS delivery status and STOP/START handling silently stop if the deployment origin and
  provider console URL diverge.
- **Recommended correction:** Require a canonical public origin for webhook verification, fail closed
  with an actionable admin health error when it is missing, and surface a provider-health check.
- **Verification:** Confirmed (static). No live Twilio callback was sent.
- **Remediation:** Open.

### INT-02 — Growth webhook acknowledges non-Connect events without processing or logging
- **Severity:** LOW
- **Category:** Silent failure / reconciliation gap
- **Component:** `src/app/api/growth/webhook/route.ts`
- **Description:** After signature verification, `if (!event.account) return Response.json({ received: true })`.
  Platform-scoped events are acknowledged with 200 and disappear. If the Stripe endpoint is pointed at
  the wrong event source, or a Connect event is delivered without the account field, growth settlements
  are silently skipped and Stripe stops retrying.
- **Evidence:** the early return occurs before the event is recorded in `private.growth_provider_events`.
- **Impact:** Missed membership/order settlement with no retry and no alert. Requires a Stripe
  configuration mistake to trigger.
- **Recommended correction:** Record an `ignored` row with the event id/type and emit an admin alert or
  metric, then return 200.
- **Verification:** Confirmed (static).
- **Remediation:** Open.

### INT-03 — Provider outages have no circuit breaker; fail-closed paths can pause bookings
- **Severity:** INFORMATIONAL
- **Category:** Reliability tradeoff
- **Component:** Google/Microsoft calendar busy checks, Stripe client, Resend queue, Daily
- **Description:** Calendar conflict checks intentionally fail closed when the provider is unavailable,
  so public availability can become unbookable during a Google outage. Each call is bounded (12–15 s),
  but a sustained outage produces repeated waits and retries rather than a fast global short-circuit.
  Email is queued and does not block booking, and payment failures are surfaced.
- **Impact:** Reduced availability during provider incidents; no data corruption observed.
- **Recommended correction:** Add a per-provider circuit breaker with a visible degraded state and a
  documented operational fallback (for example, temporarily disabling external conflict checks with an
  audited owner action) if availability during a provider outage matters commercially.
- **Verification:** Static review; no outage was simulated.
- **Remediation:** Informational.

### INT-04 — Integration vault has a single encryption key with no rotation or version metadata
- **Severity:** INFORMATIONAL
- **Category:** Secret lifecycle
- **Component:** `src/lib/platform-settings.ts`
- **Description:** Credentials are AES-256-GCM encrypted with a key derived from
  `INTEGRATION_ENCRYPTION_KEY` (SHA-256), stored as `iv.tag.ciphertext`. There is no key id, version,
  or re-encryption path. Losing the env secret makes every stored provider credential unreadable; the
  README documents this.
- **Impact:** Operational single point of failure; no exposure found.
- **Recommended correction:** Add a key version prefix and a re-encryption routine, or document a
  tested recovery/rotation procedure.
- **Verification:** Confirmed (static).
- **Remediation:** Informational.

### INT-05 — Stripe webhook secrets are per-flow and independently configured
- **Severity:** INFORMATIONAL
- **Category:** Operational configuration
- **Component:** `platform-settings.ts`, four Stripe webhook routes
- **Description:** Billing, marketplace, growth, and appointment payments each require a distinct
  signing secret. Missing one returns 503 for that flow only, which is safe, but there is no single
  startup check that reports all missing webhook secrets.
- **Recommended correction:** Extend the existing provider-health/admin readiness surface to enumerate
  each webhook secret and last successful delivery.
- **Verification:** Confirmed (static).
- **Remediation:** Informational.

## 3. Controls verified as implemented (informational)

- **INT-06 — Stripe billing webhook robustness.** Signature verification, 1 MB cap, test/live mode
  rejection, durable event claim with advisory locks, duplicate acknowledgement, subscription re-read,
  ownership metadata check, idempotent add-on settlement, refunded-charge reconciliation, and admin
  retry of failed events (`src/lib/stripe-webhook.ts`). This is materially stronger than typical SaaS
  webhook handling.
- **INT-07 — Resend inbound safety.** Svix HMAC with 5-minute skew, `msg_` id shape, provider email id
  regex, receipt dedupe, authenticated-sender check, exact reply-token/thread participant match, plain
  text only, attachments withheld, and quarantine on ambiguity
  (`src/app/api/messaging/resend/inbound/route.ts`).
- **INT-08 — SMS compliance and replay defense.** Twilio and Telnyx verify signatures, dedupe by
  provider event id, store a payload digest, gate sending on `contact_consents` plus US registration
  status, honor STOP for all scopes and START only for transactional/appointment scopes, and never
  auto-attach an inbound message by name (`src/lib/twilio.ts`, Twilio/Telnyx routes).
- **INT-09 — Calendar token handling.** Google uses PKCE with a single-use state hash bound to the
  signed-in user, encrypted access/refresh tokens, stable event ids, leases, revision checks, bounded
  attempts, and an authenticated retry task. Microsoft encrypts tokens and uses the same bounded queue
  pattern.
- **INT-10 — Daily video access.** Rooms are private, expiry is capped to the appointment window plus
  15 minutes, participant tokens are short-lived and per-role, recording and knocking are disabled,
  and meeting creation requires a configured participant-minute rate (fails closed otherwise).
- **INT-11 — Web Push SSRF defense.** Subscription endpoints must be HTTPS and match an allowlist of
  browser push services; stored endpoints are re-checked before send; 404/410 subscriptions are deleted
  (`src/lib/web-push.ts`).
- **INT-12 — Gelato checkout integrity.** Prices and shipping come from the database and a live
  supplier quote; stale or unprofitable quotes block checkout; submission attempts are persisted before
  the network call so a crash becomes `uncertain`, not a duplicate order.
- **INT-13 — Smarty live-mode gate.** Enabling live address validation requires `SMARTY_ALLOW_LIVE=true`
  in addition to stored credentials; the default is test/sandbox.

## 4. Not verified

- No real webhook delivery was received from Stripe, Resend, Twilio, Telnyx, Daily, Google, Microsoft,
  or Gelato.
- No provider outage, rate-limit, retry-exhaustion, or dead-letter path was exercised.
- Live credential presence and provider account state were not inspected.
- Calendar conflict correctness against a real Google/Microsoft calendar was not tested.
- The optional upload scanner was not exercised.
- No load or concurrent webhook replay test was performed.

## 5. Verdict

Integration security is a strength of this codebase: every money and messaging webhook verifies a
signature, every replay-prone flow has a durable dedupe key, provider calls are time-bounded, and
secrets are encrypted at rest. The open items are operational (INT-01 canonical Twilio origin, INT-02
silent growth acknowledgement, INT-04 key rotation), not exploitable vulnerabilities. Live-provider
acceptance remains unverified and must be completed before enabling paid or messaging flows.
