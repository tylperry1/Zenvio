# ZENVIO 2.0 — FINAL RELEASE READINESS REPORT

**Audit date:** 2026-12-06
**Audited commit:** `03be42e`
**Production:** https://gozenvio.com (serving an older build than the audited commit)
**Companion documents:** `ZENVIO_FINAL_EXECUTIVE_AUDIT.md`, domain reports, `ZENVIO_REMEDIATION_ROADMAP.md`
**Production changes made:** none

---

## 1. Final verdict

> # CONDITIONAL GO — limited free-tier release.
>
> Zenvio may serve real businesses **only** in the core free-tier scope listed in §3, and **only after** the P0 conditions in §4 are met. No Critical or High-severity vulnerability was confirmed, but the evidence required for an unrestricted commercial release — live tenant-isolation testing, session/reset testing, backup restore, paid-flow acceptance, device/accessibility verification — does not exist yet.
>
> **Unrestricted release: NO-GO.**
> **Paid subscription enrollment: NO-GO.**
> **Marketplace checkout/fulfillment: NO-GO.**
> **Advertising monetization: NO-GO (no implemented advertising product to release).**
> **SMS marketing: NO-GO.**
> **Video usage billing: NO-GO.**

This verdict is based on evidence, not on the 650 passing tests. A clean build proves the code compiles; it does not prove tenant separation, payment correctness or operational recoverability.

---

## 2. Release gates and status

| Gate | Requirement | Status | Evidence |
|---|---|---|---|
| G1 Build & typecheck | Clean install, typecheck, production build | **PASS** | `npm ci`, `tsc --noEmit`, `next build` exit 0 |
| G2 Unit/contract tests | Default suite green | **PASS** | 650/650, 0 fail |
| G3 Dependency security | No high/critical advisories | **PASS (1 low)** | `npm audit`: `node-forge` low |
| G4 Deployment parity | Production runs audited commit | **FAIL** | Live CSP lacks nonce; health leaks version; `/api/catalog` 404 |
| G5 Authentication/session | Real signup/login/reset/cookie tests | **NOT MET** | No account, no mail, no session test in default suite |
| G6 Tenant isolation | Two-tenant runtime matrix + RLS backstop | **NOT MET** | RLS not FORCEd; isolation asserted by regex tests |
| G7 Payment integrity | Stripe test-mode checkout/webhook/refund acceptance | **NOT MET** | No test keys; paid gates closed by design |
| G8 Provider delivery | Email/SMS/calendar sandbox evidence | **NOT MET** | No provider credentials |
| G9 Backup/DR | Verified PITR + restore drill | **NOT MET** | No control-plane access or drill evidence |
| G10 Migration safety | Locked, reversible, separated from build | **NOT MET** | Forward-only DDL at build time |
| G11 Observability | Readiness, error tracking, alerting | **NOT MET** | Liveness only; errors log name |
| G12 Performance baseline | Load/CWV evidence | **NOT MET** | Single-sample TTFB only |
| G13 Mobile/accessibility | Device + AT pass; AA defects closed | **NOT MET** | 12 px inputs, 4.44:1 contrast, no device/AT test |
| G14 Legal implementation | Policy claims match behavior | **NOT MET** | GPC, subprocessors, deletion, terms acceptance |
| G15 Route/UX defects | No dead links or misleading states | **FAIL (limited)** | Dead admin alert links; soft-404s |

---

## 3. Approved release scope (if P0 conditions are met)

**Allowed — free-tier core, existing customers only or controlled onboarding:**
- Public marketing site, pricing display (no enrollment), legal pages, help/contact.
- Account registration, sign-in, password reset, email verification (with mail configured).
- Owner workspace: booking profiles, appointment types, availability, appointments, contacts, team, calendar feed.
- Public booking, reschedule/cancel links, client portal.
- CRM basics, messaging inbox (no marketing SMS), documents/signing (existing limits).
- Analytics/link tracking with self-reported attribution and gross-view labeling.
- Support center and platform support.
- PWA install of the app shell, with the branding decision in §6.

