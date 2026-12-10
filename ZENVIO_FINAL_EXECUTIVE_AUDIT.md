# ZENVIO 2.0 — FINAL INDEPENDENT EXECUTIVE AUDIT

**Product:** Zenvio
**Production:** https://gozenvio.com
**Repository:** tylperry1/Zenvio
**Audited commit:** `03be42e` (branch `freebuff/7b634b9f79b7a73c242fdc3a`)
**Audit date:** 2026-12-06
**Audit type:** Independent, read-only security / code / functional / operational audit
**Production deployment:** NOT AUTHORIZED — no deployment, migration, configuration change, account creation, charge, message or customer-record change was made.

---

## 1. Verdict

> ## CONDITIONAL GO — limited free-tier release only.
>
> No Critical or High-severity vulnerability was confirmed. No cross-tenant data leak, authentication bypass, privilege escalation, injection route or exposed secret was found in the reviewed code or in anonymous production probing.
>
> Release is conditional on: (1) deploying the audited commit so the committed CSP/health fixes are actually live, (2) fixing the confirmed Medium defects below, (3) producing the missing runtime evidence (tenant isolation against a real database, backup/PITR evidence, authenticated workflow execution) before enabling paid or regulated features.
>
> **Unrestricted release: NO-GO.** **Paid enrollment: NO-GO.** **Marketplace checkout: NO-GO.** **SMS marketing: NO-GO.** **Advertising monetization: NO-GO (no implemented advertising product).** **Video billing: NO-GO.**

Paid subscription enrollment, marketplace checkout, SMS marketing and video billing must remain disabled. They are independently gated in code and none has the acceptance evidence required to open.

---

## 2. Scope and method

### Reviewed
- 163 API route files, 77 page routes, 269 TSX and 359 TS files.
- Authentication, authorization, tenant isolation, API surface, uploads, webhooks, secrets, CSP/headers.
- 109 Postgres migrations, schema constraints, RLS posture, migration runner.
- Billing catalog, Stripe webhooks, entitlements, seats, coupons, refunds, admin pricing.
- Integrations: Stripe (billing, marketplace, growth, appointment payments), Resend, Twilio, Telnyx, Google/Microsoft Calendar, Gelato, Daily, web push, Smarty.
- Analytics/attribution integrity, performance indicators, PWA, mobile/responsive CSS, accessibility semantics, privacy/legal implementation, infrastructure/deployment, tests and CI.
- Anonymous, rate-limited, read-only production probes (status codes, headers, public HTML, health, robots/sitemap/manifest).

### Not reviewed or not executable in this environment
- No `DATABASE_URL`, `BETTER_AUTH_SECRET`, provider keys, Stripe test keys or Vercel/Neon control-plane access.
- No account was created, no sign-in was performed, no authenticated workflow was executed.
- No database, migration, RLS grant, backup/restore or query plan was run.
- No Stripe test-mode checkout, webhook replay, provider callback, email/SMS delivery or calendar sync was exercised.
- No load test, penetration test, payload fuzzing, device test, screen-reader test, install/offline/push test or Lighthouse/Core Web Vitals field measurement.
- Production was probed anonymously only; no intrusive or destructive request was sent.

**Independence:** prior QA/launch/security reports in the repository were treated as claims, not evidence. Findings below come from source inspection, the build/test run, dependency scanning and the anonymous probes described in the domain reports. No prior checklist was copied forward.

---

## 3. Overall platform health

**Strengths (verified):**
- Server-side authentication is enforced consistently; sampled private APIs return `401` unauthenticated, and admin access resolves roles from the database on every request rather than trusting a client role.
- The API data adapter sets `zenvio.user_id` and switches Postgres role per transaction, and reviewed routes filter by `user_id`; no obvious unscoped tenant read was found in static review.
- Mutations use same-origin checks, JSON-only bodies, a 16 KB cap and shared validators; uploads cap size, sniff content, re-encode images and force attachment download.
- Stripe webhooks verify signatures and claim events for dedupe; Daily uses HMAC; scheduled jobs verify GitHub OIDC issuer/audience/repository claims and RS256 signatures.
- Provider credentials are AES-256-GCM encrypted at rest; no tracked `.env`, live key or credential was found.
- `npm test` 650/650, typecheck clean, production build clean, `npm audit` 1 low and no high/critical.
- Code is generally defensive: fail-closed feature gates, bounded retries, encrypted tokens, hashed rate-limit keys, password minimum 12.

