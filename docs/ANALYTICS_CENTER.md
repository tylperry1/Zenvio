# Zenvio Analytics Center

First-party analytics for the Master Admin console: traffic, acquisition, funnels, product usage, customers, revenue, live activity, system health and tracked links.

Everything here is computed from records the platform actually holds. Where a number cannot be supported by verified data, the console shows **Not tracked** / **—** and says why. No metric is modelled, sampled or back-filled.

---

## 1. Features completed

**Analytics Center** at `/admin/analytics`, master-admin only, with ten URL-addressable views (bookmarkable, permission-checked on every request):

| View | What it answers |
| --- | --- |
| Overview | Platform totals, previous-period comparison, daily trend, metric definitions |
| Website | Page views, unique visitors, sessions, new/returning, top pages, landing pages, referrers, devices, browsers, OS, countries |
| Acquisition | Channels (direct/organic/social/referral/paid/email), tagged sources, mediums, campaigns, landing-page signups |
| Funnels | Visitor → pricing → signup → registration → verified → onboarding → published page → first appointment, with unit and drop-off |
| Product | Feature event counts, businesses per feature, weekly active businesses, multi-feature adoption, low adoption |
| Customers | New/total/verified/active/inactive businesses, published pages, retention cohorts (7/30/90-day), time to first booking, advisory account health |
| Revenue | MRR/ARR, paying businesses, ARPB, revenue by plan, billing events; explicit "not reported" list |
| Live activity | Polling feed with category filter, search, "load older", pause; severity, business, path, timestamp |
| System health | Live DB probe, incident counts by severity, recorded incidents, webhook/job/email/SMS failures |
| Link analytics | Create/manage tracked links, custom aliases, destinations, campaigns, QR, clicks, unique visitors, bots, attributed conversions |

**First-party collection**

- `POST /api/analytics/collect` — schema-validated batch ingestion, rate limited (120/min/IP), always answers `204`.
- Browser tracker (`src/components/analytics-tracker.tsx`) — page views, pricing views, CTA clicks; first-party cookie/local id; honours DNT and an opt-out flag; skips `/admin`, `/app`, auth and redirect routes.
- Server events — registration completed (auth hook) and appointment created (booking API). Fire-and-forget, never blocks the workflow.

**Tracked links**

- `/l/{slug}` redirect with 302, no-store, bot filtering, campaign pass-through and first-visit cookie.
- Admin CRUD at `/api/admin/analytics/links` (create, rename, destination change with audit log, enable/disable, expiry), QR at `/api/admin/analytics/links/qr`.
- First-touch and last-touch attribution stored per visitor; conversions deduplicated by `(link, event, touch, subject)`.

**Exports** — CSV for overview, website, acquisition, product, customers, revenue and links (`/api/admin/analytics/export`), master-admin only, formula-injection neutralised, every export written to the admin audit log.

---

## 2. Database changes

One migration: `postgres/migrations/108_analytics_center.sql` (nothing applied anywhere yet).

| Table | Purpose |
| --- | --- |
| `private.analytics_events` | Append-only events, unique `event_id` for idempotency, date/name/business/visitor/session indexes |
| `private.analytics_daily` | Daily pre-aggregation by (day, event, dimension, value, bot) — dashboards never scan raw events |
| `private.analytics_visitor_days` | One row per visitor/day/dimension for unique counts |
| `private.analytics_session_days` | One row per session/day for session counts |
| `private.tracked_links` | Slug, destination, campaign/source/medium, enable, expiry, creator |
| `private.tracked_link_clicks` | Click events including bot flag, device, country, referrer |
| `private.link_visitor_days` | Unique visitors per link/day |
| `private.link_attribution` | First and last link per visitor |
| `private.link_conversions` | Attributed conversions (unique per link/event/touch/subject) |
| `private.system_events` | Operational incidents with severity, route, status, duration, dedupe key |
| `private.analytics_settings` | Retention window (default 90 days) |
| `private.purge_analytics()` | Retention function; invoked by `scripts/analytics-maintenance.mjs` |

All tables are in `private`, have RLS enabled and are revoked from `public, anon, authenticated`, matching the existing schema. No existing table was altered, and no customer, booking or subscription data is duplicated.

---

## 3. New event types

