# Zenvio Analytics and Tracking Audit

- Audit date: 2026-12-06
- HEAD `03be42e`; method: static source review, SQL review, anonymous production GETs
- No production database, no signed-in owner account, and no analytics export was available
- No tracking event was injected into production; all dynamic statements below are read-only or static

## 1. What is measured, and from where

| Surface | Storage | Ingestion | Dedupe / throttle | Owner-visible claims |
|---|---|---|---|---|
| Booking page views | `private.booking_page_views` | `POST /api/marketing/visit` (same-origin, per-host) | 20/hour per IP+host | Views, sources, daily trend |
| Booking conversions | `private.booking_sources` joined to `public.bookings` | Written at booking creation from client attribution | One row per booking (`ON CONFLICT DO NOTHING`) | Conversion by source/campaign, "untracked" bookings |
| Smart profile / card / QR views | `private.smart_profile_views` | `recordProfileView` | 20/hour per client key+profile | Profile views |
| Profile actions / leads | `private.smart_profile_actions`, `private.smart_profile_leads` | `recordProfileAction`, lead submission | 10/hour per action+client+profile | Clicks, leads |
| Attribution detail | `private.smart_profile_attribution` | Same calls | Unique per profile/day/channel/event/card/tag | Channel + card/NFC source |
| Subscription MRR | `private.subscription_revenue_snapshots` | Stripe webhook / reconciliation | Upsert per user | Verified vs estimated revenue |
| Provider costs | provider usage tables | provider webhooks / records | reservations + reconciliation | actual / estimated / forecast labels |
| Video usage | `private.daily_participant_usage` | Daily signed participant events | room-level rows | `complete:false`, estimates only |

No third-party analytics script (Google Analytics, Meta pixel, Segment, PostHog, etc.) was found in
`src/`. Tracking is first-party, server-side, and aggregate-only. No visitor identifier is stored for
booking page views.

## 2. Findings

### AN-01 — Views are not bot-filtered, so conversion rates can be silently deflated
- **Severity:** MEDIUM
- **Category:** Analytics data integrity
- **Component:** `src/app/api/marketing/visit/route.ts`, `src/lib/marketing.ts`,
  `src/lib/smart-cards.ts` (`recordProfileView`)
- **Description:** Neither booking-page views nor smart-profile views inspect `User-Agent`, known
  crawler ranges, or `navigator.webdriver`. Any client that executes the page and posts the same-origin
  view event is counted, including search crawlers that render JavaScript, link-preview fetchers, and
  uptime monitors that execute scripts.
- **Evidence:** `grep -rn 'bot|crawler|user-agent|userAgent' src/app/api/marketing src/app/api/smart-profiles
  src/lib/marketing.ts src/lib/smart-cards.ts` returns no matches. The only control is
  `allowRequest("booking-view", ip+host, 20, 3600)` and the analogous smart-view throttle.
- **Reproduction (static / safe dynamic):** run a headless browser against a public booking page 20
  times from one IP; views increase by up to 20 in the hour with no booking. A crawler farm with
  distinct IPs is not bounded by the per-IP throttle.
- **Actual vs expected:** Expected business analytics to exclude non-human traffic or clearly label
  gross views. Actual: gross raw views presented as the conversion denominator.
- **Impact:** Owners see lower conversion than reality and may misjudge marketing or page changes.
  No financial, security, or tenant-isolation impact.
- **Recommended correction:** Classify obvious bots at ingestion (UA + `Sec-Fetch-Mode` +
  `navigator.webdriver` signal), store a `bot` boolean, and exclude bots from the conversion
  denominator while retaining gross counts. Label the metric "views (includes bots)" until then.
- **Verification:** Confirmed by static analysis. No production event injection was performed.
- **Remediation:** Open.

### AN-02 — Day buckets are UTC while businesses operate in local timezones
- **Severity:** LOW
- **Category:** Reporting correctness / timezone
- **Component:** `src/lib/marketing.ts`, `src/lib/smart-cards.ts`, `src/app/api/smart-profiles/route.ts`,
  `src/components/marketing-center.tsx`
- **Description:** All daily keys use `(now() AT TIME ZONE 'UTC')::date`. The marketing chart formats
  labels with `timeZone: "UTC"` but the surrounding copy does not state that the reporting day is UTC.
  A business in UTC-8 sees Monday's activity split across two labels near local midnight.
- **Evidence:** `src/lib/marketing.ts:63,86`; `src/lib/smart-cards.ts` view/attribution inserts;
  `src/components/marketing-center.tsx:353`.
- **Impact:** Small day-boundary misattribution; totals over a 7/30/90-day window remain correct.
  Owners comparing to another tool can see apparent discrepancies.
- **Recommended correction:** Store UTC (correct) and render day buckets in the workspace timezone, or
  explicitly label the axis "UTC day".
- **Verification:** Confirmed (static).
- **Remediation:** Open.

### AN-03 — Attribution is client-declared and can be spoofed
- **Severity:** LOW
- **Category:** Tracking integrity
- **Component:** `src/lib/marketing.ts` (`cleanAttribution`, `recordPageView`),
  `src/app/api/marketing/visit/route.ts`