**Weaknesses:**
- Most tenant isolation is application-enforced only: the main pool runs as table owner, RLS is enabled on a subset of tables and nothing is `FORCE ROW LEVEL SECURITY`.
- **Production is not running the audited code.** `/app` still serves `script-src 'unsafe-inline'` without a nonce and the headers omit `object-src 'none'`; `/api/health` still exposes version/account state. The P1 CSP and health fixes are committed but not deployed.
- Release assurance is thin where it matters: `npm test` excludes every integration and browser suite, tenant isolation is asserted by source-regex tests, and no default-suite test performs a real signup/login/session flow.
- Operational readiness is incomplete: no APM/uptime alerting, no verified backup/PITR evidence, forward-only migrations executed during build, and a marketing page served `private, no-store` with no CDN caching.
- Several confirmed usability/functional defects (dead admin alert links, soft-404 status codes, v3/v4 admin pricing disconnect, iOS 12 px input zoom, contrast 4.44:1).

---

## 4. Findings by severity

Domain registers contain **159 rows**. Nineteen are cross-domain restatements of the same root issue (RLS ×4, deployment drift ×6, catalog route ×3, N+1 ×2, build-time migration ×2, health disclosure ×2, soft-404 ×2, CAPTCHA ×2, export limits ×2, headers ×2, Node version ×2, marketplace gate ×2, verification policy ×2), leaving **140 distinct findings**.

| Severity | Distinct | Register rows | Meaning |
|---|---:|---:|---|
| **CRITICAL** | **0** | 0 | No confirmed exploitable takeover, cross-tenant leak, auth bypass or payment-integrity break |
| **HIGH** | **0** | 0 | No confirmed significant security or workflow blocker |
| **MEDIUM** | **25** | 30 | Real defects/hardening gaps requiring action before unrestricted release |
| **LOW** | **53** | 65 | Functional, UX, performance, documentation and defense-in-depth issues |
| **INFORMATIONAL** | **62** | 64 | Observations, positive controls, recommendations |
| **Total distinct** | **140** | **159** | — |

No finding was assigned Critical or High because none had demonstrated exploitability or a confirmed data/flow break. The absence of High findings is **not** proof of absence: tenant isolation, session handling, provider callbacks and authenticated workflows were not dynamically tested.

---

## 5. Confirmed Medium findings (deduplicated)

