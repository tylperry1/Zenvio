# ZENVIO_CODE_REVIEW_REPORT

**Audit date:** 2026-12-06
**Repository:** tylperry1/Zenvio @ `03be42e`
**Scope:** Architecture, module organization, data access, error handling, type safety, dead code,
duplication, concurrency, query efficiency, and maintainability across `src/` (359 `.ts`, 269 `.tsx`).
**Method:** Static review plus compiler diagnostics (`tsc --noEmit --noUnusedLocals`), targeted code
search, and reading the highest-risk modules (data layer, booking, documents, webhooks, messaging).
No runtime profiling, no live DB, no code changes.

---

## 1. Executive summary

The codebase is a single Next.js App Router application with a coherent pattern: route handlers validate
input with helpers in `src/lib/server.ts`, authorize with `session()`/`adminSession()`, and query Postgres
with parameterized SQL. The security-sensitive primitives are centralized and generally well built
(constant-time comparisons, HMAC verification, advisory locks, transactional booking, upload
re-encoding). TypeScript compiles cleanly with the project's own config, the production build passes, and
no `console.log` remains in `src/`.

The main quality debt is **breadth without consolidation**: 163 API routes and 214 tables have produced
parallel implementations (two messaging stores, multiple pricing/entitlement layers, several
admin surfaces), 26 unused symbols, 117 explicit `any`s, and 20 empty `catch` blocks. None of these is a
confirmed vulnerability, but the empty catches and the owner-level database access (DB-01) combine to make
failures quiet in exactly the areas where they matter: payments, delivery, and reconciliation.

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 2 |
| Low | 6 |
| Informational | 2 |

---

## 2. Architecture as found

- **Routing:** App Router; 77 page routes, 163 route handlers. Public marketing, public booking/profile
  (`/book/[host]`, `/p/[slug]`, `/portal/[token]`), authenticated workspace (`/app/*`), platform console
  (`/admin/*`), and webhook/token endpoints share one deployment.
- **Authorization:** `session()` and `adminSession(permission)` (`src/lib/server.ts:46`, `src/lib/admin.ts:53`)
  resolve identity and role from the database on every request; `adminSession` re-reads
  `current_platform_role` / `current_staff_access` rather than trusting a token claim.
- **Data access:** Two layers. `src/lib/postgres-backend.ts` is a whitelisted mini query builder that sets
  `zenvio.user_id` and `SET LOCAL ROLE authenticated` for legacy table/RPC calls. Most newer code imports
  `getPool()` directly and writes explicit SQL with `user_id = $n` predicates.
- **Validation:** `body()` enforces JSON, 16 KB cap, object shape; `string/email/password/uuid/integer`
  validate types and bounds; most routes reject non-JSON with 415.
- **Concurrency:** booking uses `pg_advisory_xact_lock` by host (`src/lib/booking-actions.ts:30`) plus the
  exclusion constraint; document signing uses row locks (`src/lib/document-signing.ts`); marketplace
  checkout locks product rows; webhook handlers record provider event IDs for dedupe.
- **Background work:** an outbox/delivery queue (`private.delivery_jobs`, `email_outbox`, `sms_outbox`),
  GitHub-OIDC-authenticated `/api/jobs`, and a daily Google Calendar retry cron.
- **UI:** a large shared component layer; several components exceed 1,000 lines
  (`inbox-center.tsx`, `platform-support.tsx`, `workspace.tsx`), mixing data fetching, state, and markup.

Build profile (from `npx next build`): shared First Load JS **103 kB**; most pages 103–133 kB; largest
`/portal/[token]` at 133 kB. No route exceeded ~140 kB first load in the build summary.

---

## 3. Findings

### CODE-01 — Payment/reconciliation failures are silently swallowed
- **Severity:** MEDIUM (Impact: Medium; Likelihood: Medium)
- **Category:** Error handling / observability
- **Evidence:**
  - `src/app/api/portal/[token]/route.ts` GET: `await syncPaymentRequests(s.userId).catch(() => {});`
    — a Stripe reconciliation failure is invisible to the client and the server log.
  - `src/lib/transactional-email.ts:43,53,62,96` — four empty `catch {}` blocks around delivery paths.
  - 20 empty catch blocks across `src/` (`grep -rnE 'catch *\{ *\}'`), including inbox media handling and
    support session storage.
  - Total catch occurrences: 1,059; only `console.error` in `failure()` logs the error name, without
    context (`src/lib/server.ts:126`).
- **Reproduction:** Static. Force `syncPaymentRequests` to throw (e.g. Stripe 500); the portal still
  returns 200 with stale payment data and no log entry.
- **Actual vs expected:** Actual: failure degrades silently. Expected: best-effort sync may continue, but
  the failure should be logged with a correlation ID and surfaced in admin health/alerts.
- **Impact:** Stale balances/paid state can persist after a provider outage; operators cannot see it.
- **Correction:** Replace empty catches on financial/delivery paths with structured logging and a
  `private.operation_log`/alert entry; keep empty catches only for genuinely optional UI storage.
