# Zenvio Remediation Roadmap

**Date:** 2026-12-06
**Basis:** Findings from the final independent audit (`03be42e`). This is a plan only. No remediation was
implemented during the audit; the first pass was read-only and production deployment was not authorized.
**Companion reports:** executive, security, API, tenant isolation, database, code, tests, routes, functional
QA, billing, integrations, analytics, dependencies, performance, mobile, accessibility, PWA, legal,
infrastructure, UX, release readiness.

Severity here is the audit severity. Priority is sequencing, not severity: a Medium data-loss risk can be
P0 for launch while a Medium cosmetic issue is P2.

---

## P0 — Must be true before unrestricted launch (or before enabling the gated feature)

| # | Item | Related finding | Owner | Effort | Risk of change | Verification |
|---|---|---|---|---|---|---|
| P0-1 | Confirm production backups and PITR, record RPO/RTO, run one restore drill from a production-like snapshot | INFRA-04 | Owner + ops | 2–4 h + provider console | Low (read-only) | Restored DB counts match; runbook written |
| P0-2 | Enable external error monitoring + uptime alerting + DB-aware readiness probe; log structured errors with request context | INFRA-03 | Eng | 0.5–1 day | Low | Kill DB in staging → readiness 503 + alert; 5xx visible in APM |
| P0-3 | Deploy the audited commit (or explicitly pin/document the live one) and verify nonce CSP on `/app`/`/admin`, reduced health payload, and route parity | INFRA-01, INFRA-08 | Owner authorization + eng | 1–2 h | Medium (release) | Live headers show nonce + `object-src 'none'`; `/api/health` = `{status:"ok"}` |
| P0-4 | Verify production RLS posture with a real DB: FORCE RLS on tenant tables, owner role not bypassing policies, cross-tenant negative tests | Tenant isolation report | Eng + DBA | 1–2 days | Medium | Two-account cross-tenant probes fail at DB and API layers |
| P0-5 | Fix the GPC claim: implement `Sec-GPC` handling or reword the policy | LEGAL-01 | Eng + owner | 0.5 day | Low | GPC request recorded/suppressed, or copy reviewed |
| P0-6 | Confirm no paid enrollment, SMS marketing, marketplace checkout, or growth checkout is enabled without its own acceptance evidence | Billing/integrations reports | Owner | 1 h | Low | Flags false; Stripe mode confirmed test/live intentionally |

**Gate:** P0-1, P0-3, P0-4 and the owner's billing decision are release blockers for a paid public launch.
P0-2 may ship immediately after launch only if an interim uptime check exists.

---

## P1 — Fix in the first hardening sprint (days, not weeks)

| # | Item | Related finding | Owner | Effort | Verification |
|---|---|---|---|---|---|
| P1-1 | Narrow account-deletion blockers to legally retained records; delete/anonymize ordinary messaging, files, usage; publish retained-record list; support SLA for exceptions | LEGAL-03 | Eng + counsel | 1–2 days | Active test account can self-delete or gets a precise, documented exception |
| P1-2 | Complete subprocessor disclosure (Telnyx, Daily, Smarty, Gelato/print, push); align Microsoft copy with rollout | LEGAL-02 | Owner + counsel | 0.5 day | Policy table matches env/provider inventory |
| P1-3 | Version terms/privacy; record acceptance at signup and on material change; add notice job | LEGAL-04 | Eng + counsel | 1–2 days | DB row shows version/time; test email on version bump |
| P1-4 | Add unsubscribe link + suppression list for early-access/launch email (or document transactional classification) | LEGAL-12 | Eng | 0.5 day | Unsubscribe works without login; suppressed address not sent |
| P1-5 | Deterministic retention jobs for unclaimed uploads and queued email bodies; assert windows in tests | LEGAL-08 | Eng | 1 day | Job deletes rows older than window; test asserts |
| P1-6 | Fix soft-404 status for unknown `/book`, `/p`, `/portal` slugs (return 404, keep friendly UI) | Route audit | Eng | 0.5 day | `curl -o /dev/null -w '%{http_code}'` → 404 |
| P1-7 | Remove or explicitly document unreferenced `/api/catalog`; reconcile docs claiming it was deleted | API/route reports | Eng | 0.5 h | Route absent or documented as ops-only; tests updated |
| P1-8 | Make marketing pages cacheable (`s-maxage` + SWR) and re-measure TTFB | INFRA-02 | Eng | 0.5–1 day | `x-vercel-cache: HIT`; TTFB baseline improved |
| P1-9 | Migration/rollback runbook: backup marker before destructive changes, expand/contract rule, manual recovery steps | INFRA-05 | Eng | 0.5 day | Dry run on snapshot; runbook reviewed |
| P1-10 | Job heartbeat/queue-age alert and documented manual trigger | INFRA-06 | Eng | 0.5 day | Stop workflow → alert fires |
| P1-11 | Add `security.txt`, decide HSTS `includeSubDomains`, add COOP/CORP where safe | INFRA-07 | Eng + DNS owner | 1 h | Headers and `/.well-known/security.txt` verified |
| P1-12 | Pin Node runtime (22 or 24) in Vercel + engines and document it | INFRA-09 | Owner + eng | 15 min | Vercel build log shows chosen major |

---

## P2 — Before scaling / enterprise sales / broad marketing