Declared with property allowlists in `src/lib/analytics/schema.ts` (23 client/server events): `page_view`, `cta_click`, `pricing_view`, `signup_start`, `login_view`, `booking_page_view`, `smart_card_view`, `outbound_click`, `engagement`, `registration_started`, `registration_completed`, `email_verified`, `onboarding_completed`, `booking_page_created`, `booking_page_published`, `appointment_created`, `appointment_rescheduled`, `appointment_canceled`, `appointment_completed`, `smart_card_created`, `smart_card_published`, `smart_card_shared`, `smart_card_link_click`, `customer_created`, `customer_updated`, `customer_searched`, `customer_accessed`, `calendar_connected`, `calendar_synced`, `calendar_sync_failed`, `email_queued`, `email_accepted`, `email_delivered`, `email_failed`, `sms_queued`, `sms_accepted`, `sms_delivered`, `sms_failed`, `team_invited`, `team_invitation_accepted`, `seat_utilized`, `subscription_activated`, `subscription_canceled`, `subscription_upgraded`, `subscription_downgraded`, `payment_failed`, `invoice_paid`, `webhook_failed`, `job_failed`.

The catalog defines what *may* be recorded. Only the events listed under "Features completed" are emitted by existing workflows today; the rest are declared, validated and reported as zero until their call sites are added.

---

## 4. APIs created

| Route | Method | Access |
| --- | --- | --- |
| `/api/analytics/collect` | POST | Public, same-origin, rate limited, always 204 |
| `/l/[slug]` | GET | Public redirect, rate limited, never blocked by analytics |
| `/api/admin/analytics/live` | GET | Master admin |
| `/api/admin/analytics/links` | GET/POST/PATCH | Master admin, same-origin mutations, audited |
| `/api/admin/analytics/links/qr` | GET | Master admin |
| `/api/admin/analytics/export` | GET | Master admin, audited |

Modified: `src/lib/auth.ts` (registration hook), `src/app/api/book/route.ts` (booking event), `src/lib/admin-console-nav.ts`, `src/lib/admin-views.ts`, `src/app/layout.tsx` (tracker), `tests/admin-console-nav.test.mjs` (seven groups).

---

## 5. Analytics pages created

`/admin/analytics` plus `?tab=website|acquisition|funnels|product|customers|revenue|live|health|links`, each a server-rendered view inside the existing `AdminFrame` / `AdminTabs` / `AdminPageHeader` chrome, with the shared UTC range picker (presets + custom dates) and CSV export links. New CSS is scoped to `.an-*` and uses the existing design tokens; the page also works in dark mode.

---

## 6. Tests executed and results

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `npx tsc --noEmit` | pass (0 errors) |
| Unit tests | `node --test tests/analytics.test.mjs` | 18/18 pass |
| Page routing/permissions | `node --test tests/analytics-page.test.mjs` | 6/6 pass |
| Redirect route | `node --test tests/analytics-redirect.test.mjs` | 6/6 pass |
| Full suite | `npm test` | **659 pass / 0 fail** |
| Production build | `npm run build` | pass; `/admin/analytics`, `/l/[slug]`, `/api/analytics/collect` and the four admin analytics routes built |
| Migration + SQL | PGlite (real Postgres, WASM) | migration applied; all ten report queries, ingestion rollups and link flows executed |

The PGlite run found and fixed three real defects before hand-off: a visitor-rollup condition that skipped the `total` dimension, a campaign query reading a non-existent column, and a landing-page CTE using the wrong column. It also confirmed: replay of the same batch leaves counts unchanged (5 events / 5 visitors), bot clicks are stored but excluded, disabled links 404, and conversions attribute once.

Not executed (and not claimed): authenticated browser QA, mobile viewport checks, load testing, and the existing Playwright suites (`qa.browser.mjs`, `release.browser.mjs`) which need a live database and session.

---

## 7. Security and privacy

- **Master admin only.** The page calls `requireAdminPage()` with no permission, so no staff grant opens it; every admin API calls `adminSession()` with no permission. Staff users are redirected.
- **No client-trusted identity.** `business_id`/`user_id` on client events are never accepted — the collector writes only what it can derive (user agent, CDN country, referrer host). Server events carry ids from the server workflow.
- **Validation.** Event name, properties and types come from a closed allowlist; the batch is capped at 20; events more than 48 hours from now are rejected; paths, tokens and campaign values are length-limited and sanitised.
- **No personal data.** No passwords, tokens, message contents, payment data, full referrer URLs, or emails. Referrers are reduced to a host; IPs are used only for rate limiting, never stored.
- **Open-redirect protection.** Destinations are https-only or internal paths; `javascript:`, `data:`, protocol-relative URLs, credentials in URLs, localhost, `.local`/`.internal` and private IP ranges are refused; `/l/` destinations are refused (no loops).
- **Rate limiting.** 120/min per IP on ingestion and redirects; excess requests are dropped (ingestion) or redirected without counting (links).
- **Tenant isolation.** Analytics rows are never exposed to tenant surfaces; the console is platform-wide and owner-only.
- **Retention and deletion.** Configurable window (default 90 days) enforced by `private.purge_analytics()`; account deletion cascades through the `business_id`/`user_id` foreign keys (`on delete set null` keeps aggregates, removes the link to the person).

