# ZENVIO — COUPON CREATION, STRIPE SYNCHRONIZATION AND BILLING RELIABILITY REPORT

**Date:** 2026-12-12
**Branch:** `freebuff/7b634b9f79b7a73c242fdc3a`
**Scope executed:** the coupon workflow in Master Admin → Billing & Catalog (create, sync, retry, list, status).
**Scope not executed:** the platform-wide billing consolidation. See §11.
**Production changes:** none. No live Stripe call, no price change, no subscription change, no deployment.

---

## 1. Original architecture findings

The coupon path was already more advanced than the reported symptoms suggest:

- `private.billing_coupons` (migration 092) stores the local coupon, its Stripe identifiers, `sync_status` (`pending | synced | failed | disabled`), `sync_error` and an audit table.
- `adminBilling()` in `src/lib/admin-billing.ts` handled the `coupon` and `coupon-retry` actions. It validated input, reused an existing row with the same code and definition, called Stripe, then persisted both Stripe identifiers.
- The UI (`admin-billing-center.tsx`) had one global `busy` flag, a catalog panel, and a Retry sync button.
- `syncCouponToStripe()` already used stable idempotency keys keyed by the local coupon id and looked up an existing promotion code before creating one.

So the parts were present, but the request lifecycle was wrong.

## 2. Root causes

**RC-1 — Stripe network I/O ran inside an open Postgres transaction, holding a row lock.**
`adminBilling()` opened `BEGIN`, and `syncCouponToStripe()` ran `SELECT … FOR UPDATE` and then up to three Stripe calls while that transaction stayed open. The Stripe client is built with `timeout: 15000, maxNetworkRetries: 2` (`src/lib/billing.ts`), so the worst case was about 45 seconds per call and roughly 135 seconds for the coupon plus promotion code. The route declares `maxDuration = 120`. When the platform cut the request off, the browser never received a result: the Create button stayed in its loading state and the page looked frozen. This is the primary cause of the reported behaviour.

**RC-2 — the local row was written outside that transaction, so it survived the cut-off.**
`insertLocalCoupon(pool, …)` used a second connection on purpose, so a lost response left a coupon row behind with `sync_status = 'pending'` and no Stripe ids. That is exactly why a refresh "sometimes" revealed the coupon and why Retry Sync then finished the job.

**RC-3 — no in-flight marker, no attempt counter, no timestamps.**
A process killed mid-sync left `pending` with no way to distinguish "never started", "running now" and "interrupted". Every retry re-entered the same slow path.

**RC-4 — the UI waited for a second, heavy request and had no timeout or progress.**
After every coupon action, `send()` awaited `GET /api/admin/billing`, which runs nine queries in parallel on a pool of `max: 5` with `connectionTimeoutMillis: 15000`. With the POST still holding a connection, the reload could be slow or fail, and the UI only learned about the new coupon from that reload. The button had no progress text and no client timeout, and one global `busy` flag disabled the whole page.

**RC-5 — a swallowed reconciliation error.**
The pre-create promotion lookup used `catch { /* fall through to create */ }`, so the reason for a failed lookup was discarded and never logged.

## 3. What changed

### 3.1 Coupon creation flow (new)

1. Validate input and resolve catalog targets (unchanged rules).
2. Reuse a matching local row, or insert the local coupon with `sync_status = 'pending'` on its own connection.
3. Record the operation ↔ coupon association durably.
4. **`COMMIT` the request transaction.** The Stripe client is created only after this point, so a missing key or a key/deployment mode mismatch still leaves a saved, retryable coupon.
5. Claim the synchronization attempt with one atomic `UPDATE` (attempt counter, lease, operation id). An explicit Retry ignores the lease.
6. Call Stripe with stable keys and a 20-second total budget.
7. Persist both Stripe ids and `synced`, or `pending` (retryable), or `failed` (provider rejected the request).
8. Return `200` with the coupon row and ids on success, `202` with the row on pending, or an error that carries the saved row.

### 3.2 Files modified

| File | Change |
|---|---|
| `src/lib/billing-coupons.ts` | Rewritten sync: durable claim, lease, attempt counter, 20 s budget split across calls, per-request `timeout`/`maxNetworkRetries: 0`, retry classification, safe error sanitisation, structured logs, promotion adoption after a lost response, audit rows for every outcome, new columns in list output. |
| `src/lib/admin-billing.ts` | Coupon branch commits before Stripe, never holds a transaction across I/O, records success/failure on the operation, returns the saved row, reports pending as a first-class result. |
| `src/lib/coupon-status.ts` | New pure module: maps persisted state to display status (Pending Stripe sync / Synced / Sync failed / Disabled / Expired) and never shows a state the database cannot store. |
| `src/app/api/admin/billing/route.ts` | `202` for a pending synchronization; `no-store` on the response. |
| `src/lib/server.ts` | `ApiError` accepts optional machine-readable `details`; `failure()` returns them. No message or secret handling weakened. |
| `src/components/admin-billing-center.tsx` | Duplicate-submit guard, per-action progress label with elapsed seconds, 100 s client watchdog, optimistic list insert from the API row, background reload instead of a blocking one, status labels from persisted state, Stripe ids and attempt history, Retry for pending/failed only, auto-poll while a row is pending. |
| `src/lib/billing-addons.ts` | Add-on sync takes a time budget and per-request timeouts with retries off; a bulk sync stops when the budget is spent and leaves the rest pending. |
| `src/lib/billing-catalog.ts` | The published catalog strips the internal `stripePrices` map before it is served to any reader. |
| `postgres/migrations/108_coupon_sync_reliability.sql` | New additive migration (see §4). |
| `tests/coupon-sync-reliability.test.mjs` | New: 15 tests over the sync lifecycle and the UI contract. |

