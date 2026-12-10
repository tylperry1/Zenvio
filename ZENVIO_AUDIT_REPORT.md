# ZENVIO 2.0 — AUDIT REPORT

**Product:** Zenvio
**Production:** https://gozenvio.com
**Repository:** tylperry1/Zenvio
**Audited commit:** `03be42e`
**Audit date:** 2026-12-06
**Audit type:** Independent, read-only security, code, functional and operational audit
**Production changes made:** none — no deployment, migration, configuration change, account creation, charge, message or customer-record change.

---

## 1. Verdict

> ## CONDITIONAL GO — limited free-tier release only.
>
> No Critical or High-severity vulnerability was confirmed. No cross-tenant data leak, authentication bypass, privilege escalation, injection route or exposed secret was found in the reviewed code or in anonymous production probing.
>
> Release is conditional on: (1) deploying the audited commit so the committed CSP and health fixes are live, (2) fixing the confirmed Medium defects below, and (3) producing the missing runtime evidence (tenant isolation against a real database, backup/PITR evidence, authenticated workflow execution) before enabling paid or regulated features.

| Release scope | Verdict |
|---|---|
| Unrestricted release | **NO-GO** |
| Limited free-tier release (after P0 conditions) | **CONDITIONAL GO** |
| Paid subscription enrollment | **NO-GO** |
| Marketplace checkout / fulfillment | **NO-GO** |
| Growth (memberships, gift cards, offers) checkout | **NO-GO** |
| Appointment payments / portal pay | **NO-GO** |
| Marketing SMS | **NO-GO** |
| Video usage billing | **NO-GO** |
| Advertising monetization | **NO-GO** (no implemented product) |

A clean build proves the code compiles. It does not prove tenant separation, payment correctness or recoverability.

---

## 2. Scope and method

### Reviewed
- 163 API route files, 77 page routes, 269 TSX files and 359 TS files.
- Authentication, authorization, tenant isolation, API surface, uploads, webhooks, secrets, CSP and headers.
- 109 Postgres migrations, schema constraints, RLS posture, migration runner.
- Billing catalog, Stripe webhooks, entitlements, seats, coupons, refunds, admin pricing.
- Integrations: Stripe, Resend, Twilio, Telnyx, Google/Microsoft Calendar, Gelato, Daily, web push, Smarty.
- Analytics and attribution integrity, performance, PWA, mobile/responsive CSS, accessibility semantics, privacy/legal implementation, infrastructure/deployment, tests and CI.
- Anonymous, rate-limited, read-only probes of production (status codes, headers, public HTML, health, robots, sitemap, manifest).

### Not executed in this environment
- No `DATABASE_URL`, `BETTER_AUTH_SECRET`, provider keys, Stripe test keys or Vercel/Neon control-plane access.
- No account created, no sign-in, no authenticated workflow.
- No database query, migration, RLS grant, backup/restore or query plan.
- No Stripe checkout, webhook replay, provider callback, email/SMS delivery or calendar sync.
- No load test, penetration test, payload fuzzing, device test, screen-reader test, install/offline/push test or field Core Web Vitals measurement.

**Independence:** prior QA/launch/security reports in the repository were treated as claims, not evidence. Every finding comes from source inspection, the build/test run, dependency scanning or the anonymous probes.

---

## 3. Findings by severity

Domain registers hold **159 rows**. Nineteen are cross-domain restatements of the same root issue, leaving **140 distinct findings**.

| Severity | Distinct | Register rows |
|---|---:|---:|
| Critical | **0** | 0 |
| High | **0** | 0 |
| Medium | **25** | 30 |
| Low | **53** | 65 |
| Informational | **62** | 64 |
| **Total** | **140** | **159** |

No finding was rated Critical or High because none had demonstrated exploitability or a confirmed data or flow break. The absence of High findings is **not** proof of absence: tenant isolation, sessions, provider callbacks and authenticated workflows were not dynamically tested.

---

## 4. Confirmed Medium findings

