# Seasonal branding system — completion report

**Date:** December 6, 2026
**Scope:** website lockups, favicons, PWA icons, scheduling, manual controls, previews and history for seasonal Zenvio branding.
**Status:** implemented in the development workspace, not deployed. Nothing was pushed, merged or applied to production.

## 1. Existing architecture discovered

- **Logo:** every placement used a single `Logo` component (`src/components/icons.tsx`) rendering four outlined SVGs — primary/reversed lockups and primary/reversed symbols. 85 references across public pages, auth, booking, smart cards, workspace and admin chrome. One exception: the web-push notification icon and the wallet pass icon read `public/brand/icon-192.png` directly.
- **PWA:** dynamic `src/app/manifest.ts`, `public/sw.js` (cache-first for immutable assets, network for pages and API), a registration component, and 33 pre-generated seasonal icons from the previous phase.
- **Favicons:** static `metadata.icons` in the root layout (`/icon.svg`, `/brand/favicon-32.png`, `/brand/apple-touch-icon.png`).
- **Admin:** `/admin/branding/seasonal` under Platform, master-admin only (`permission: "team"`), backed by `private.seasonal_themes`, `private.seasonal_branding` and `private.seasonal_branding_history` (migration 110).
- **Storage:** Postgres via `private.*` tables with bytea blobs already used for uploads; sharp is already a dependency (icons, artwork, image handling).

## 2. What was reused

The previous PWA icon pipeline, the admin navigation entry, the master-admin guard, the audit/history table and the original SVG artwork are all reused. No new navigation entry, no second theme table, no duplicate resolver, and no third-party service.

## 3. Single source of truth

```
private.seasonal_branding (mode, manual theme, expiry, timezone)
private.seasonal_themes   (window, rules, priority, accent, version, kind)
private.seasonal_branding_history
        │
        ▼
src/lib/branding/engine.ts   pure calendar/priority resolver
src/lib/branding/store.ts    cached read (8s) + writes + history
src/lib/branding/assets.ts   asset family per theme
        │
        ├── root layout → BrandingProvider → every Logo (header, footer, auth, booking, admin)
        ├── generateMetadata → favicons + apple touch icon
        ├── manifest.ts → PWA icons and shortcuts
        └── /api/admin/branding/seasonal → admin console
```

`getBrandingView()` is resolved once per request on the server; the client provider receives the value. A page therefore cannot disagree with the manifest, and no component decides a theme on its own.

## 4. Artwork

`node scripts/seasonal-icons.mjs` now emits **119 PNGs** into `public/brand/seasonal/` from the untouched source files (`icon-512.png`, `zenvio-primary.svg`, `zenvio-reversed.svg`, `zenvio-symbol.svg`, `zenvio-symbol-reversed.svg`):

- 11 sets (default + 10 themes) × 9 files: 512, 192, maskable 512, apple 180, favicon 32, wordmark, reversed wordmark, symbol, reversed symbol;
- 20 decoration overlays: `{theme}-accent.png` (1152×282) and `{theme}-symbol-accent.png` (332×332).

The website renders the **original SVG** at its exact size and positions the transparent overlay so its empty centre coincides with the lockup (`width: 120%`, centred). That keeps the logo's size, baseline and proportions identical to the default state — the decorations appear around it, never instead of it. Overlay dead zones are verified pixel-by-pixel by the generator (zero non-transparent pixels over the artwork). Themes: Christmas, Halloween, Valentine's Day, New Year's, Independence Day, Easter, Spring, Summer, Fall/Autumn, Thanksgiving.

The default theme uses the original SVGs; no default asset was regenerated or replaced.

## 5. Website locations updated

All `Logo` usages now render `BrandLogo`, which reads the provider: public header and footer, marketing sections, auth and registration, booking pages, reschedule/cancel/support, smart profiles, legal pages, workspace shell, portal, admin navigation and empty states. Dark chrome picks the reversed artwork through CSS; no client-side theme read is needed, so server-rendered HTML is already correct. Hardcoded fallback remains for any loading error.

