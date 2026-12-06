# Link analytics report

**Date:** December 6, 2026
**Scope:** tracked links, redirects, QR codes, click measurement and conversion attribution.

## 1. Status

| Capability | Status |
| --- | --- |
| Create, rename, retarget, enable/disable, expire links | Implemented |
| Custom aliases (`/l/{slug}`) | Implemented |
| UTM source/medium/campaign fields | Implemented |
| QR generation | Implemented (server-side SVG/PNG endpoint) |
| Click recording, unique vs total clicks, bots separated | Implemented |
| First-touch and last-touch attribution | Implemented |
| Conversion attribution to registration/booking | Implemented where a visitor id is linked |
| Revenue attribution | **Not implemented** (no verified join between payments and link attribution) |
| Both entry points sharing one data set | Implemented (single `private.tracked_links`; analytics Links view) |

## 2. Data model

- `private.tracked_links`: slug, internal name, destination, source/medium/campaign, enabled, expiry, created/updated metadata.
- `private.tracked_link_clicks`: link, timestamp, visitor id (nullable), referrer host, device, browser, OS, country code, bot flag, destination snapshot.
- `private.link_visitor_days`: unique visitors per link per day.
- `private.link_attribution`: first and last touched link per visitor.
- `private.link_conversions`: one row per (link, event, touch, subject) so a conversion cannot be counted twice.

## 3. Redirect behaviour

- `GET /l/{slug}` resolves the link first, then records; a recording failure still returns the 302.
- Destination rules: https only, or an internal `/path`; `javascript:`, `data:`, protocol-relative URLs, credentials in URLs, localhost, `.local`/`.internal`, private IP ranges and other `/l/` links are rejected.
- Campaign parameters are passed through, `zv` and the visitor cookie key are stripped.
- 302, `no-store`, referrer policy set; 120/min per address; invalid or disabled slugs return 404 with no redirect.
- Global Privacy Control and Do Not Track suppress recording and the visitor cookie.
- Destination changes are audited in `private.admin_audit_log`.

## 4. Bot and preview filtering

User-agent classification flags crawlers, social preview fetchers, security scanners and obvious automation. Flagged clicks are stored with `is_bot = true` and excluded from human click and visitor counts. Because classification is heuristic, the report shows bots separately rather than silently dropping the rows.

## 5. Attribution rules

- A visit records first touch if the visitor has none, and always updates last touch.
- Registration or booking converts only when the visitor id is present and matches a recorded attribution; otherwise the conversion is `—`.
- Both touches are stored; the UI states which one a number uses rather than blending them.
- Attribution respects consent: no visitor id means no attribution.

## 6. Reporting

Per link and per campaign: total clicks, unique visitors, returning clicks, trend, device and country mix, bot count, conversion counts and rates. CSV export is available from the Analytics Center. Every number is derived from the tables above; no synthetic values.

## 7. Security review

| Check | Result |
| --- | --- |
| Open redirect | Rejected: destination validation plus internal-path handling |
| Unsafe schemes | Rejected (`javascript:`, `data:`, etc.) |
| Redirect loops | Rejected (`/l/` destinations refused) |
| Rate limiting | 120/min per address |
| Tenant isolation | Links are platform-level and master-admin only; no tenant data in redirect responses |
| Sensitive data exposure | No IP storage, no cookies beyond the random visitor id, no private ids in the URL |
| Audit | Creation, destination changes and status changes recorded with actor |

## 8. Known gaps

- No automatic malware/phishing reputation check on destinations; validation is structural, and destinations are admin-created.
- No per-link revenue attribution.
- Bot classification cannot catch every preview fetcher; those clicks are flagged, not guaranteed excluded.
- Link creation exists only in the Analytics Center; there is no separate marketing campaign surface in the product today (documented in the navigation report).

## 9. Verification

- `tests/analytics-redirect.test.mjs` 6/6: valid redirect with UTM pass-through, visitor cookie, disabled/unknown → 404, invalid slug, tracking failure still redirects, internal destination resolution.
- `tests/analytics.test.mjs` covers destination validation, slug rules, attribution and bot separation (18/18).
- QR endpoint returns an image for an existing link and 404 for an unknown slug (covered in the analytics suite).
- Not verified: real-world click volumes, or a browser walk-through of the Links admin view (requires a session).