| ID | Area | Finding | Impact | Correction | Status |
|---|---|---|---|---|---|
| SEC-01 / INFRA-01 | Deployment | Production runs an older build than audited HEAD: live `/app` CSP has `unsafe-inline` and no nonce, `/api/health` returns version and account state, `/api/catalog` 404 though present in HEAD | Committed hardening does not protect users | Deploy audited commit; assert build SHA and headers after deploy | Confirmed (live) |
| SEC-02 | Auth | No MFA on the master platform admin | One password controls all tenants and billing | TOTP/WebAuthn for platform roles; step-up for destructive actions | Confirmed (code) |
| SEC-03 / TEN-01 / DB-01 | Tenant isolation | RLS is not `FORCE`d, policies exist on only 5 public tables, and the pool runs as table owner | One missing `user_id` filter becomes a cross-tenant leak; no database backstop | Non-owner runtime role, policies on tenant tables, `FORCE ROW LEVEL SECURITY`, two-tenant tests | Confirmed (static); runtime untested |
| DB-04 / INFRA-05 | Release safety | Forward-only migrations run automatically during build; no lock timeout, no rollback | Blocked or concurrent DDL during deploy; recovery depends on restore | Dedicated migration job, `lock_timeout`, rehearsed rollback | Confirmed (static) |
| CODE-01 | Error handling | Financial and delivery failures swallowed (e.g. `syncPaymentRequests(...).catch(()=>{})`, 20 empty catches) | Stale payment state and undelivered mail with no signal | Structured error logging, alerting, owner-visible delivery failures | Confirmed (static) |
| CODE-02 / PERF-02 | Performance | Sequential awaits and probable N+1 in hot paths (~83 await-in-loop sites) | Latency grows with row count; pool saturation | Measure query counts, batch bounded, add indexes | Probable (static) |
| TEST-01 | Release gate | Default `npm test` excludes 15 integration and 5 browser suites | No database, tenant or provider evidence in the gate that runs on every change | `test:all` with a service database as a required check | Confirmed (static) |
| TEST-02 | Test quality | No coverage instrumentation or thresholds | High-risk paths can regress silently | Coverage run with floors for critical modules | Confirmed (static) |
| TEST-03 | Security tests | Tenant isolation asserted by regex over SQL, not by two-tenant behavior | A missing tenant filter can still pass | Two-tenant integration matrix per sensitive endpoint | Confirmed (static) |
| TEST-04 | Security tests | No real signup/login/reset/session E2E in the default suite | Cookie flags, fixation, replay and logout are uncovered | Auth integration test with real cookies | Confirmed (static) |
| BILL-01 | Billing control | Admin site-wide price publisher writes v3 monthly prices; v4 display and checkout use code constants and fixed Stripe mappings | Admin price changes do not reach v4 customers | One published catalog for display and checkout, or label the admin screen v3-only | Confirmed (static) |
| AN-01 | Analytics integrity | No bot or crawler filtering on marketing visits and profile views | Conversion rates deflated; traffic overstated | Classify bots, exclude from conversion, label gross views | Confirmed (static) |
| ROUTE-01 | Broken link | Financial Intelligence alert links target `/admin/connections` and `/admin/pricing`, which do not exist | Incident remediation dead-ends for admins | Point to `/app/connections` and `/admin/billing`; add a route-existence test | Confirmed (static) |
| PERF-01 | Front-end perf | `/admin/operations`, `/app/documents`, `/app/clients`, `/app/inbox` ship 144–179 kB route JS against a 103 kB shared baseline | Slower interactivity, especially on mobile | Lazy-load heavy panels; bundle analysis; re-measure | Confirmed (build) |
| PERF-03 | Runtime perf | 5–8 s polling layered on SSE in app shell, support and portal | Wasted requests and battery; extra server load | Prefer SSE, back off, longer fallback interval | Confirmed (source) |
| MOB-01 | Mobile UX | Workspace, booking and timezone inputs render at 12 px | iOS Safari zooms on focus; layout jump | At least 16 px at mobile widths | Confirmed (CSS); device untested |
| A11Y-01 | Accessibility | `--text-muted` #687390 on #f6f8fc is 4.44:1 | Normal text below WCAG AA 4.5:1 | Darken the token; re-check the dark theme | Confirmed (computed) |
| PWA-01 | Branding/deploy | Production serves Christmas icons; HEAD has no seasonal assets and no maskable icon | Deploying HEAD silently drops seasonal branding | Restore assets or remove seasonal branding; deploy parity | Confirmed (source + live) |
| LEGAL-01 | Privacy rights | Policy says Global Privacy Control is honored; no `Sec-GPC` handling exists | Privacy statement not implemented | Implement GPC or reword the policy | Confirmed (static) |
| LEGAL-02 | Disclosure | Subprocessor list omits Telnyx, Daily, Smarty and Gelato; Microsoft entry stale | Incomplete processor disclosure | Complete the provider table, add change notice | Confirmed (static) |
| LEGAL-03 | Deletion | Self-service deletion blocked by broad ordinary-record flags | Users forced to support despite advertised self-service | Narrow blockers, delete or anonymize the rest, publish the list | Confirmed (static) |
| LEGAL-04 | Contract | No terms version, acceptance record or change notice at signup | No provable assent to current terms | Versioned terms, acceptance records, notice | Confirmed (static) |
| INFRA-02 | Caching | Marketing HTML served `private, no-store`; CDN MISS; TTFB 0.70 s | Every visitor pays origin render cost | Cacheable shell with `s-maxage`/stale-while-revalidate | Confirmed (live) |
| INFRA-03 | Observability | No APM or uptime alerting; liveness only; errors log name only | Failures invisible until users report them | Readiness check, structured logs, alerts | Confirmed (static) |
| INFRA-04 | Backup/DR | No scheduled backup, PITR or restore evidence | Data-loss recovery unproven | Confirm PITR, schedule restore drills, document RPO/RTO | Unable to verify |

