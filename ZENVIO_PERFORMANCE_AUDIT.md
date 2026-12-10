# Zenvio — Performance Audit

**Audit date:** 2026-12-06
**Commit reviewed:** `03be42e` (branch `freebuff/7b634b9f79b7a73c242fdc3a`)
**Production probed:** https://gozenvio.com (anonymous, read-only) — **serves an older build than HEAD**
**Method:** production build output, static source review, anonymous HTTPS samples. No load testing, no database access, no authenticated pages, no Lighthouse/Core Web Vitals field data.

## 1. Scope and limitations

Verified:

- `npx next build` succeeded locally in 3.3 min (`artifacts/audit/build.log`).
- Next.js build-reported per-route "First Load JS" sizes.
- Uncompressed production HTML sizes and three TTFB samples per public page.
- Source review of query limits, connection pooling, polling, image handling, fonts and caching headers.

Not verified (no authorized environment):

- Authenticated workspace, admin console, inbox/calendar/analytics screens.
- Database execution plans, index usage, real query latency, connection-pool saturation.
- Any load, stress, soak or concurrency test.
- Real-user Core Web Vitals (LCP/INP/CLS), Lighthouse scores, mobile field data.
- Production is not built from HEAD, so local build numbers and production behavior can diverge.

All timings below are **laboratory samples from a single cloud VM**, not field data. They are indicative only.

## 2. Measured evidence

### 2.1 Build output (local, HEAD)

| Metric | Value |
|---|---|
| Build result | success, compiled in 3.3 min |
| Shared First Load JS | 103 kB |
| Largest route bundles (build-reported First Load JS) | `/admin/operations` 179 kB, `/app/documents` 153 kB, `/app/clients` 151 kB, `/app/inbox` 144 kB, `/portal/[token]` 133 kB, `/book/[host]/[event]` 133 kB |
| Marketing routes | `/` 118 kB, `/pricing` 118 kB, `/sign-in` 112 kB |
| Font | `next/font/google` Inter, `display: swap`, self-hosted preload (good) |

### 2.2 Production response sizes (uncompressed, anonymous)

| Route | HTML bytes | TTFB samples (3) | Median |
|---|---|---|---|
| `/` | 118,324–118,367 | 1.328 s / 0.607 s / 0.541 s | 0.607 s |
| `/pricing` | 38,740–38,783 | 0.760 s / 0.387 s / 0.502 s | 0.502 s |
| `/sign-in` | 23,796 | 0.281 s / 0.369 s / 0.208 s | 0.281 s |

An earlier single sample recorded `/pricing` at 1.54 s, showing meaningful variance between cold and warm requests. These numbers say nothing about p75/p95 under real traffic.

### 2.3 Source-level indicators

- `src/lib/db.ts:10` — pool `max: 5`, `idleTimeoutMillis: 10000`, `connectionTimeoutMillis: 15000`, `statement_timeout: 15000`.
- 7 polling/streaming sites (`setInterval` + SSE endpoints): workspace 8 s fallback / 60 s live, visitor support 5 s / 30 s, client portal 8 s / 60 s.
- 83 heuristic matches of `await` within a few lines of `for (const …)` in `src/app/api` and `src/lib` — a risk indicator, not proof of N+1.
- Large result caps: `/api/clients` export `LIMIT 50000` (`src/app/api/clients/route.ts:26`), admin activity export `LIMIT 5000` (`src/app/api/admin/activity/route.ts:109`), ranged bookings `LIMIT 1000` (`src/app/api/bookings/route.ts:43`).
- Only one file imports `next/image`; 17 raw `<img>` elements, several without `width`/`height` (profile cover/avatar in `profile-experience.tsx`, booking profile, business profile).
- 162 `@media` rules across app CSS; 18 `prefers-reduced-motion` blocks.
- Public pages are served `Cache-Control: private, no-cache, no-store`, so no CDN page caching; static assets are content-hashed and cacheable.
- `/pricing` renders dynamically (ƒ) despite being public and largely static.

## 3. Findings

### PERF-01 — Heavy authenticated route bundles
- **Severity:** MEDIUM
- **Category:** Front-end performance
- **Component/routes:** `/admin/operations` (179 kB), `/app/documents` (153 kB), `/app/clients` (151 kB), `/app/inbox` (144 kB)
- **Evidence:** build table in `artifacts/audit/build.log`.
- **Actual vs expected:** these routes ship 1.4–1.7× the 103 kB shared baseline; acceptable for admin tools, but on mid-range mobile and slow networks this delays interactivity. Expected: keep route JS near the baseline by lazy-loading heavy panels.
- **Impact:** slower TTI/INP on the most frequently used operational screens.
- **Reproduction:** `npx next build` and inspect the route table.
- **Recommended correction:** profile these four routes with the Next bundle analyzer; dynamically import heavy panels (calendar, charts, document preview) behind interaction/`next/dynamic`. Re-measure before/after.
- **Verification status:** Confirmed (build artifact); runtime impact Not tested.
- **Remediation status:** Not started. Likelihood: high. Impact: medium.

### PERF-02 — Probable N+1 and sequential-await query patterns
- **Severity:** MEDIUM
- **Category:** Backend performance
- **Component:** `src/app/api/**`, `src/lib/**`
- **Evidence:** 83 heuristic `await`-inside-loop matches, e.g. admin user deletion loops (`src/app/api/admin/users/route.ts:120`); multiple sequential `db.query` calls per request (portal, clients, calendars).
- **Actual vs expected:** some requests issue queries serially where a single joined/batched query would do. Without `EXPLAIN` data this is Probable, not confirmed N+1.
- **Impact:** avoidable latency and pool occupancy under concurrency (pool max 5).
- **Recommended correction:** instrument query counts per route in staging; convert verified hot paths to `Promise.all` or set-based SQL. Do not refactor blindly.
- **Verification status:** Probable — static heuristic only; no runtime profiling.
- **Remediation status:** Not started.

