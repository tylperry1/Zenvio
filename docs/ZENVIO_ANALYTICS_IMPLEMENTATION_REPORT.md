# Analytics implementation report

**Date:** December 6, 2026
**Scope:** the Analytics Center, first-party event infrastructure and the reports it produces. Link tracking has its own report.

## 1. Status summary

| Area | Status |
| --- | --- |
| Analytics Center shell, ten views, permissions | Implemented |
| First-party event ingestion (validated, idempotent, rate limited) | Implemented |
| Daily rollups and visitor/session deduplication | Implemented |
| Overview, website, acquisition, funnels, product, customers, revenue, live, health | Implemented |
| Consent gating, GPC/DNT | Implemented this round |
| Product instrumentation beyond registration and appointment creation | **Partial** — see §4 |
| Uptime history, billing interval mix, churn, coupons, free-to-paid | **Not implemented / unavailable** — see §6 |
| Production deployment of this round | **Not performed** (not authorized) |

## 2. Architecture

- Raw events: `private.analytics_events`, unique `event_id` for idempotency, indexed by date/name/business/visitor/session.
- Rollups: `private.analytics_daily` (day × event × dimension), `private.analytics_visitor_days`, `private.analytics_session_days`. Dashboards read rollups, never raw events, except for bounded link/funnel queries.
- Ingestion: `POST /api/analytics/collect` (public, same-origin, 120/min, always 204), allowlisted schemas in `src/lib/analytics/schema.ts`, batch size 20, ±48h window, no IP stored.
- Reports: `src/lib/analytics/reports.ts`, each returning explicit `available: false` plus a reason when the data cannot support the metric.
- Retention: 90 days by default (`private.analytics_settings`), purged by `private.purge_analytics()` and `scripts/analytics-maintenance.mjs` (not scheduled in this workspace).

## 3. Views

| View | Data source | Notes |
| --- | --- | --- |
| Overview | rollups + visitor days | totals, previous-period comparison, daily trend, definitions |
| Website | rollups by page/landing/source/referrer/device/browser/os/country | unique visitors exact per range; trend is daily uniques |
| Acquisition | channels, UTM source/medium/campaign | conversions only where attribution exists, otherwise `—` |
| Funnels | visitor + business stages | unit switch at registration is stated on the page |
| Product | feature events | zero until instrumented |
| Customers | profiles, subscriptions, appointments | activity-based health, advisory only |
| Revenue | `private.subscriptions.monthly_amount_cents` | MRR/ARR, plan mix, ARPB; no Stripe calls |
| Live activity | events + system events | polling feed with filters and pause |
| System health | DB probe, incidents, delivery failures | no invented uptime |
| Links | `private.tracked_links` and clicks | separate report |

## 4. Instrumentation actually emitting events

| Event | Where |
| --- | --- |
| `page_view`, `pricing_view`, `cta_click` | browser tracker (only after analytics consent) |
| `registration_completed` | better-auth `databaseHooks.user.create.after` |
| `appointment_created` | `/api/book` via `after()` |
| `link_clicked` | `/l/{slug}` redirect (GPC/DNT suppress it) |
| `system events` | delivery/provider failures recorded by existing code |

Everything else in the catalog (smart cards, CRM, calendar, messaging, team, billing) is declared and validated but **not wired to call sites**, so those reports read zero. This is shown as zero rather than estimated.

## 5. Consent and privacy

- Analytics is off until a visitor allows it (`zenvio_analytics_consent`); no `zv_vid` cookie or identifier is created before that.
- Global Privacy Control and Do Not Track always win, including in the link redirect (`Sec-GPC`, `DNT` headers).
- `/privacy-choices` changes the choice and clears the identifier; declining does not affect the product.
- Visitor ids are pseudonymous, never joined to browsing history by default; the Cookie Policy discloses the link-measurement edge case.
- No fingerprinting, no third-party analytics, no advertising technology, no stored IP addresses.

## 6. Metrics deliberately reported as unavailable

- Historical uptime percentages and per-route latency percentiles (no probe history).
- Billing interval mix, churn rate, coupon usage, free-to-paid conversion (not derivable from stored subscription rows).
- Revenue attribution per link (payments are not joined to link attribution).
- Email/SMS open or read rates (not measured).

Each appears as "Not tracked" / `—` with the reason, never as zero or an estimate.

## 7. Performance and safety

- Rollups are written set-wise in the same transaction as the event insert.
- Reports are date-bounded and indexed; CSV export caps rows.
- Ingestion and link recording are wrapped so a failure can never block booking, signup or a redirect.
- Live feed polls at 15s and pauses when the tab is hidden.

## 8. Verification

- `node --test tests/analytics.test.mjs` 18/18, `tests/analytics-page.test.mjs` 6/6, `tests/analytics-redirect.test.mjs` 6/6.
- Full suite: 778/778 including this round.
- Migration and every report query executed against Postgres (PGlite) in the earlier build; documented in `docs/ANALYTICS_CENTER.md`.
- Not verified: authenticated visual review of the console, and real production traffic volumes.