---

## 5. Confirmed Low findings (summary)

- **Security/API:** deployed console CSP allows inline script; CAPTCHA unconfigured in production; per-IP 30/min auth ceiling can lock out users behind NAT; 50k/5k row exports unthrottled; HSTS lacks `includeSubDomains`/`preload`; no COOP, CORP or `security.txt`; email verification skipped when mail is unconfigured; only 31 of 163 APIs throttled.
- **Billing:** runbook still advertises $29.99/$49.99 and "no annual price"; annual prices not editable or validated by the admin publisher; pricing CTAs never deep-link a plan; monthly price bounds allow inconsistent values; email-verification policy split between env and vault.
- **Integrations:** Twilio inbound signature URL falls back to the request Host; growth webhook silently returns 200 for events without `event.account`.
- **Analytics:** UTC-only day buckets unlabeled; attribution is client-declared and spoofable.
- **Data/code:** 63 private tables are deny-all with no policies; duplicate migration numbers (034/037/095/096); MRR `numeric(18,4)` against integer cents elsewhere; dead `/api/catalog`, `capability-grid.tsx` and `integration-contracts.ts`; 26 unused symbols; 117 `any`; oversized components; seven pricing/entitlement modules.
- **Routes/QA/UX:** soft 404s for unknown `/book`, `/p`, `/portal` and `/shop` slugs; disabled marketplace returns a bare 404; gated features silently redirect; generic metadata for shared links; README says rescheduling is unimplemented though it ships; four names for one identity.
- **Performance/mobile/a11y/PWA:** heuristic N+1 (~83 sites); large synchronous exports; pool max 5; `/pricing` dynamic no-store; 17 raw `<img>`; sub-44 px controls; `/pricing` H1→H3; no skip link on pricing or sign-in; 16 px compare checkbox; HEAD lacks a maskable icon; no integrity or push branding consistency.
- **Dependencies/infra:** `node-forge` low (GHSA-w73w-hhm4-q25p, CVSS 3.7, via `passkit-generator`); 13 outdated direct dependencies; Node 22 pin against Node 24 runtime; no dead-man alert for scheduled jobs; single region and small pool; seasonal asset divergence.