### PERF-03 — Short-interval polling on mobile
- **Severity:** MEDIUM
- **Component:** `app-shell.tsx:146`, `visitor-support.tsx:128`, `client-portal.tsx:97`
- **Evidence:** 8 s / 5 s fallback polls while the tab is visible; SSE stream endpoints exist and reduce frequency to 30–60 s when live.
- **Actual vs expected:** polling stops when hidden (good), but a 5 s support poll and 8 s workspace poll still cost battery, radio wakeups and serverless invocations on long-lived mobile sessions. Expected: event-driven SSE with backoff, polling only as a degraded fallback.
- **Impact:** battery/data usage and needless function invocations; cost at scale.
- **Recommended correction:** prefer SSE; use exponential backoff with jitter when the stream is disconnected; lengthen the fallback interval.
- **Verification status:** Confirmed by source.
- **Remediation status:** Not started.

### PERF-04 — Very large synchronous result caps
- **Severity:** LOW
- **Component:** `/api/clients` (`LIMIT 50000`), `/api/admin/activity` (`LIMIT 5000`), `/api/bookings?range` (`LIMIT 1000`)
- **Evidence:** `src/app/api/clients/route.ts:26`, `src/app/api/admin/activity/route.ts:109`, `src/app/api/bookings/route.ts:43`.
- **Actual vs expected:** CSV/export-style requests can materialize tens of thousands of rows in one serverless invocation. Expected: streamed exports or chunked pagination with a hard cap.
- **Impact:** memory spikes, 15 s statement timeout risk, slow responses for large accounts.
- **Recommended correction:** stream CSV responses; cap export size and queue larger exports.
- **Verification status:** Confirmed by source; production memory behavior Not tested.
- **Remediation status:** Not started.

### PERF-05 — Pool sizing and blocking risk unmeasured
- **Severity:** LOW
- **Component:** `src/lib/db.ts:10`
- **Evidence:** pool `max: 5` per instance, 15 s connection timeout and 15 s statement timeout.
- **Actual vs expected:** safe against runaway queries, but with 163 API routes and sequential queries per request, five connections can queue under bursts. Expected: measured pool wait metrics and a documented concurrency budget.
- **Impact:** tail latency during traffic spikes; possible 503s from connection timeouts.
- **Recommended correction:** add pool wait/queue metrics and load-test a representative workspace; tune `max` against the database plan.
- **Verification status:** Potential risk — no metrics or load test.
- **Remediation status:** Not started.

### PERF-06 — Public pricing route is dynamic and uncached
- **Severity:** LOW
- **Component:** `/pricing`
- **Evidence:** build marks `ƒ /pricing`; production sends `Cache-Control: private, no-cache, no-store`; TTFB samples 0.39–1.54 s.
- **Actual vs expected:** public marketing pricing could be statically rendered or revalidated like `/privacy` and `/terms`. Expected: static/ISR with a short revalidate, or explicit cache headers at the edge.
- **Impact:** slower first view and higher origin load for a high-traffic public page.
- **Recommended correction:** render the public catalog at build/ISR with revalidation when prices change; keep authenticated checkout dynamic.
- **Verification status:** Confirmed (route mode + headers); cacheability depends on launch-controls/banner requirements.
- **Remediation status:** Not started.

### PERF-07 — Images lack intrinsic dimensions
- **Severity:** LOW
- **Component:** profile/booking/marketplace `<img>` elements
- **Evidence:** 17 raw `<img>`, e.g. `src/components/profile-experience.tsx` cover/avatar, `src/components/booking-profile.tsx` cover/logo, `src/components/marketplace.tsx` product image.
- **Actual vs expected:** most are lazy-loaded, but several omit `width`/`height`, so the browser cannot reserve space before decode. Expected: fixed aspect-ratio containers or intrinsic dimensions.
- **Impact:** cumulative layout shift (CLS) on public profile/booking pages.
- **Recommended correction:** add explicit dimensions or CSS `aspect-ratio` placeholders; consider `next/image` for the largest hero/cover images.
- **Verification status:** Confirmed by source; CLS impact Not measured.
- **Remediation status:** Not started.

### PERF-08 — Positive observations
- **Severity:** INFORMATIONAL
- Fonts self-hosted via `next/font` with `display: swap` and preload.
- Service worker caches only hashed static assets and brand images, never pages/APIs.
- Public HTML is served `no-store` with `Vary` correct for RSC; no accidental shared caching of private data.
- Shared JS held to 103 kB across 77 routes.

## 4. Not performed

- No Lighthouse, WebPageTest, CrUX or RUM measurement.
- No authenticated route timing, no database `EXPLAIN ANALYZE`, no index review.
- No load/stress/soak testing; no concurrency or pool-saturation test.
- No mobile-device network throttling.
- No measurement of the deployed (older) build's bundles; production and HEAD differ.

## 5. Recommended next measurements

1. Add RUM for LCP/INP/CLS on `/`, `/book/*`, `/app`, `/app/calendar`, `/app/inbox`.
2. Instrument per-route SQL query counts and pool wait time in staging.
3. Bundle-analyze the four largest authenticated routes.
4. Load-test one realistic workspace (50 concurrent users) before paid launch.