| ID | Category | Component | Finding | Evidence | Impact | Correction | Verified | Remediation |
|---|---|---|---|---|---|---|---|---|
| SEC-01 / INFRA-01 | Deployment | `/app`, `/admin`, `/api/health` | Production runs an older build than audited HEAD | Live CSP has `unsafe-inline`, no nonce; health returns version/account state; `/api/catalog` 404 though present in HEAD | Committed hardening not protecting users; parity unknown | Deploy audited commit; assert build SHA + headers in post-deploy check | Confirmed (live) | Open |
| SEC-02 | Auth | Platform admin | No MFA on master admin | `src/lib/auth.ts`, admin console | One password controls all tenants and billing | TOTP/WebAuthn for platform roles; step-up for destructive actions | Confirmed (code) | Open |
| SEC-03 / TEN-01 / DB-01 | Tenant isolation | DB pool + migrations | RLS not FORCEd; policies on only 5 public tables; pool runs as owner | `src/lib/db.ts`, `postgres-backend.ts`, `grep` of migrations | A single missing `user_id` predicate becomes a cross-tenant leak; no DB backstop | Non-owner runtime role, RLS + policies on tenant tables, FORCE RLS, two-tenant tests | Confirmed (static); runtime not tested | Open |
| DB-04 / INFRA-05 | Release safety | `scripts/migrate.mjs`, build | Forward-only migrations run automatically during build; no lock/statement timeout, no rollback | `package.json` build, migrate script | Concurrent/blocked DDL during deploy; recovery relies on restore | Dedicated migration job, `lock_timeout`, rehearsed rollback/restore | Confirmed (static) | Open |
| CODE-01 | Error handling | Portal/payments/email | Financial and delivery failures swallowed (`syncPaymentRequests(...).catch(()=>{})`, 20 empty catches) | `src/app/api/portal/[token]/route.ts`, `src/lib/transactional-email.ts` | Stale payment state and undelivered mail with no signal | Structured error logging, alerting, owner-visible delivery failures | Confirmed (static) | Open |
| CODE-02 / PERF-02 | Performance | API/data layer | Sequential awaits / probable N+1 in hot paths | `classes.ts:164`, `google-calendar.ts:751`, `admin-billing.ts:176`; ~83 await-in-loop sites | Latency grows with row count; pool (max 5) saturation | Measure query counts, batch/`Promise.all` bounded, add indexes | Probable (static) | Open |
| TEST-01 | Release gate | `package.json` test | Default suite excludes 15 integration + 5 browser suites | `tests/*.test.mjs` only | No DB/tenant/provider evidence in the gate that runs on every change | `test:all`, CI service DB, required checks | Confirmed (static); CI status unverified | Open |
| TEST-02 | Test quality | repo | No coverage instrumentation or thresholds | No coverage script/threshold | High-risk paths can regress silently | `--experimental-test-coverage`, floors for critical modules | Confirmed (static) | Open |
| TEST-03 | Security tests | tenant isolation | Isolation asserted by regex over SQL, not two-tenant behavior | `tests/*.test.mjs` | A missing tenant filter may still pass | Two-tenant integration matrix per sensitive endpoint | Confirmed (static) | Open |
| TEST-04 | Security tests | auth | No real signup/login/reset/session E2E in default suite | tests | Cookie flags, fixation, replay, logout not covered | Auth integration test with real cookies and session invalidation | Confirmed (static) | Open |
| BILL-01 | Billing control | Admin pricing → `/pricing` → v4 enroll | Admin "site-wide" publisher writes v3 monthly prices; v4 display/checkout use code constants + fixed Stripe mappings | `billing-catalog.ts`, `admin-billing.ts`, v4 catalog | Admin price changes do not affect what v4 customers see or pay | Single published catalog for display + checkout, or label admin screen v3-only | Confirmed (static) | Open |
| AN-01 | Analytics integrity | marketing visits / profile views | No bot/crawler filtering; gross views feed conversion denominators | `recordProfileView`, `/api/marketing/visit` | Conversion rates can be deflated; reports overstate traffic | Classify bots, exclude from conversion, label gross views | Confirmed (static) | Open |
| ROUTE-01 | Broken link | `/admin/connections`, `/admin/pricing` | Financial Intelligence alert links target routes that do not exist | `src/lib/financial-intelligence.ts:193,746,769` | Incident remediation dead-ends for admins | Point to `/app/connections` and `/admin/billing`; add route-existence test | Confirmed (static) | Open |
| PERF-01 | Front-end perf | `/admin/operations`, `/app/documents`, `/app/clients`, `/app/inbox` | Route JS 144–179 kB vs 103 kB shared baseline | `artifacts/audit/build.log` | Slower TTI, especially mobile | Lazy-load heavy panels; bundle analysis; re-measure | Confirmed (build) | Open |
| PERF-03 | Runtime perf | app shell, support, portal | 5–8 s polling layered on SSE | component inspection | Wasted requests/battery; server load | Prefer SSE, backoff, longer fallback | Confirmed (source) | Open |
| MOB-01 | Mobile UX | workspace/booking/timezone inputs | Inputs render at 12 px | `globals.css:1902,1608,1749,862` | iOS Safari focus zoom; layout jump | ≥16 px at mobile widths; never disable zoom | Confirmed (CSS); device not tested | Open |
| A11Y-01 | Accessibility | `--text-muted` | #687390 on #f6f8fc = 4.44:1 | Computed contrast | Normal text below WCAG AA 4.5:1 | Darken token; re-check dark theme | Confirmed (computed) | Open |
| PWA-01 | Branding/deploy | manifest, seasonal icons | Production serves Christmas icons; HEAD has no seasonal assets and only standard icons | Live manifest vs `src/app/manifest.ts` | Deploying HEAD silently drops seasonal branding and maskable icon | Restore assets/policy or remove seasonal from prod; deploy parity | Confirmed (source+live) | Open |
| LEGAL-01 | Privacy rights | Global Privacy Control | Policy says GPC is honored; no `Sec-GPC` handling | privacy page + code search | Privacy representation not implemented | Implement GPC or reword policy | Confirmed (static) | Open |
| LEGAL-02 | Disclosure | Subprocessors | Privacy list omits Telnyx, Daily, Smarty, Gelato; Microsoft stale | privacy page | Incomplete processor disclosure | Complete provider table + change notice | Confirmed (static) | Open |
| LEGAL-03 | Deletion | `/api/account`, `account-data.ts` | Self-service deletion blocked by broad ordinary-record flags | deletion code | Users are forced to support despite advertised self-service | Narrow blockers; delete/anonymize the rest; publish the list | Confirmed (static) | Open |
| LEGAL-04 | Contract | `/sign-up`, `/terms` | No terms version, acceptance record or change notice | signup/terms code | No provable assent to current terms | Versioned terms + acceptance records + notice | Confirmed (static) | Open |
| INFRA-02 | Caching/perf | `/` | Marketing HTML `private, no-store`, CDN MISS, TTFB 0.70 s | Live headers/timing | Every visitor pays origin render cost | Cacheable shell with `s-maxage`/SWR | Confirmed (live) | Open |
| INFRA-03 | Observability | health/errors | No APM/uptime; liveness only; errors log name only | `lib/server.ts`, `/api/health` | Failures invisible until users report them | Readiness check, structured logs, alerts | Confirmed (static) | Open |
| INFRA-04 | Backup/DR | Neon | No scheduled backup/PITR/restore evidence | repo/control-plane unavailable | Data-loss recovery unproven | Confirm PITR, schedule restore drills, document RPO/RTO | Unable to verify | Open |

