# ZENVIO_TEST_COVERAGE_REPORT

**Audit date:** 2026-12-06
**Repository:** tylperry1/Zenvio @ `03be42e`
**Method:** Inspected the test runner configuration, every test filename, the CI workflow, and the test
bodies' assertions. Ran `npm test` (650 tests) and the compiler/build checks. Did **not** run integration
or browser suites (they require Postgres/Playwright fixtures and were not executed in this environment).

---

## 1. What actually runs

`package.json` defines:

```
"test": "node --test tests/*.test.mjs"
```

That glob is **top-level only** and only matches `*.test.mjs`.

| Suite class | Files | Run by `npm test`? | Requires |
|---|---|---|---|
| Unit/contract tests (`tests/*.test.mjs`) | **91** | **Yes** | Node only; many use fakes/`vm` module loading |
| Integration (`tests/*.integration.mjs`) | 17 | **No** | Postgres (`TEST_DATABASE_URL`), often a running app |
| Browser (`tests/*.browser.mjs`) | 4 | **No** | Postgres + Playwright Chromium + running app |
| Helper | 1 (`tests/support/mock-anthropic.mjs`) | n/a | local mock server |

Result of `npm test` in this environment:

```
ℹ tests 650
ℹ pass 650
ℹ fail 0
ℹ skipped 0
ℹ duration_ms 42324.675141
```

`npm run typecheck` exits 0. `npx next build` exits 0 (compiled in 3.3 min).

**Important nuance:** the integration/browser suites are not orphaned. `.github/workflows/upgrade-validation.yml`
runs `npm test`, then `upgrade-migrations`, `gelato`, `backup-restore`, `launch`, `upgrade`, `release`,
`release.browser`, `upgrade.browser`, `experience.integration`, `experience.browser`, `qa.browser`,
`staff-access`, and `smart-cards` against a Postgres 16 service container and an isolated app on port 3100.
That workflow exists and is well constructed, but:
- it was **not executed as part of this audit** (no CI credentials/DB here), and
- `npm test` alone — the command a developer or reviewer is told to run — exercises none of it.

---

## 2. Test content: assertions vs. behaviour

Counting `test(` calls in the 91 top-level files: 668 occurrences; 650 tests reported (subtests/conditionals
account for the difference). There are 10 `skip`-like occurrences; all inspected ones are ordinary words
("skipped", "skipWaiting") rather than disabled tests.

A significant share of the "security" tests are **source-text assertions**, not executions:

- `tests/smart-cards.test.mjs:70` — `assert.match(api, /WHERE id=\$1 AND user_id=\$2/)`
- `tests/nfc-studio-guards.test.mjs:56-57` — regex over route source to prove `AND user_id` exists
- `tests/messaging-inbox-auth.test.mjs:46,129,139` — regex over SQL strings and role logic
- `tests/market-guest-mail.test.mjs:47-51` — regex over query text
- `tests/integration-contracts.test.mjs` — loads `src/lib/integration-contracts.ts` and asserts on
  documentation prose, not on the integrations

This is useful as a regression tripwire (it catches a deleted `user_id` predicate) but it is **not**
behavioural tenant-isolation testing: a query can match the regex and still be wrong (wrong parameter,
wrong scope, bypassed elsewhere). Behavioural cross-tenant checks exist mainly in integration suites
(`launch.integration.mjs`, `smart-cards.integration.mjs`, `envelopes.integration.mjs`,
`support.integration.mjs`, `experience.integration.mjs`) which `npm test` does not run.

Conversely, some tests do exercise real logic with fakes: `tests/launch-providers.test.mjs:30` builds a fake
DB and asserts cross-tenant balance rejection; `tests/admin-access.test.mjs`, `tests/billing-webhook.test.mjs`,
`tests/document-signing.test.mjs`, `tests/team-permissions.test.mjs` exercise pure authorization/policy logic.

---

## 3. Coverage mapped to critical paths

| Critical path | Top-level files | Behavioural depth | Gap |
|---|---|---|---|
| Authentication (signup/login/reset/verify/session) | 27 mention auth | Mostly route-source assertions + pure helpers; no real cookie/session flow | No E2E auth test in `npm test`; account flows live in `accounts.integration.mjs` (not run) |
| Authorization / admin roles | 32 | `admin-access.test.mjs`, `team-permissions.test.mjs` are real unit tests; many console/nav tests are textual | No role-matrix test hitting every admin route |
| Tenant isolation | 6 mention tenant | Source-regex guards + fake-DB unit tests | **No two-tenant database test in `npm test`**; cross-tenant behavioural coverage only in integration files |
| Booking / scheduling | 34 | Strong: availability rules, timezones, conflicts, protection, edits, waitlists, manual appointments | Concurrency (double-booking under parallel requests) only via integration/DB |
| Billing / Stripe | 31 | Strong unit coverage of catalog, coupons, webhooks, hardening, release gates, financial math | No live/test-mode Stripe call; signature tests use constructed payloads |
| Webhooks | 13 | Signature/dedupe/terminal-state logic covered | Provider replay against real endpoint not run |
| Documents/envelopes | 13 | Consent, hashing, sequencing, usage billing covered | Immutability/signing race only in `documents.integration.mjs` |
| Marketplace | 8 | Cart/pricing/guest mail/Gelato unit coverage | Full checkout/refund only in `marketplace.integration.mjs` |
| Portal / client links | 9 | Token scoping assertions | Token expiry/reuse behavioural test not in `npm test` |
| Privacy/export/deletion | limited | `account-data` logic exercised indirectly | No end-to-end deletion/export test in `npm test` |
| Accessibility / responsive | 0 unit | — | Only `experience.browser.mjs` / `qa.browser.mjs`, at 2 viewports |