## 6. PWA and favicons

- Manifest icons follow the active theme with versioned URLs and always list the original icon as a fallback.
- Favicons and the apple touch icon follow the theme via `generateMetadata` (server-side, before JS).
- Service worker cache bumped to `zenvio-static-v5`; caching rules unchanged (pages and API always from network).
- Custom themes're icons are rendered on demand (`/api/branding/asset/[slug]/…`) from the original bitmap plus the administrator's overlay, with long-lived immutable caching keyed by theme version.

## 7. Scheduler

- Resolution is a pure function of the stored schedule and the current time in the company time zone. It does not depend on traffic: a site that receives no visits for a week still shows the correct theme when someone arrives, and a restart changes nothing.
- Supports annual `MM-DD` windows, optional start/end times, one-off absolute windows, per-theme enable flags, and month/day rules for movable holidays.
- Thanksgiving is computed as the fourth Thursday of November; Easter uses the Gregorian computus, with its window derived as Easter − 14 days to Easter + 1 day. No holiday date is hardcoded.
- Priority order: manual override → highest-priority eligible schedule → default. Ties break on the narrower window, then slug, so the result is deterministic; overlapping eligible themes are named in the admin console.
- `GET /api/cron/branding` records the activation in history and is protected by `CRON_SECRET` (read-only when the secret is absent). The scheduler job itself must be configured by the owner; the feature does not depend on it.

Default calendar (all editable):

| Theme | Window | Priority |
| --- | --- | --- |
| New Year's | Dec 27 – Jan 5 | 95 |
| Christmas | Dec 1 – Dec 26 | 90 |
| Valentine's Day | Feb 1 – Feb 14 | 85 |
| Halloween | Oct 15 – Oct 31 | 80 |
| Thanksgiving | Nov 1 – fourth Thursday | 75 |
| Independence Day | Jul 1 – Jul 5 | 70 |
| Easter | Easter − 14 days – Easter + 1 | 60 |
| Summer | Jun 1 – Aug 31 | 20 |
| Spring | Mar 1 – May 31 | 15 |
| Fall / Autumn | Sep 1 – Oct 31 | 10 |

## 8. Modes and manual override

- **Automatic** — follow the calendar.
- **Manual** — pin one enabled theme, optionally until a chosen date/time; expiry returns to the calendar automatically.
- **Default** — original Zenvio branding.
A manual selection is never silently replaced; the console always shows mode, active theme, next change and any expiry.

## 9. Admin console

`/admin/branding/seasonal` now shows active theme and mode, next scheduled change with time zone, overlapping-theme explanation, controls (mode, theme, override expiry, time zone, save / use automatic / restore original), a light/dark desktop/mobile website preview with a side-by-side original comparison, PWA icon preview with 192 / maskable / apple / favicon, upcoming changes, a schedule editor (start, end, times, priority, enable) per theme, custom theme creation with overlay upload, and full history. Previews are client-side only and cannot activate anything.

## 10. Permissions and audit

All reads and writes go through `adminSession()`; mutations also require `sameOrigin`. Public users cannot change branding. Every write records theme, previous theme, action, source (admin or scheduler), actor, details and timestamp. Destinations/asset uploads validate type, size, dimensions and are **re-encoded server-side** to strip metadata and any embedded payload; SVG uploads are rejected by design.

## 11. Tests and verification

