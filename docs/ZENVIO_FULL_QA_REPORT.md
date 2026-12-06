# Zenvio 2.0 — full QA report

**Date:** December 6, 2026
**Environment:** development workspace only. Nothing was deployed, merged, pushed or applied to production.
**Branch:** `freebuff/bb1c2a20a5241ae0ac361af5` (30 changed/untracked paths, uncommitted).

## 1. Commands actually run

| Command | Result |
| --- | --- |
| `npm run build` (`pdf-worker` + `migrate --if-configured` + `next build`) | **Pass.** All routes built, including `/admin/compliance`, `/admin/branding/seasonal`, `/accessibility` and dynamic `/manifest.webmanifest`. `migrate --if-configured` skipped because no `DATABASE_URL`. |
| `./node_modules/.bin/tsc --noEmit` | **Pass**, exit 0, no diagnostics. |
| `npm test` (`node --test tests/*.test.mjs`) | **Pass:** 778 tests, 778 pass, 0 fail. |
| `node scripts/seasonal-icons.mjs` | **Pass**, 33 PNGs generated. |
| `node --test tests/compliance.test.mjs` | 13/13 pass. |
| `node --test tests/seasonal-branding.test.mjs` | 13/13 pass. |
| axe-core 4.10.2 scan in cloud Chromium against the local build | **Pass:** 0 violations on every scanned page (details in the accessibility audit). |
| `npm audit --omit=dev` | 2 advisories: `next` ≤15.5.28 (moderate, 3 CVEs, fix needs next 15.5.29 which is outside the declared range) and `node-forge` (low, `npm audit fix` available). **Not changed** — dependency bumps are outside this task's authorization. |
| `npm run lint` | **Not available** — the project has no lint script. |

One test failed mid-run: `service worker leaves event streams on the network` pinned `zenvio-static-v3`, which the seasonal work intentionally bumped to `v4`. The assertion was updated to the new version (the behaviour it guards — event streams bypassing the cache — is unchanged) and the suite now passes 778/778.

## 2. Feature status

| Area | Implemented | Partial | Not implemented |
| --- | --- | --- | --- |
| Analytics Center (10 views) | shell, views, reports, exports, definitions, empty/unavailable states | product instrumentation limited to registration + appointment; live and health views bounded by stored events | uptime history, latency percentiles |
| Link analytics | CRUD, aliases, expiry, QR, click recording, bot flag, attribution, security rules | conversion attribution needs a consented visitor id | revenue attribution |
| Event infrastructure | validation, allowlist, idempotency, rate limit, rollups, retention function | maintenance script exists but no scheduler | — |
| Compliance Center (12 views) | tabs, statuses, evidence, incidents, subprocessors, requests queue, legal version view | seeded evidence is empty until the owner records it | automated legal monitoring |
| Legal documents | canonical modules + pages + generated `docs/legal/*.md` | counsel review pending | jurisdiction-specific addenda |
| Consent | banner, choices page, GPC/DNT, essential-only mode | — | — |
| Accessibility | statement page, footer link, 4 defect classes fixed, scan evidence | admin/workspace not scanned (no session) | manual SR audit, 200% zoom |
| Seasonal branding | 8 icon sets, schedules, manual mode, timezone, history, manifest, SW bump | overlay upload missing | per-platform icon push |

## 3. Functional tests

Covered by executed tests (source-level and unit/integration as far as this workspace allows):

- Event schema validation, property allowlists, deduplication, range maths, funnel stage math, visitor counting.
- Link destination validation, scheme rejection, loop prevention, redirect with UTM pass-through, disabled/unknown slug, tracking failure still redirects.
- Consent storage/read/withdrawal and GPC/DNT handling.
- Legal document registry: every published route maps to a canonical document with a version and effective date.
- Compliance API guards: unauthenticated → 401, cross-origin mutation → 403, invalid tab → 400, unknown ids → 404.
- Seasonal scheduling: window evaluation in a timezone, year wrap, manual override, off mode, default fallback, icon path resolution.

**Cannot be executed here** (no database, no session): migration 110 against Postgres, admin CRUD round-trips, seasonal activation persisting and manifest changing, privacy request submission storing a row, compliance evidence upload. Migration 110 was parsed and its statements asserted, but not applied anywhere. This is a verification gap, not a claim of success.