**Not allowed in this scope:**
- Paid subscriptions, add-ons, envelope overages, appointment payments, growth checkout, gift cards/memberships, marketplace checkout, supplier fulfillment, paid video, marketing SMS/email campaigns, advertising.

---

## 4. Conditions for CONDITIONAL GO

### P0 — must be true before any real-business onboarding
1. **Deploy audited commit** (`03be42e` or later) and verify: `/app` CSP contains a nonce and no `unsafe-inline`; `/api/health` no longer returns account/version state; deployment SHA logged.
2. **Produce tenant-isolation evidence** in staging: two businesses, two users; attempt cross-tenant reads/writes through UI, direct URLs, APIs (ID substitution), exports, portal tokens, search/filters, calendar feeds. Zero leakage required. Document any endpoint still app-only.
3. **Confirm backup/PITR** with the database provider and run one timed restore into staging. Record RPO/RTO.
4. **Keep every paid/regulated gate closed** and prove it: checkout returns the documented disabled state; marketplace checkout off; marketing SMS off; video billing off; growth off.

### P1 — before unrestricted release / paid launch
5. Fix RLS backstop (non-owner role, policies on all tenant tables, `FORCE ROW LEVEL SECURITY`) and re-run the G6 matrix.
6. Add MFA/step-up for platform (master) admins.
7. Move migrations out of the build into a dedicated job with `lock_timeout`, a rollback/restore runbook, and a schema-compatibility check.
8. Fix `ROUTE-01` dead admin alert links; return proper 404 status for unknown `/book`, `/p`, `/portal`, `/shop`.
9. Resolve legal implementation gaps: GPC handling or reworded policy; complete subprocessor list; narrow deletion blockers; versioned terms + acceptance records.
10. Make `test:all` (integration + browser with service DB) a required check; add real auth/session/reset E2E and two-tenant tests; add coverage floors for security-critical modules.
11. Add APM/uptime alerting, authenticated readiness, structured error correlation IDs, and a dead-man alert for scheduled jobs.
12. Unify v4 pricing: one published source for display, checkout and mapping; audit log of price changes. Required before paid enrollment.

### P2 — quality and scale
13. Performance baseline and fixes: lazy-load heavy route panels, batch N+1 paths, replace 5–8 s polling with SSE/backoff, stream large exports, raise/measure pool capacity.
14. Accessibility: darken muted text, fix heading order/skip links, 24 px targets, consolidate dialogs, keyboard/screen-reader pass.
15. Mobile: ≥16 px inputs, 44 px targets, device pass at 320–430 px on authenticated screens.
16. Caching: make marketing pages cacheable (`s-maxage`/SWR); add COOP/CORP, HSTS `includeSubDomains`, `security.txt`.
17. Dependency hygiene: patch security-relevant libraries, resolve `node-forge`, align Node version across engines/README/Vercel.
18. Remove dead code/artifacts (`/api/catalog`, unused components, `.audit-main`, preview HTML); update README/runbook to current pricing and rescheduling status.

---

## 5. Feature-specific readiness verdicts