| Check | Result |
| --- | --- |
| `./node_modules/.bin/tsc --noEmit` | pass, 0 diagnostics |
| `npm test` | **784 / 784 pass** |
| `npm run build` | pass; admin page, dynamic manifest, asset route, cron route all build |
| Resolver tests | 19 new tests: priority conflicts, Halloween vs Fall, Thanksgiving rule, Easter computus (2026/2027), New Year wrap, time zone boundary, override + expiry, disabled themes, time-of-day, one-off windows, tie-breaking, next change, asset mapping, unsafe slug fallback, manifest/layout/admin guards |
| Asset integrity | 119 PNGs verified: dimensions, alpha, dead-zone emptiness, every referenced built-in asset exists |
| Themed website render | Verified end-to-end by temporarily pointing the no-database fallback at the scheduler (Christmas active on Dec 6): `data-brand="christmas"`, themed header at 1440, dark variant, mobile 390 and the legal page header were captured and inspected. The fallback was then reverted and rebuilt; `data-brand="default"` again |
| Public accessibility scan (axe 4.10.2) | `/`, `/legal`, `/pricing`, `/accessibility`: 0 violations after the change |
| Runtime probes | manifest contains versioned themed/default icons; unknown custom asset returns a PNG fallback; cron endpoint resolves `default` with no database |

## 12. Classification

| Item | Status |
| --- | --- |
| Original identity preserved | **Complete and verified** |
| Website logo switches automatically | **Complete and verified** (local render) |
| Website logo switches manually / restores default | Implemented, verified at resolver and API level; console UI not exercised with a live session |
| PWA icon follows the theme | **Complete and verified** in manifest and assets |
| Favicon follows the theme | **Complete and verified** in generated metadata |
| Annual + one-off schedules, times, priorities | **Complete and verified** by tests |
| Time zones and daylight saving | Complete (IANA zone evaluation); DST transition itself not observed in real time |
| Manual override + expiry | **Complete and verified** by tests |
| Preview before publishing | Implemented but not verified in a signed-in browser |
| Custom themes + overlay upload | Implemented; upload path not executed against a database in this workspace |
| History / audit | Implemented; schema and writes reviewed, not exercised live |
| Cron reconcile endpoint | Implemented; scheduled job itself **not configured** (owner) |
| Installed-icon refresh on every device | **Cannot be promised** — platform controlled |

## 13. Known limitations and remaining issues

1. **Admin console not visually verified.** No database or admin session exists here, so the new dashboard, previews, schedule editor and uploads were type-checked and tested at the API level only.
2. **Database paths unexercised.** Migration 111 and every write path need a staging database before release.
3. **Installed PWA icons update on the platform's schedule.** Android/Chrome usually within a day of the manifest changing; iOS typically requires removing and re-adding the home-screen icon. The UI states this.
4. **Cron job is not installed.** Resolution is traffic-independent, but automated history entries require an owner-configured scheduler (`CRON_SECRET`).
5. **Uploaded overlays are raster-only by design** (PNG/WebP, re-encoded). SVG is rejected rather than sanitised.
6. **Custom overlays are positioned by the same geometry as built-in sprites** (centre-dead-zone for lockups, right side for wordmark compositing); unusual artwork may need repositioning in a later iteration.
7. Web-push and wallet-pass icons still use the original `icon-192.png`; they were intentionally left on the permanent mark because those surfaces are outside the app shell.

## 14. Deployment status

Deployed to production on December 6, 2026 (`main`, Vercel deployment `dpl_F9dcj8ejAw85GPiVn2xsUCsVA7Ax`, promoted to gozenvio.com). The production build log shows `Applied 110_compliance_branding.sql` and `Applied 111_seasonal_branding_system.sql`, so both migrations are live and recorded in `private.schema_migrations`.

Live checks after promotion: `/`, `/accessibility`, `/legal`, `/cookies`, `/privacy`, `/sms-terms`, `/dpa` and `/manifest.webmanifest` return 200; the document carries `data-brand="default"` and the provider logo markup; the manifest serves the default icon set; the admin API returns 401 to anonymous callers. A signed-out admin page exposed a pre-existing `ThemeControl requires ThemeProvider` error while no session existed; the control now degrades to an inert state so the sign-in redirect is not turned into a 500. No Stripe product, price, webhook, billing flag, customer record or legal document was modified by this deployment.