## 4. Security checks

| Check | Method | Result |
| --- | --- | --- |
| Admin endpoints require a master-admin session | route handlers call `adminSession()` first; tests assert 401 | Pass (source + tests) |
| Mutations are same-origin | `sameOrigin()` guard; tests assert 403 on foreign origin | Pass (source + tests) |
| Open redirect / unsafe scheme | destination validator + tests | Pass |
| Rate limiting | redirect 120/min, ingest 120/min | Pass (source) |
| Event payload abuse | allowlist, size and type checks, 204 on rejection | Pass (tests) |
| Sensitive data in analytics | no IP, no password/payment/message fields in schema | Pass (source review) |
| Tenant isolation | analytics tables are platform-scoped and master-only; new tables have RLS enabled and are revoked from `anon`/`authenticated` | Pass (migration review) |
| Live 401 on a running server | Not re-run this round (no admin session); previously verified on the deployed build | Not tested here |

## 5. Accessibility

- 4 violation classes found and fixed; post-fix scan reports zero violations on 10 desktop pages and 4 mobile pages.
- Found and fixed a real regression: `legal.css` was imported after the metadata export and was missing from prerendered HTML, so legal and consent styles were not loading in production builds.
- Not tested: keyboard-only traversal, NVDA/VoiceOver, 200% zoom, 768/1024 breakpoints, authenticated admin surfaces.

## 6. Responsive

- Checked at 390×844 and 1440×900 (layout plus axe). No horizontal overflow on scanned public pages after making the comparison table wrapper focusable.
- 768×1024 and 1024×768 were not reviewed.

## 7. Production safeguards honoured

- No deployment, no merge to `main`, no push this round.
- No Stripe product, price, webhook or billing flag touched; checkout remains disabled; pricing unchanged (Starter $9.99/$95.88, Professional $19.99/$191.88, Team $34.99/$335.88, additional seat $5/$48).
- No production migration run; migration 110 is additive and unapplied.
- No customer, appointment, subscription or billing record altered.
- No marketing communication sent.
- Seasonal branding not activated anywhere; the manifest currently resolves to the default icon because no database is configured.

## 8. Success criteria

| # | Criterion | Status |
| --- | --- | --- |
| 1 | Analytics Center integrated into Master Admin | Met (existing entry, ten views) |
| 2 | Website and app activity tracked accurately | Partial: page/pricing/CTA, registration, appointment creation only |
| 3 | Link creation, redirects, QR codes | Met |
| 4 | Campaign attribution to real conversions | Partial: only where a consented visitor id links them |
| 5 | Product/customer analytics on actual data | Partial: most product events not instrumented, shown as zero |
| 6 | Live activity | Met (event-derived, no fabricated rows) |
| 7 | System health | Partial: real probes and failures only, no uptime history |
| 8 | Compliance Center reflects outstanding requirements | Met structurally; evidence must be entered by the owner |
| 9 | Legal documents reflect real behaviour | Met in draft; requires counsel review |
| 10 | Privacy and consent controls | Met for first-party analytics |
| 11 | Accessibility audited and remediated with evidence | Partial: public pages clean, admin and manual passes outstanding |
| 12 | Seasonal icons preserve the logo | Met; 33 assets, original icon untouched, upload missing |
| 13 | Follows existing navigation | Met; two entries added to Platform, nothing renamed |
| 14 | Existing functionality intact | Met: 778/778 tests, build and typecheck pass |
| 15 | Available QA checks pass | Met for the checks listed above |
| 16 | No unauthorized production changes | Met |

## 9. Before production (owner)

1. Review the uncommitted diff; commit and merge on your own branch policy.
2. Apply migration 110 to a staging database, then exercise `/admin/compliance` and `/admin/branding/seasonal` with a real admin session.
3. Decide whether to instrument the remaining product events, and whether to schedule `scripts/analytics-maintenance.mjs`.
4. Send `docs/legal/*` to counsel; publish only after approval.
5. Decide on the two dependency advisories.
6. Confirm the seasonal schedule timezone before enabling scheduled mode.
7. Complete a manual keyboard and screen-reader pass, and scan the authenticated console.