**Consent:** analytics is off until a visitor allows it. A consent notice records `zenvio_analytics_consent` (`granted`/`denied`), `/privacy-choices` changes the choice and clears the identifier, and `Do Not Track` / `Global Privacy Control` always suppress measurement. Declining does not affect sign-in, booking, portals, payments or messaging. See the Cookie and Tracking Policy at `/cookies`.

---

## 8. Performance considerations

- Dashboards read `analytics_daily`, `analytics_visitor_days` and `analytics_session_days`, not the raw event table.
- Rollups are written set-wise per batch (three statements regardless of batch size), inside a transaction with the raw insert.
- Raw-event queries are limited to date-bounded, indexed paths (product adoption, funnels, link attribution) and capped with `LIMIT`.
- Unique visitors are exact per range (distinct ids), not estimates; the overview trend is explicitly labelled as daily uniques so it is not read as a range total.
- Live feed uses polling (15s, paused when hidden) with a keyset cursor; no per-admin database connection.
- CSV export is capped by the existing report limits (200 links, 15 pages, etc.).

---

## 9. Features partially implemented

- **Server instrumentation is a subset.** Registration and appointment creation are wired. The catalog covers smart cards, CRM, calendar, messaging, team and billing, but those call sites are not instrumented yet, so their reports read zero.
- **Funnels are honest but split.** Stages 1–3 count visitors, 4–8 count businesses; stage 3→4 conversion is deliberately not calculated because visitor identity is not joined to a new account without a recorded link.
- **Acquisition conversion** appears only where a visitor id was linked to an account; otherwise the rate is `—`, not `0%`.
- **System health** reports this request's probe, recorded incidents and delivery failures. Per-route latency is only recorded where a route reports it.
- **Bot filtering** uses user-agent matching; it is deliberately conservative and flags rather than silently discards.

## 10. Features not implemented

- Historical uptime percentages (no probe history exists).
- Billing interval mix, churn rate, coupon usage and free-to-paid (not derivable from stored subscription records).
- Consent-management UI and region gating.
- Scheduled retention/cron (function and script exist; no schedule added).
- Per-business (tenant-facing) analytics — intentionally out of scope; this is a platform console.
- Email verification and subscription-change events (no safe, existing hook was used this pass).

---

## 11. Owner configuration required

1. **Apply migration 108** in each environment: `npm run db:migrate` (dev/staging first, then production through the normal release process).
2. **Schedule retention**: run `node scripts/analytics-maintenance.mjs` daily (add to the existing cron configuration).
3. **Consent review**: confirm whether a consent banner or region-specific opt-in is required before enabling visitor tracking publicly. The opt-out flag and DNT support are in place but not a substitute for legal review.
4. **Country data**: country reporting depends on the hosting CDN sending `x-vercel-ip-country`; without it, geography stays empty.
5. **Review the consent model with counsel**: the tracker is consent-gated and honours GPC/DNT, but the `/l/{slug}` redirect can still record a first-visit click before a choice exists (see the Cookie and Tracking Policy).

## 12. Remaining launch blockers

- Migration not yet applied anywhere; the console renders an error panel, not fake data, until it is.
- No authenticated browser QA or mobile check has been run in this workspace (no database or session).
- Server-side instrumentation coverage must be extended before the product and communications reports are meaningful.
- Production traffic volumes have not been load-tested.

---

## 13. Where this work exists

| Layer | Status |
| --- | --- |
| Workspace | Implemented on branch `freebuff/bb1c2a20a5241ae0ac361af5` — **uncommitted** |
| GitHub | Not committed, not pushed, no PR |
| Deployed code | Not deployed |
| Production functionality | None — no migration applied, no deploy, no billing or Stripe change |

Nothing in this change enables checkout, alters a price, modifies a Stripe object or webhook, changes a feature flag, or deletes data.

## 14. Fix: Analytics Center failed to render (December 6, 2026)

The console rendered the admin error boundary ("We couldn’t open that admin screen") instead of any analytics view. The overview, revenue and links views called `usd()` imported from `src/components/ds.tsx`, which is a `"use client"` module. A Server Component can render a client module's components, but it cannot invoke a plain function exported from one: React hands the server a client reference and the call throws at render time — after the page's `try/catch` around the report, which is why the error boundary appeared instead of the "This report could not load" panel. It reproduces as `Attempted to call usd() from the server but usd is on the client`.

`usd` now lives in `src/lib/format.ts` (no `"use client"`), `src/components/ds.tsx` re-exports it for client code, and the three server views import it from `@/lib/format`. A local Next probe confirmed the old pattern returns 500 with that error and the new import returns 200. A test pins the server-safe import so a future edit cannot move currency formatting back behind the client boundary.