---

## 6. Verified strengths

- Server-side authentication enforced consistently; sampled private APIs return 401 unauthenticated; admin roles resolve from the database on every request, not from a client claim.
- The data adapter sets `zenvio.user_id` and switches Postgres role per transaction; reviewed routes filter by `user_id`.
- Mutations use same-origin checks, JSON-only bodies, a 16 KB cap and shared validators; uploads cap size, sniff content, re-encode images and force attachment download.
- Stripe webhooks verify signatures and claim events for dedupe; Daily uses HMAC; scheduled jobs verify GitHub OIDC issuer, audience, repository and RS256 signatures.
- Provider credentials are AES-256-GCM encrypted at rest; no tracked `.env`, live key or credential was found.
- Fail-closed feature gates, bounded retries, encrypted tokens, hashed rate-limit keys, 12-character password minimum, and a committed lockfile.

---

## 7. Verification performed

| Check | Result |
|---|---|
| `npm ci` | exit 0 (157 packages; `EBADENGINE` warning: Node 24 runtime, Node 22 pin) |
| `npm test` | 650 tests, 650 pass, 0 fail (42 s) |
| `npm run typecheck` | exit 0 |
| `npx next build` | exit 0, 3.3 min, 103 kB shared First Load JS |
| `npm audit` | 0 critical, 0 high, 0 moderate, 1 low (`node-forge`) |
| Production probes | 21 anonymous paths: headers, health, robots, sitemap, manifest, service worker, private-API 401s, soft-404 behavior |
| Static inventories | 163 APIs, 77 pages, 109 migrations; secret scan; 628 internal links checked against 90 routes |

**Not performed:** 15 `*.integration.mjs` suites, 5 `*.browser.mjs` suites, CI workflow status, and any authenticated, database, payment, provider, load, penetration, device, screen-reader or install/offline test. No screenshot or visual review is claimed; only scripted DOM measurements on public pages at 320–430 px, which found no overflow, missing alt text, unlabeled fields or unnamed buttons on `/`, `/pricing`, `/sign-in` and `/book/demo`.

---

## 8. Release gates

| Gate | Requirement | Status |
|---|---|---|
| G1 Build and typecheck | Clean install, typecheck, production build | PASS |
| G2 Unit/contract tests | Default suite green | PASS |
| G3 Dependency security | No high or critical advisories | PASS (1 low) |
| G4 Deployment parity | Production runs audited commit | FAIL |
| G5 Authentication/session | Real signup, login, reset, cookie tests | NOT MET |
| G6 Tenant isolation | Two-tenant runtime matrix and RLS backstop | NOT MET |
| G7 Payment integrity | Stripe test-mode checkout, webhook, refund acceptance | NOT MET |
| G8 Provider delivery | Email, SMS, calendar sandbox evidence | NOT MET |
| G9 Backup/DR | Verified PITR and restore drill | NOT MET |
| G10 Migration safety | Locked, reversible, separated from build | NOT MET |
| G11 Observability | Readiness, error tracking, alerting | NOT MET |
| G12 Performance baseline | Load and Core Web Vitals evidence | NOT MET |
| G13 Mobile/accessibility | Device and assistive-technology pass; AA defects closed | NOT MET |
| G14 Legal implementation | Policy claims match behavior | NOT MET |
| G15 Route/UX defects | No dead links or misleading states | FAIL (limited) |

---

## 9. Conditions

### P0 — before onboarding any real business
1. Deploy the audited commit and verify: `/app` CSP has a nonce and no `unsafe-inline`; `/api/health` no longer returns account or version state; deployment SHA logged.
2. Produce tenant-isolation evidence in staging: two businesses, two users, cross-tenant reads and writes attempted through UI, direct URLs, APIs (ID substitution), exports, portal tokens, search, filters and calendar feeds. Zero leakage required.
3. Confirm backup and PITR with the database provider; run one timed restore into staging; record RPO and RTO.
4. Keep every paid and regulated gate closed and prove it: checkout, marketplace, marketing SMS, video billing and growth all return the documented disabled state.