---

## 6. Confirmed Low findings (summary; full evidence in domain reports)

- **Security/API:** deployed console CSP allows inline script; CAPTCHA unconfigured in production; per-IP 30/min auth ceiling can cause collateral lockouts behind NAT; 50k/5k row exports unthrottled; HSTS lacks `includeSubDomains`/`preload`, no COOP/CORP/`security.txt`; email verification skipped when mail is unconfigured; only 31/163 APIs throttled.
- **Billing:** runbook still advertises $29.99/$49.99 and "no annual price"; annual prices not editable/validated by admin publisher; pricing CTAs never deep-link plan; monthly price bounds permit inconsistent values; email-verification policy split between env and vault.
- **Integrations:** Twilio inbound signature URL falls back to request Host; growth webhook silently returns 200 for events without `event.account`.
- **Analytics:** UTC-only day buckets unlabeled; attribution is client-declared and spoofable.
- **Data/code:** 63 private tables are deny-all with no policies; duplicate migration numbers (034/037/095/096); MRR `numeric(18,4)` vs integer cents elsewhere; dead `/api/catalog`, `capability-grid.tsx`, `integration-contracts.ts`; 26 unused symbols; 117 `any`; oversized components; seven pricing/entitlement modules.
- **Routes/QA/UX:** soft-404s for unknown `/book`, `/p`, `/portal`, `/shop` slugs; disabled marketplace returns a bare 404; gated features silently redirect; generic metadata for shared links; README says rescheduling is unimplemented though it ships; four names for one identity (Smart Cards/Digital Identity/Business profile/Booking profile).
- **Performance/mobile/a11y/PWA:** heuristic N+1 (~83 sites); large synchronous exports; pool max 5; `/pricing` dynamic no-store; 17 raw `<img>`; sub-44 px controls; `/pricing` H1→H3; no skip link on pricing/sign-in; 16 px compare checkbox; HEAD lacks maskable icon; no integrity/push branding consistency.
- **Dependencies/infra:** `node-forge` low (GHSA-w73w-hhm4-q25p, CVSS 3.7, via `passkit-generator`); 13 outdated direct deps; Node 22 vs 24 mismatch; no dead-man alert for scheduled jobs; single region and small pool; seasonal assets divergence.

## 7. Informational highlights (positive controls verified)