### 3.3 Database changes (migration 108)

- `sync_attempts integer NOT NULL DEFAULT 0`
- `last_sync_attempt_at timestamptz`
- `sync_started_at timestamptz` (the in-flight lease; `NULL` when idle)
- `last_operation_id uuid`
- Partial index `billing_coupons_stale_pending` for pending rows
- Partial unique index on `stripe_promotion_code_id`, created only when no duplicates exist, so the migration cannot fail on legacy data
- Additive only: no row is deleted, no status is rewritten, no Stripe identifier is changed.

**Migration status: written and type-checked, not applied.** There is no `DATABASE_URL` in this environment. It runs on the next `npm run build` / `db:migrate` where the database is configured.

### 3.4 Stripe synchronization rules now enforced

| Rule | Where |
|---|---|
| Stable idempotency keys `zenvio-billing-coupon-<id>-coupon` / `-promotion` | `syncCouponToStripe` |
| No second coupon after a lost response | local `stripe_coupon_id` is persisted immediately after creation; the create is skipped on retry |
| No second promotion code | list-by-code, then adopt; a create that returns "already exists" is reconciled instead of duplicated |
| Percent and fixed-amount discounts | `stripeCouponParams` |
| `once`, `repeating`, `forever` durations | `stripeCouponParams` / promotion `expires_at` |
| Redemption limits, expiry, first-time-customer restriction | coupon and promotion parameters from the persisted row only |
| Pause/resume stays in sync | `setPromotionActive` re-reads the live promotion before writing local state (unchanged) |
| Success only with both Stripe ids | `syncCouponToStripe` final update and the admin branch guard |
| Timeout → pending, rejection → failed | `isRetryableSyncError` |
| Stripe client cannot be created (no key, wrong mode) → coupon saved as pending | `admin-billing.ts` coupon branch, `markCouponSyncUnavailable` |
| A manual Retry reclaims an interrupted attempt without waiting for the lease | `force` claim in `claimCouponSync` |

### 3.5 Publish and add-on sync use the same durable pattern

**Publish** now runs in three phases:

1. Read and validate the draft under the catalog lock, then **commit**. No Stripe call runs while the lock is open.
2. Create only the prices that are missing, each with its own idempotency key, an 8 s timeout and no SDK retries. Each returned id is stored on the draft (`catalog.stripePrices`) so a retry reuses it.
3. Publish in one short transaction with no network work: write the price mappings, supersede the old catalog, mark the draft published.

A provider failure leaves the draft unpublished, records the created price ids and returns `202` with a pending result. The next publish creates only the remaining prices, so no duplicate Stripe price is created.

**Add-on sync** commits before the client is created. A configuration failure leaves the add-on saved as `pending` with a reason. Both the single and bulk syncs now use a budget (20 s and 40 s) so a slow provider cannot keep the request open until the platform cuts it. When the bulk budget runs out, the remaining add-ons report the status they already have in the database, with a note that the sync stopped early.

**Promotion pause/resume** validates, commits, then calls Stripe. A missing key returns a pending result and changes nothing.

**Subscription preview and change** keep the same serialization with session advisory locks, which survive the commit. The transaction ends before the Stripe retrieve, the proration preview, and the subscription update. The local subscription record is written in its own short transaction after Stripe confirms, so a partial write cannot happen.

`currentCatalog()` removes the internal `stripePrices` map, so internal Stripe price ids never reach the public pricing surface.

### 3.6 Observability

Every attempt writes one JSON line per phase (`billing.coupon.sync`) with the operation id, coupon id, attempt number, duration, outcome and a sanitised reason. Key-like strings (`sk_test_`, `sk_live_`, `whsec_`) are redacted before storage or display. Attempt count, last attempt time, last success time and failure reason are stored on the row and shown in the catalog.

## 4. Test results

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | **678 pass, 0 fail** (650 existing + 28 new) |
| `npx next build` | exit 0, shared JS 103 kB |
| `node --test tests/coupon-sync-reliability.test.mjs` | 16/16 pass |
| `node --test tests/billing-durable-sync.test.mjs` | 11/11 pass |