- **Description:** `source`, `medium`, and `campaign` come from the browser payload. The server
  sanitizes token shape and validates the referrer host, but any visitor can post an arbitrary
  `source=google&campaign=brand` for a host and create attributed views and, at booking time,
  attributed conversions. There is no signed campaign token or server-side referrer requirement.
- **Evidence:** `cleanAttribution` accepts `input.source` when it matches a 40-character token;
  `recordPageView` stores that value. `recordBookingSource` takes the same client attribution.
- **Impact:** Campaign reports are advisory, not auditable. An owner or competitor can pollute
  attribution. Standard first-party UTM limitation, but the UI does not say "self-reported".
- **Recommended correction:** Prefer `document.referrer` server-side derivation for source; for paid
  campaigns, sign the campaign token at link creation and verify it. At minimum label the report
  "self-reported attribution".
- **Verification:** Confirmed (static).
- **Remediation:** Open.

### AN-04 — Smart Card "views" are throttled impressions, not unique visitors
- **Severity:** INFORMATIONAL
- **Category:** Metric definition
- **Component:** `src/lib/smart-cards.ts`, `src/components/identity-analytics.tsx`
- **Description:** Counting is 20 impressions per hour per client key+profile, with no persistent
  visitor ID. The UI says "Deduplicated hourly per visitor where practical", which is accurate. It is
  not a unique-visitor metric and should not be compared with tools that report uniques.
- **Impact:** None beyond interpretation; privacy-positive.
- **Recommended correction:** Keep the wording, or rename the KPI to "profile impressions".
- **Verification:** Confirmed (static).
- **Remediation:** None required.

### AN-05 — Conversion attribution only counts bookings with a recorded source, and says so
- **Severity:** INFORMATIONAL (positive control)
- **Category:** Analytics honesty
- **Component:** `src/lib/marketing.ts` (`sourceReport`), `src/app/api/smart-profiles/route.ts`
- **Description:** The source report returns an explicit `untracked` count for bookings with no
  `booking_sources` row, and the identity conversion query only counts sources
  `smart-card`, `nfc`, `qr`. The UI states that conversions require verified booking rows. No
  fabricated conversion is added when attribution is missing.
- **Verification:** Confirmed (static).
- **Remediation:** None.

### AN-06 — MRR avoids fabricated numbers when provider data is incomplete
- **Severity:** INFORMATIONAL (positive control)
- **Category:** Revenue analytics
- **Component:** `src/lib/launch/revenue.ts`, `src/lib/financial-intelligence.ts`
- **Description:** MRR is computed from actual Stripe item amounts and intervals; discounts, mixed
  currencies, metered prices, or non-integer amounts set `complete:false` and `mrrCents:null`. The
  financial-intelligence path distinguishes `verified` (snapshot), `actual` (recorded monthly amount),
  `estimated` (v4 list price only when Stripe has not recorded an amount), and `unknown` — it never
  invents v3 or legacy revenue.
- **Verification:** Confirmed (static).
- **Remediation:** None.

### AN-07 — Video usage is explicitly partial and estimated
- **Severity:** INFORMATIONAL (positive control)
- **Category:** Usage analytics
- **Component:** `src/lib/launch/daily-usage-query.ts`
- **Description:** The response sets `complete:false` and a coverage string stating that only reported
  participant-left events are included, costs are estimates at the recorded rate, and reservations
  remain in force. This matches the implementation.
- **Verification:** Confirmed (static).
- **Remediation:** None.

### AN-08 — Provider cost reporting distinguishes actual, estimated, and forecast
- **Severity:** INFORMATIONAL (positive control)
- **Category:** Financial analytics
- **Component:** `src/lib/financial-intelligence.ts`, `src/lib/provider-economics.ts`
- **Description:** Cost rows carry a classification per column and surface unreconciled event counts,
  last sync, and last error. Planning budgets are labelled as planning costs in the catalog source.
- **Verification:** Confirmed (static).
- **Remediation:** None.

## 3. Tenant separation (analytics-specific)

Every analytics query reviewed scopes by `user_id`/`owner` from the session (`/api/smart-profiles`
uses `p.user_id=$1`; marketing reports use `s.user_id=$1` / `b.user_id=$1`). No analytics endpoint
accepts a customer-supplied owner id. Cross-tenant analytics access was **not** dynamically tested
(no second account/database). Static review found no missing owner filter in the analytics queries
inspected; this is not proof for the whole 163-route API.

## 4. Not verified

- No events were generated and no stored row was read; correctness of counters at scale is unverified.
- Bot classification, deduplication behavior under concurrent requests, and retention/purge behavior
  were not executed against a database.
- Production analytics dashboards were not viewed with an owner session.
- Whether the marketing visit beacon fires on every public booking page (client component) was not
  exercised in a browser.
- No consent-gated analytics behavior was tested; the view counters store no personal identifier.

## 5. Verdict

Analytics are first-party, aggregate, honestly labelled for revenue and video, and do not fabricate
conversions. The material weakness is **AN-01**: gross views without bot exclusion feed conversion
reporting, and **AN-02/AN-03** limit interpretability. None of these are release-blocking security
issues, but AN-01 should be fixed before owners make spend decisions on the conversion rate.