**Coverage percentage: not computed.** No coverage tool (`c8`, `nyc`, `--experimental-test-coverage`) is
configured, and no report exists in the repo. Any percentage quoted elsewhere would be unsupported.

---

## 4. Findings

### TEST-01 — `npm test` excludes all behavioural integration and browser coverage
- **Severity:** MEDIUM (Impact: Medium; Likelihood: Medium)
- **Category:** Test coverage / release gate
- **Evidence:** `package.json:8` glob `tests/*.test.mjs`; 17 `*.integration.mjs` + 4 `*.browser.mjs` exist
  and are only invoked explicitly by `.github/workflows/upgrade-validation.yml`.
- **Impact:** A developer or reviewer running the documented command sees "650 passing" and can reasonably
  believe booking races, cross-tenant access, migrations, and browser flows were tested. They were not.
- **Correction:** Add a `test:integration`/`test:e2e` script and a `test:all` that chains them; state the
  split in README/CI badge. Keep CI as the gate.
- **Verification:** Confirmed (config + file inventory). CI execution **not observed**.
- **Remediation:** Open.

### TEST-02 — No coverage instrumentation or thresholds
- **Severity:** MEDIUM
- **Category:** Test quality
- **Evidence:** No coverage dependency or script; no `coverage/` artifact; `node --test` supports
  `--experimental-test-coverage` but it is unused.
- **Impact:** Critical modules can lose tests silently; there is no objective measure of which of the 163
  routes or 214 tables are exercised.
- **Correction:** Enable `node --test --experimental-test-coverage`, publish per-file coverage, and set a
  floor for `src/lib` security modules. Prioritise auth, authz, booking, billing, webhooks, tenant scope.
- **Verification:** Confirmed static. **Remediation:** Open.

### TEST-03 — Tenant isolation is asserted textually, not behaviourally, in the default suite
- **Severity:** MEDIUM (Impact: High if a real isolation bug ships; Likelihood: Low–Medium)
- **Category:** Security test gap
- **Evidence:** See §2; e.g. `tests/smart-cards.test.mjs:70`, `tests/nfc-studio-guards.test.mjs:56-57`.
  Only `tests/launch-providers.test.mjs:30` uses a fake DB to reject a cross-tenant ledger entry.
- **Impact:** The regex guard proves a string exists, not that a foreign ID is rejected. Combined with
  DB-01 (owner-level DB access), isolation depends on untested predicates.
- **Correction:** Add a two-tenant integration fixture that, for each high-risk resource (bookings,
  clients, invoices, documents, messages, profiles, analytics), requests tenant B's object as tenant A and
  asserts 404/403/empty. Run it in CI.
- **Verification:** Confirmed static. **Remediation:** Open.

### TEST-04 — Authentication flows lack an end-to-end test in the default suite
- **Severity:** MEDIUM
- **Category:** Security test gap
- **Evidence:** No top-level test performs sign-up → verify → sign-in → reset → sign-out with real cookies.
  The auth tests inspect route source and Better Auth configuration; `accounts.integration.mjs` is not run
  by `npm test`.
- **Impact:** Session cookie flags, fixation, logout invalidation, reset-token reuse, and enumeration
  behaviour are unverified by the default command.
- **Correction:** Add an integration test against the isolated app/DB asserting HttpOnly/Secure/SameSite
  cookies, session invalidation on logout and password reset, and identical responses for
  unknown-vs-known email on reset.
- **Verification:** Confirmed static; behaviour **not tested**. **Remediation:** Open.

### TEST-05 — Browser coverage uses two viewports, not the audit's device matrix
- **Severity:** LOW
- **Category:** Mobile/accessibility coverage
- **Evidence:** `tests/experience.browser.mjs:16-19` tests desktop 1366×900 and mobile 390×844 only;
  `tests/qa.browser.mjs`/`release.browser.mjs` add flow checks but not the 320/360/375/430/768/1024/1440
  matrix, and no screen-reader or automated axe pass is present.
- **Impact:** Small-phone overflow (320 px), tablet layout, and WCAG regressions can ship unnoticed.
- **Correction:** Parameterise the viewport list; add `@axe-core/playwright` for critical pages.
- **Verification:** Confirmed static; not run. **Remediation:** Open.

### TEST-06 — CI workflow is comprehensive but unverified in this audit
- **Severity:** LOW
- **Category:** CI / evidence
- **Evidence:** `.github/workflows/upgrade-validation.yml` provisions Postgres 16, runs `npm audit
  --audit-level=high`, `npm test`, migrations upgrade, build, typecheck, and 12 integration/browser suites.
- **Impact:** The strongest evidence of release quality is a workflow whose last run status was not
  available here. A green local `npm test` is not a substitute.
- **Correction:** Require the workflow on `main` (branch protection) and publish its status; attach the
  run URL to release notes.
- **Verification:** Static review only. **Remediation:** Owner action.

---

## 5. Not verified

- Execution of the 17 integration and 4 browser suites (no DB, no Playwright fixture server, no CI access).
- Coverage percentages (not instrumented).
- Flaky-test rate, test duration under CI, parallel safety.
- Production smoke tests, load tests, chaos/failure injection, real provider sandboxes.
- Two-tenant behaviour against a live database.

**Verdict for this domain:** The unit suite is broad and genuinely passing (650/650), and a credible
integration/browser pipeline exists in CI. The gap is evidentiary: the default command excludes the
behavioural suites, coverage is unmeasured, and tenant isolation is guarded by string matching rather than
two-tenant assertions. These are release-gate weaknesses, not proof of broken functionality.