Uniform error responses with no internals; JSON body caps and shared validators; content-sniffed/re-encoded uploads; scoped portal/envelope/studio tokens; Stripe signature + dedupe + advisory locks; GitHub-OIDC job authorization; AES-GCM credential vault; SSRF allowlist for web push; bounded calendar queues; video rooms capped with recording off; no tracked secrets; lockfile committed; no GPL-only licenses; no private-response caching in the service worker; `robots.txt`/`sitemap.xml` coherent.

---

## 8. Unverified risks (must not be read as "passed")

| Risk | Why unverified | Evidence needed |
|---|---|---|
| Cross-tenant access | No DB, no second account | Authorized staging: two tenants, object-ID substitution across every sensitive API |
| RLS behavior/grants | No DB | Staging query as runtime role; policy coverage report; `FORCE RLS` test |
| Session cookie flags/fixation/logout | No account | Real sign-in; inspect `Set-Cookie`; fixate/replay/logout tests |
| Password reset/verification replay | No mail/account | Staging Resend + token replay/expiry tests |
| Account enumeration | Not fuzzed | Controlled staging timing/response comparison |
| Stripe checkout/webhooks/refunds | No test keys; no charges allowed | Test-mode checkout, replay, duplicate delivery, refund/cancel |
| Email/SMS delivery & opt-out | No provider credentials | Sandbox sends, STOP/START, inbound webhook replay |
| Calendar sync/conflicts | No OAuth accounts | Staging Google/Microsoft connect, busy-time, queue retry |
| Upload malware scanning | No scanner configured | Define policy; scanner integration test |
| Backup/PITR/restore | No Neon access | Provider evidence + timed restore drill |
| Performance under load | No load testing | k6/Artillery baseline; DB query plans |
| Mobile/device/AT behavior | No devices/screen reader | Device lab + VoiceOver/TalkBack + keyboard pass |
| PWA install/offline/push | Not executed | Real-device install, offline, update, push |
| Legal compliance | Not legal advice | Counsel review (CCPA/CPRA, TCPA, GDPR if applicable, accessibility) |

---

## 9. Verification performed

**Passed**
- `npm ci` — exit 0 (157 packages; `EBADENGINE` warning, Node 24 vs pinned 22).
- `npm test` — 650 tests, 650 pass, 0 fail (42 s).
- `npm run typecheck` — exit 0.
- `npx next build` — exit 0, compiled in 3.3 min; 103 kB shared First Load JS.
- `npm audit` — 0 critical, 0 high, 0 moderate, 1 low (`node-forge`).
- Anonymous production probes: 21 paths, headers, health, robots/sitemap/manifest/sw, private-API 401s, soft-404 behavior.
- Static inventories: 163 APIs, 77 pages, 109 migrations; secret scan (no tracked `.env`/keys); link resolution (628 internal links against 90 routes).

**Failed**
- None in the executed suite.

**Not performed**
- 15 `*.integration.mjs` suites, 5 `*.browser.mjs` suites, CI workflow status.
- Any authenticated, database, payment, provider, load, penetration, device, screen-reader, or install/offline test.
- No screenshots or visual inspection are claimed beyond scripted DOM measurements on public pages; authenticated visual review is outstanding.

---

## 10. Release blockers

1. **Deployment parity (P0):** production does not run audited `03be42e`; committed CSP/health fixes are not live. Deploy and verify SHA/headers before any release claim.
2. **Tenant isolation evidence (P0):** RLS is not a backstop and no two-tenant runtime test exists. Complete a staging isolation matrix before onboarding businesses that store customer data.
3. **Backup/DR evidence (P0):** no verified PITR or restore drill.
4. **Migration safety (P1):** build-time forward-only DDL without lock timeout or rollback runbook.
5. **Broken admin remediation links (P1):** alert "Open" actions dead-end.
6. **Legal implementation gaps (P1):** GPC claim, processor disclosure, deletion blockers, terms acceptance.
7. **Test gate (P1):** integration/browser suites excluded from the default gate; tenant/auth tests are not behavioral.
8. **Paid/marketplace/SMS/video gates (P1, feature-specific):** keep disabled; see release-readiness report.

---

## 11. Recommended next actions