New tests cover: percent, fixed-amount, repeating, once and forever coupons; redemption limit, expiry and first-time restriction; a rejected request; a network timeout while creating; a promotion created before a lost response; a retry that must not duplicate either Stripe object; a duplicate submit; a fresh and a stale in-flight lease; a forced retry that reclaims a fresh lease; a missing Stripe configuration that must keep the coupon saved and pending; disabled coupons; already-synced coupons; secret redaction; the status mapping; and the API/UI contract (`202` pending, progress label, optimistic insert).

Existing tests still pass, including `tests/release-security.test.mjs`, which drives the real `adminBilling()` code against a fake pool and Stripe and checks that a failed sync keeps a retryable row.

**Not tested:** no real Stripe account, no test-mode redemption, no real database, no browser session. The tests use fakes that model the Stripe object lifecycle; they do not prove live provider behaviour.

## 5. Security findings from this change

- The coupon row and its Stripe ids are still readable only through `adminSession()` (`/api/admin/billing`), and `private.*` tables stay revoked from public/anon/authenticated.
- Provider errors are sanitised before storage; keys are redacted by pattern.
- Errors returned to the browser carry the saved coupon row and its `sync_status` — both are admin-only, and no Stripe secret, payment detail or customer data is included.
- Duplicate submission is blocked in the client, and server-side idempotency (unique code + stable Stripe keys + operation records) remains the real guard.
- Not changed: master admin still has no MFA, RLS is still not `FORCE`d, and the endpoint still relies on application-level admin role checks. These are open audit findings SEC-02 and SEC-03.

## 6. What I could not verify

- **The real UI.** I did not open the page in a browser. The component compiles and its contract is asserted in tests, but the visual result, the spinner, the new badges and the Stripe id block are unviewed.
- **A real end-to-end create.** No database and no Stripe key, so no coupon was created against Stripe, and no test-mode redemption was attempted.
- **The migration against Postgres.** No `DATABASE_URL`; the SQL was reviewed but not executed.

## 7. Deployment

- Commit and push to the working branch only.
- **Production was not deployed.** Deploying Zenvio to production means merging to `main` and letting the existing Vercel pipeline build. That merge and that deploy were not authorized for this task, and the mandate says not to activate live billing.
- After a deploy, the checks to run are in §9.

## 8. Definition of done — status

| Item | Status |
|---|---|
| Create once, click Create, coupon saved | **Implemented**; verified with fakes, not in a browser |
| Coupon synchronized with Stripe reliably | **Implemented**; real Stripe not exercised |
| Displayed in the admin interface without refreshing | **Implemented** (optimistic upsert + poll); not viewed |
| No duplicate Stripe objects | **Implemented** (stable keys, persisted ids, adoption); not exercised live |
| No refresh or manual retry needed | **Implemented** for the normal path; pending still needs one Retry click by design |
| Clear statuses | **Implemented** from persisted state only. `Draft` is intentionally absent: nothing in the schema stores a coupon draft. `Expired` is derived from `redeem_by`. |

## 9. Production verification steps (not run)

1. Run `npm run db:migrate` against staging and confirm migration 108 applies and is idempotent on a second run.
2. Sign in as master admin, open Billing & Catalog → Coupons, create a percent coupon. Confirm: the button shows elapsed progress, the coupon appears in the list immediately with its Stripe coupon and promotion ids, and the badge reads Synced.
3. Repeat with Stripe unavailable (disable the key in staging): confirm the badge reads Pending Stripe sync, the row is present, and Retry sync completes it.
4. In Stripe test mode, redeem the promotion code on a test subscription and confirm the discount.
5. Confirm no duplicate coupon or promotion code exists in Stripe after steps 2–4.

## 10. Remaining blockers

- No `DATABASE_URL`: migrations, persistence and the duplicate-code constraint cannot be verified here.
- No Stripe test key: provider behaviour, idempotency replay and redemption are unproven.
- No deployed build: production still runs an older commit (audit finding SEC-01).
- The platform-wide billing consolidation in the second brief is **not done**. See §11.

## 11. Platform-wide billing consolidation — honest status

The second brief asks for one authoritative billing catalog across plans, add-ons, seats, entitlements, coupons, checkout, Financial Intelligence and Master Admin. That is a multi-week migration across 163 API routes, seven pricing/entitlement modules and the v3/v4 split. It was **not** performed in this change, and I will not claim it was.

Concrete state after this work:

- Coupons still target the v3 and v4 Stripe product families (`V3_PRODUCTS` / `V4_PRODUCTS` in `billing-coupons.ts`); this change did not unify them.
- Admin plan pricing still writes v3 monthly prices while v4 display and checkout read code constants (audit finding BILL-01). Unchanged.
- Add-ons still carry their own `available` gate (`ADDON_BILLING_VALIDATED`). Unchanged.
- Financial Intelligence still reads its own revenue path. Unchanged.

The safe order for that work, given that no database or Stripe test environment is available here: inventory the seven pricing modules and their readers, freeze new writes to the v3 publisher, introduce one catalog service with a versioned `published` state, move v4 display and checkout onto it behind a flag, then migrate add-ons and coupons, and only then retire the v3 publisher. Each step needs a staging database and Stripe test mode, which this environment does not have.