- **Verification:** Confirmed static; runtime not tested. **Remediation:** Open.

### CODE-02 — Sequential awaits inside loops create avoidable latency (N+1 style)
- **Severity:** MEDIUM (Impact: Medium at scale; Likelihood: Medium)
- **Category:** Performance / query efficiency
- **Evidence:**
  - `src/lib/launch/classes.ts:164-165` — iterates confirmed registrations and `await`s
    `cancelRegistration(db, r)` per row inside one transaction.
  - `src/lib/google-calendar.ts:751` — `await googleRequest(...)` per event while reconciling; remote
    latency multiplies with calendar size.
  - `src/lib/admin-billing.ts:176` — `await stripe.prices.create(...)` inside a provisioning loop;
    acceptable for admin-only setup, but slow and partially applied on failure.
- **Impact:** Class cancellation and calendar sync slow linearly with row count and hold transactions or
  request slots open; at 200 registrations the request can exceed the platform timeout.
- **Correction:** Batch with `UPDATE ... WHERE id = ANY($1)`, `Promise.all` with bounded concurrency for
  remote calls, and a single Stripe call where the API supports it.
- **Verification:** Confirmed static; no load test performed. **Remediation:** Open.

### CODE-03 — Unreferenced API route `/api/catalog` contradicts the documented surface
- **Severity:** LOW
- **Category:** Dead code / documentation drift
- **Evidence:** `src/app/api/catalog/route.ts` is a 7-line GET returning `currentCatalog()`; no `src` or
  test code references `/api/catalog`. `docs/security/surface.md:29` states it returns 404 live and is
  "not in the deployed build"; `internal/comms-platform-route-inventory.md:122` still lists it; production
  probe returned 404. It is still compiled by `next build` from this commit.
- **Impact:** An undocumented, unauthenticated endpoint that publishes pricing data can reappear on the
  next deployment; documentation and code disagree.
- **Correction:** Decide explicitly: delete the route, or document it as public and test it. Update the
  inventory either way.
- **Verification:** Confirmed (source + anonymous production request). **Remediation:** Open.

### CODE-04 — Dead component and dead documentation module
- **Severity:** LOW
- **Category:** Dead code
- **Evidence:** `src/components/capability-grid.tsx` has no imports anywhere in `src/`.
  `src/lib/integration-contracts.ts` is referenced only by `tests/integration-contracts.test.mjs`, which
  asserts on its own text — a documentation artifact maintained as code with no runtime consumer.
- **Impact:** More surface to keep in sync; the contract test can pass while the real integrations drift.
- **Correction:** Delete `capability-grid.tsx`; move contract text to `docs/` or assert it against the
  actual route modules.
- **Verification:** Confirmed static. **Remediation:** Open.

### CODE-05 — 26 unused symbols make `--noUnusedLocals` fail
- **Severity:** LOW
- **Category:** Maintainability / type hygiene
- **Evidence:** `npx tsc --noEmit --noUnusedLocals` exits 2 with 26 diagnostics, including:
  `admin/pricing/route.ts:9` (five unused offer imports), `admin/platform-social/route.ts:10` (`ApiError`),
  `admin-center.tsx:5` (`Logo`), `workspace.tsx:25-26,34,305`, `platform-settings.ts:1` (all imports
  unused), `support-ops.ts:10`, `entitlements.ts:7`, `launch/customer-commerce.ts:164`.
- **Impact:** Imports that no longer do anything obscure real dependencies; CI does not currently gate on
  this rule, so the set will grow.
- **Correction:** Remove the 26 symbols, then add `noUnusedLocals` to the typecheck script (or a separate
  lint job) so they cannot accumulate.
- **Verification:** Confirmed (compiler output). **Remediation:** Open.

### CODE-06 — Pervasive `any` weakens the type boundary at integration edges
- **Severity:** LOW
- **Category:** Type safety
- **Evidence:** 117 `: any` occurrences; highest density `client-center.tsx` (25), `calendar-center.tsx`
  (8), `gelato/core.ts` (7), `personalization.ts` (5), `document-delivery.ts` (4). One
  `@ts-expect-error`/`@ts-ignore` exists.
- **Impact:** Provider payloads and API responses are not checked at compile time; a renamed field becomes
  a runtime `undefined` rather than a type error.
- **Correction:** Type the highest-traffic boundaries first (Stripe webhook objects, messaging providers,
  client-center API payloads); leave internal escape hatches where justified.
- **Verification:** Confirmed static. **Remediation:** Open.

### CODE-07 — Very large client components concentrate state and side effects
- **Severity:** LOW
- **Category:** Maintainability / rendering
- **Evidence:** `src/components/inbox-center.tsx` (~1,300+ lines with four empty catches),
  `platform-support.tsx` (~720+ lines, direct `sessionStorage` in effects), `workspace.tsx`,
  `client-center.tsx` (25 `any`s). These mix fetching, polling, optimistic state, and markup.