**Before limited release:** deploy HEAD and verify headers/health; fix dead admin links; return real 404 statuses for unknown public resources; remove or document `/api/catalog`; add `security.txt` + COOP/CORP + HSTS scope; correct iOS input sizing and muted-text contrast; align seasonal branding with the deployed branch; publish GPC/subprocessor/terms fixes or narrow the policy claims.

**Before unrestricted/paid release:** FORCE RLS + non-owner runtime role; MFA/step-up for platform admins; two-tenant staging matrix; real auth/session/reset E2E; Stripe test-mode acceptance (checkout, duplicate webhook, refund, cancel); unified v4 pricing source; migration job + restore drill; APM/alerting/readiness; load baseline; device/AT pass; counsel review.

**Sequence:** see `ZENVIO_REMEDIATION_ROADMAP.md` (P0–P3, owners, effort, verification).

---

## 12. Master findings register

The compact machine-readable registers are at `artifacts/audit/register-security.md`, `register-billing.md`, `register-data.md`, `register-routes.md`, `register-device.md`, `register-legal.md`. Every row carries ID, severity, area, component, one-line evidence, verification status and correction. Full descriptions, reproduction steps, impact and evidence citations are in the corresponding domain report:

| Domain | Report | Register | Rows |
|---|---|---|---|
| Security | `ZENVIO_SECURITY_AUDIT.md` | `register-security.md` | 36 |
| Penetration | `ZENVIO_PENETRATION_TEST_REPORT.md` | (same) | 3 |
| API | `ZENVIO_API_SECURITY_AUDIT.md` | (same) | 12 |
| Tenant | `ZENVIO_TENANT_ISOLATION_REPORT.md` | (same) | 5 |
| Billing/Stripe | `ZENVIO_BILLING_AND_STRIPE_AUDIT.md` | `register-billing.md` | 10 |
| Integrations | `ZENVIO_INTEGRATION_AUDIT.md` | (same) | 10 |
| Analytics | `ZENVIO_ANALYTICS_AND_TRACKING_AUDIT.md` | (same) | 7 |
| Dependencies | `ZENVIO_DEPENDENCY_SECURITY_REPORT.md` | (same) | 6 |
| Database | `ZENVIO_DATABASE_INTEGRITY_AUDIT.md` | `register-data.md` | 8 |
| Code review | `ZENVIO_CODE_REVIEW_REPORT.md` | (same) | 10 |
| Tests | `ZENVIO_TEST_COVERAGE_REPORT.md` | (same) | 6 |
| Routes | `ZENVIO_ROUTE_AND_DEAD_LINK_AUDIT.md` | `register-routes.md` | 7 |
| Functional QA | `ZENVIO_FUNCTIONAL_QA_REPORT.md` | (same) | 5 |
| UX/visual | `ZENVIO_UX_AND_VISUAL_DEFECT_REPORT.md` | (same) | 6 |
| Performance | `ZENVIO_PERFORMANCE_AUDIT.md` | `register-device.md` | 7 |
| Mobile | `ZENVIO_MOBILE_AND_RESPONSIVE_AUDIT.md` | (same) | 4 |
| Accessibility | `ZENVIO_ACCESSIBILITY_AUDIT.md` | (same) | 6 |
| PWA | `ZENVIO_PWA_COMPATIBILITY_REPORT.md` | (same) | 5 |
| Privacy/legal | `ZENVIO_PRIVACY_AND_LEGAL_IMPLEMENTATION_AUDIT.md` | `register-legal.md` | 12 |
| Infrastructure | `ZENVIO_INFRASTRUCTURE_AND_DEPLOYMENT_AUDIT.md` | (same) | 14 |
| Remediation | `ZENVIO_REMEDIATION_ROADMAP.md` | — | — |
| Release readiness | `ZENVIO_FINAL_RELEASE_READINESS_REPORT.md` | — | — |

**Severity totals:** 0 Critical · 0 High · 25 Medium · 53 Low · 62 Informational (140 distinct; 159 register rows).

**Remediation status:** no finding was fixed during this audit. All 140 remain open unless a domain report explicitly marks a control as already mitigated. Re-testing is required after remediation; a passing build or test suite does not close a finding.