| # | Item | Related finding | Owner | Effort | Verification |
|---|---|---|---|---|---|
| P2-1 | WCAG 2.2 AA audit with keyboard + screen reader + 200% zoom; fix issues | Accessibility report | Eng + a11y specialist | 1–2 weeks | Documented pass on critical flows; no conformance claim before evidence |
| P2-2 | Publish accessibility statement with feedback route and honest limitations | LEGAL-05 | Owner | 2 h | Page live, dated, contact monitored |
| P2-3 | Complete cookie/local-storage inventory (cart, onboarding, PWA, support prefs) | LEGAL-06 | Eng | 2 h | Policy matches grep of `localStorage` keys |
| P2-4 | DPA/SCC pack + subprocessor change notice for business customers | LEGAL-10 | Counsel + owner | Days | Signed DPA available; notice process documented |
| P2-5 | Marketing SMS: consumer-facing opt-in evidence + counsel sign-off before enabling | LEGAL-07 | Owner + counsel | 3–5 days | Consent artifact stored; marketing flag still off until approved |
| P2-6 | Mobile/responsive fixes from the device report; real iOS Safari pass | Mobile report | Eng | 1–3 days | 320–430 px no overflow; iOS tested on device |
| P2-7 | Performance baseline (LCP/INP/CLS, API p95, DB query review, N+1s) | Performance report | Eng | 2–3 days | Lab + field baseline recorded; regressions tracked |
| P2-8 | Dependency cadence: low `node-forge` advisory, lockfile update policy, automated audit in CI | Dependency report | Eng | 0.5 day | `npm audit` clean or documented; CI gate |
| P2-9 | Admin audit-trail coverage review: ensure sensitive admin actions are logged with actor/target/reason | Security report | Eng | 1 day | Table of actions vs audit rows; gaps closed |
| P2-10 | Error-path and webhook-failure drills (Stripe, Resend, Twilio/Telnyx, Google) with alerting | Integration report | Eng | 1–2 days | Failure injection produces visible alert + recovery |
| P2-11 | PWA update/cache strategy review; verify installed app updates and offline behavior | PWA report | Eng | 1 day | Installed app picks up new SW; no stale auth/data |
| P2-12 | Verify analytics event integrity (no double count, bot filter, attribution) against a seeded dataset | Analytics report | Eng | 1–2 days | Seeded events produce expected aggregates |

---

## P3 — Quality, polish, and technical debt

| # | Item | Related finding | Owner | Effort |
|---|---|---|---|---|
| P3-1 | Remove dead code/assets (`capability-grid.tsx`, `notifications/index.ts`, preview HTML, `.dev.log`, `.audit-main`, legacy `supabase/`) | Code/cleanup | Eng | 0.5 day |
| P3-2 | Resolve 26 unused TS symbols and 117 `: any` where meaningful; keep the one ts-ignore justified | Code report | Eng | 1–2 days |
| P3-3 | UX/visual defects from the UX report (spacing, labels, empty states) | UX report | Design + eng | 1–3 days |
| P3-4 | Reduce tracked launch screenshots (~7 MB) from `public/`; keep artifacts untracked | Repo hygiene | Eng | 1 h |
| P3-5 | Add missing targeted tests for high-risk paths identified in the coverage report | Test report | Eng | Ongoing |
| P3-6 | Documentation truth-up: inventory/docs must match shipped routes and flags | Docs | Eng | 0.5 day |

---

## Owner decisions required (cannot be resolved by engineering alone)

1. **Launch scope:** free-only, paid subscriptions, marketplace, SMS marketing, growth/memberships —
   each needs an independent readiness verdict and explicit enablement.
2. **Deployment authorization:** production deploy is currently not authorized; P0-3 waits on the owner.
3. **Data retention policy:** which records are legally retained (payments, signatures, tax) vs deleted with
   the account. This determines the P1-1 code change.
4. **Counsel review:** TCPA, CCPA/CPRA, GDPR/UK GDPR, DPA/SCC, browsewrap enforceability, accessibility
   claims.
5. **Provider contracts:** confirm Neon backup/PITR, Resend/Twilio/Telnyx/Daily/Smarty/Gelato data terms and
   subprocessor obligations.
6. **Monitoring vendor/budget:** APM + uptime alerting choice.

---

## Remediation workflow (after authorization)

1. Fix in priority order; one finding ID per change where practical.
2. Re-run the affected tests and the security checks; do not weaken assertions.
3. Reproduce the original steps against the fix (staging or local; never destructive production tests).
4. Update the master findings register with evidence and mark **Resolved** only when the reproduction now
   produces the expected result.
5. Re-deploy only with explicit authorization; verify headers/routes after deploy.
6. Run a final verification pass and update the release verdict. A passing unit suite alone does not close a
   finding.

## Effort estimate

| Phase | Engineering | Owner/counsel | Calendar |
|---|---|---|---|
| P0 | ~3–5 eng days + DB verification | Deploy authorization, backups, billing decision | 1 week |
| P1 | ~5–8 eng days | Policy/counsel review | 1–2 weeks |
| P2 | ~2–3 eng weeks | DPA, a11y specialist, iOS device | 3–5 weeks |
| P3 | ~1 week | — | Opportunistic |

These are planning estimates, not measured velocities. No remediation was performed in this audit.