- **Impact:** Hard to test in isolation; re-render and stale-closure bugs are easy to introduce; the lack
  of component tests means regressions surface only in browser suites.
- **Correction:** Extract data hooks and presentational subcomponents; add component-level tests for the
  inbox/support state machines.
- **Verification:** Confirmed static. **Remediation:** Open.

### CODE-08 — Duplicate business logic across pricing/entitlement layers
- **Severity:** LOW
- **Category:** Duplication
- **Evidence:** Pricing appears in `billing-catalog.ts`, `pricing-v4-catalog.mjs`,
  `subscription-offers.mjs`, `platform-settings.ts` (`pricing()`), `entitlement-policy.ts`,
  `entitlements.ts`, and `pricing-sync.ts`. `admin/pricing/route.ts` separately imports catalog, offer
  constants, `planLimits`, and `billingReadiness`.
- **Impact:** A price or allowance change must be made in several places; the repo already carries both v3
  and v4 paths. `src/lib/billing-catalog.ts` had no literal `9.99`/`19.99` matches, so the canonical
  numbers live elsewhere — easy to miss during an audit.
- **Correction:** Establish one catalog module as the source of truth and make the others derive from it;
  add a test asserting displayed price == checkout price == DB mapping for each plan/period.
- **Verification:** Confirmed static (import graph); no price mismatch demonstrated.
- **Remediation:** Open.

### CODE-09 — Two messaging models with similar names
- **Severity:** INFORMATIONAL
- **Category:** Duplication / naming
- **Evidence:** Provider ledger `private.messaging_threads`/`message_records` (`/api/messages`,
  Twilio/Telnyx routes) vs. CRM Inbox `private.message_threads`/`thread_messages` (`src/lib/messaging.ts`).
  The split is documented in comments at `src/lib/messaging.ts:10-11`.
- **Impact:** Onboarding cost and risk of writing to the wrong store; SMS outbox code touches both.
- **Correction:** Rename one family (e.g. `provider_threads`) in a future migration, or add an explicit
  ADR and cross-store tests.
- **Verification:** Confirmed static. **Remediation:** N/A.

### CODE-10 — Repository hygiene around build artifacts and nested worktrees
- **Severity:** INFORMATIONAL
- **Category:** Maintainability
- **Evidence:** `.audit-main/` is a detached 19 MB worktree, `.dev.log` is tracked/untracked cruft,
  `scripts/*.html` holds preview snapshots, `supabase/migrations/` is legacy SQL superseded by
  `postgres/migrations/`, and the repo root carries nine overlapping audit/launch markdown reports.
- **Impact:** Slower clones and searches; ambiguous source of truth for new contributors and auditors.
- **Correction:** Remove the worktree/log/preview files, archive or delete the Supabase directory, and
  consolidate reports under `docs/audits/`.
- **Verification:** Confirmed static. **Remediation:** Open.

---

## 4. Security-sensitive code that passed review

| Area | Evidence | Result |
|---|---|---|
| Request body limits | `src/lib/server.ts:73-112` (16 KB, stream-counted, not just Content-Length) | Pass (static) |
| Origin checks | `sameOrigin` / `sameOriginBrowser` (`server.ts:51-70`); portal/marketplace mutations use them | Pass, with support routes relying on `lib/support.ts` (security audit owns the verdict) |
| SQL parameterization | All reviewed queries bind values; dynamic fragments are whitelisted columns/fixed expressions (`postgres-backend.ts:154-235`) | Pass |
| XSS sinks | 5 `dangerouslySetInnerHTML`; four are QR SVG generated by `qrcode` from app-controlled URLs, one is the static theme boot script | Pass (no user HTML sink found) |
| Upload handling | `src/lib/uploads.ts` size cap, content sniff, sharp re-encode, `attachment` disposition + sandbox CSP | Pass (static) |
| Webhook verification | `constructEvent` in billing/marketplace/growth/appointment webhooks; HMAC for Daily; GitHub OIDC for jobs | Pass (static) |
| Booking race | advisory lock + exclusion constraint + SECURITY DEFINER reservation | Pass (static) |
| Session revocation | `revokeSessionsOnPasswordReset`, per-request role lookup, deactivated-user checks in `session()` and session hook | Pass (static) |

---

## 5. Not verified

- Runtime behaviour under concurrency/load (no DB, no load test).
- React render performance, memory leaks, hydration errors (no browser session in this sub-audit).
- Whether every one of the 163 routes uses the approved auth/origin pattern (security audit covers the
  route matrix; this report sampled the highest-risk modules).
- Actual N+1 impact on production query plans.

**Verdict for this domain:** Maintainable and security-conscious at the core, with real but non-critical
debt: silent catches on money paths, sequential loops, dead/unreferenced code, and duplicated pricing
sources. None blocks release by itself; CODE-01 and CODE-02 should be fixed before scale.