### P1 — before unrestricted release or paid launch
5. Fix the RLS backstop (non-owner role, policies on all tenant tables, `FORCE ROW LEVEL SECURITY`) and re-run the isolation matrix.
6. Add MFA and step-up for platform admins.
7. Move migrations out of the build into a dedicated job with `lock_timeout`, a rollback runbook and a schema-compatibility check.
8. Fix the dead admin alert links and return real 404 statuses for unknown `/book`, `/p`, `/portal` and `/shop`.
9. Close the legal gaps: GPC handling or reworded policy; complete subprocessor list; narrower deletion blockers; versioned terms with acceptance records.
10. Make `test:all` a required check; add real auth/session/reset E2E and two-tenant tests; add coverage floors.
11. Add APM, uptime alerting, authenticated readiness, error correlation IDs and a dead-man alert for scheduled jobs.
12. Unify v4 pricing: one published source for display, checkout and Stripe mapping, with an audit log of price changes.

### P2 — quality and scale
13. Lazy-load heavy route panels, batch N+1 paths, replace 5–8 s polling with SSE or backoff, stream large exports, measure pool capacity.
14. Darken muted text, fix heading order and skip links, 24 px targets, consolidate dialogs, run a keyboard and screen-reader pass.
15. Use at least 16 px inputs and 44 px targets on mobile; run a device pass on authenticated screens.
16. Make marketing pages cacheable; add COOP, CORP, HSTS `includeSubDomains` and `security.txt`.
17. Patch security-relevant libraries, resolve `node-forge`, align the Node version across engines, README and Vercel.
18. Remove dead code and artifacts (`/api/catalog`, unused components, preview HTML); update README and runbook to current pricing and rescheduling status.

---

## 10. Owner decisions required

1. **Seasonal branding:** restore the Christmas assets to the branch, or remove seasonal branding from production. Keep the original logo either way.
2. **Identity name:** pick one term for Smart Cards / Digital Identity / Business profile / Booking profile.
3. **Deletion policy:** decide which records genuinely block self-service deletion, then narrow and publish the blockers.
4. **Terms acceptance:** decide whether signup is clickwrap and where versioned records live.
5. **RLS role split:** approve a non-owner runtime database role and its migration plan.
6. **Paid launch scope:** fix admin pricing to one v4 catalog, or label the admin publisher v3-only before enrollment.
7. **Retention:** set windows for support attachments, visitor records and analytics.

---

## 11. Approved scope under CONDITIONAL GO

**Allowed after the P0 conditions:**
- Marketing site, pricing display (no enrollment), legal pages, help and contact.
- Registration, sign-in, password reset and email verification (with mail configured).
- Owner workspace: booking profiles, appointment types, availability, appointments, contacts, team, calendar feed.
- Public booking, reschedule and cancel links, client portal.
- CRM basics, messaging inbox (no marketing SMS), documents and signing within existing limits.
- Analytics and link tracking with self-reported attribution and gross-view labeling.
- Support center and platform support.
- PWA install of the app shell, after the branding decision.

**Not allowed:** paid subscriptions, add-ons, envelope overages, appointment payments, growth checkout, gift cards, memberships, marketplace checkout, supplier fulfillment, paid video, marketing SMS or email campaigns, and advertising.

---

## 12. Honest limitations

This audit did not run a penetration test, a live-database test, an authenticated workflow, a payment, a provider callback, a load test, a device test, a screen-reader test or an install/offline test. It did not verify production configuration beyond anonymous HTTP responses. No customer data was accessed. Findings that depend on those environments are marked **Not tested** or **Unable to verify** and must not be treated as passed. This report is technical evidence, not legal advice or accessibility certification.

Re-audit the affected areas after any deployment, RLS or role change, pricing change, new provider credential or webhook, permission-model change, legal revision, cross-tenant or payment incident, major dependency upgrade, or before enabling any currently disabled paid feature.

**Presented by:** Buffy (Freebuff coding agent)
**Presented on:** 2026-12-10