| Capability | Verdict | Why | Evidence required to change |
|---|---|---|---|
| **Paid subscriptions (Starter/Professional/Team + seats)** | **NO-GO** | Test-mode checkout/webhook/refund/cancel acceptance absent; admin publisher does not drive v4 display/checkout; no live price-mapping verification | Stripe test-mode full lifecycle, duplicate webhook, refund, cancel/resume, v4 catalog equality test, BILL-01 fix |
| **Marketplace checkout & supplier fulfillment** | **NO-GO** | Disabled by design; stock reservation/refund/fulfillment flows untested against Stripe; Gelato live off; no refund/cancel restock policy | Test-mode checkout, stock race test, refund flow, fulfillment state test, supplier ops sign-off |
| **Growth (memberships, gift cards, offers) checkout** | **NO-GO** | Separate gate; webhook silently ignores events without `event.account`; no sandbox acceptance | Sandbox checkout + settlement evidence, ignored-event alerting |
| **Appointment payments / estimates / portal pay** | **NO-GO** | Payment requests and checkout not exercised; swallowed sync errors | Test-mode payment + refund + portal flow, error visibility |
| **Marketing SMS** | **NO-GO** | Provider/A2P registration unverified; consumer consent artifact limited; STOP/START only code-reviewed | Registered sender, consent capture evidence, sandbox send + STOP/START |
| **Transactional SMS (appointment)** | **NO-GO (until configured)** | Consent gate exists, but no provider test | Provider sandbox, consent record, delivery/error test |
| **Email notifications** | **CONDITIONAL** | Queued transactionally; Resend config required; failures only in admin diagnostics | Verified sender, test send, bounce/failure visibility |
| **Video meetings** | **CONDITIONAL** | Private capped rooms, recording off; usage partial/estimated, not billing | Real meeting test, usage reconciliation, explicit "estimated" labeling |
| **Video billing** | **NO-GO** | Usage feed `complete:false`, participant-left only, estimated costs | Complete reconciliation source, invoice math test |
| **Advertising monetization** | **NO-GO** | No implemented advertising product; nothing to release | Product definition + separate audit |
| **Native/PWA distribution** | **CONDITIONAL** | Installable shell in prod; HEAD seasonal/maskable assets diverge; no install/offline/push test | Branding decision, maskable icon, real-device install/offline/update test |
| **Public business profiles / booking / portal** | **CONDITIONAL GO** | Core flows implemented and server-enforced; soft-404 status and generic metadata remain | 404 semantics, server metadata, booking E2E with real DB |

---

## 6. Owner decisions required

1. **Seasonal branding:** production currently serves Christmas icons while the audited branch has no seasonal assets. Choose: restore seasonal assets to the branch, or remove seasonal branding from production. Preserve the original Zenvio logo either way.
2. **Identity name:** pick one canonical term for Smart Cards / Digital Identity / Business profile / Booking profile.
3. **Deletion policy:** decide which records genuinely block self-service deletion (legal retention vs convenience), then narrow the blockers and publish them.
4. **Terms acceptance:** decide whether acceptance is clickwrap at signup, and where versioned records live.
5. **RLS role split:** approve a non-owner runtime database role and the migration plan; this is the main architectural security change.
6. **Paid launch scope:** decide whether to fix admin pricing (single v4 catalog) or explicitly label the admin publisher as v3-only before enrollment.
7. **Support/preview data:** decide retention for support attachments, visitor records and analytics (current windows are partly probabilistic).

---

## 7. Sign-off checklist

- [ ] Audited commit deployed; SHA + headers verified in production.
- [ ] `/app` CSP: nonce present, no `unsafe-inline`; `/api/health` minimized.
- [ ] Tenant two-account matrix executed; zero leakage; results attached.
- [ ] Backup/PITR confirmed; restore drill timed and documented.
- [ ] P0/P1 defects closed or explicitly risk-accepted with owner name and date.
- [ ] Paid/marketplace/SMS/video gates verified closed in production.
- [ ] `test:all` required in CI; auth E2E and tenant tests included.
- [ ] Legal changes reviewed by counsel; policy claims match behavior.
- [ ] Monitoring/alerts live; on-call owner named.
- [ ] Rollback plan rehearsed; migration job separated from build.

---

## 8. Re-audit triggers

Re-run the affected sections of this audit when any of the following occurs: production deployment of a new commit; RLS/role changes; pricing/catalog changes; new provider credentials or webhook endpoints; team/permission model changes; legal document revisions; a cross-tenant incident; a payment incident; major dependency upgrades; or before enabling any currently disabled paid feature.

---

## 9. Honest limitations

This audit did not execute a penetration test, a live-database test, an authenticated workflow, a payment, a provider callback, a load test, a device test, a screen-reader test, or an install/offline test. It did not verify production configuration beyond anonymous HTTP responses. No customer data was accessed. Findings that depend on those environments are marked **Not tested** or **Unable to verify** and must not be treated as passed. This report is technical evidence, not legal advice or accessibility certification.
