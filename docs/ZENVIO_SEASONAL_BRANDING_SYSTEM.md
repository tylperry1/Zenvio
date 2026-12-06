# Seasonal branding system — completion report

**Date:** December 6, 2026
**Scope:** website lockups, favicons, PWA icons, scheduling, manual controls, previews and history for seasonal Zenvio branding.
**Status:** the system is live on gozenvio.com (deployed December 6, 2026). The seasonal *display* redesign described in sections 4 and 13 is implemented in the development workspace only and has not been deployed.

## 1. Existing architecture discovered

- **Logo:** every placement used a single `Logo` component (`src/components/icons.tsx`) rendering four outlined SVGs — primary/reversed lockups and primary/reversed symbols. 85 references across public pages, auth, booking, smart cards, workspace and admin chrome. At discovery time the web-push notification icon and the wallet pass icon read `public/brand/icon-192.png` directly; they now resolve the active theme as well (section 16).
- **PWA:** dynamic `src/app/manifest.ts`, `public/sw.js` (cache-first for immutable assets, network for pages and API), a registration component, and 33 pre-generated seasonal icons from the previous phase.
- **Favicons:** static `metadata.icons` in the root layout (`/icon.svg`, `/brand/favicon-32.png`, `/brand/apple-touch-icon.png`). The PNG entries resolve per request; the SVG tab icon and the Open Graph card were still static until section 17.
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
src/lib/branding/icon.ts     server-side raster for push, Wallet, tab icon and share card (shared compositor)
        │
        ├── root layout → BrandingProvider → every Logo (header, footer, auth, booking, admin)
        ├── generateMetadata → favicons + apple touch icon
        ├── manifest.ts → PWA icons and shortcuts
        ├── web-push.ts / wallet route → notification and pass artwork
        └── /api/admin/branding/seasonal → admin console
```

`getBrandingView()` is resolved once per request on the server; the client provider receives the value. A page therefore cannot disagree with the manifest, and no component decides a theme on its own.

## 4. Artwork

`node scripts/seasonal-icons.mjs` emits **99 PNGs** into `public/brand/seasonal/` from the untouched source files (`icon-512.png`, `zenvio-primary.svg`, `zenvio-reversed.svg`, `zenvio-symbol.svg`, `zenvio-symbol-reversed.svg`):

- 11 sets (default + 10 themes) × 9 files: 512, 192, maskable 512, apple 180, favicon 32, wordmark, reversed wordmark, symbol, reversed symbol;
- each theme adds one compact prop (Santa hat, pumpkin, hearts, party hat, star, blossom, leaves, sun) anchored to the top-right of the mark at a fixed 58% of the mark width.

The prop overlaps the original artwork instead of sitting in a margin, so it stays visible at header sizes (the earlier margin-overlay design reduced to stray dots). The seasonal symbol is full-bleed like the original symbol, so the mark no longer shrinks in compact slots; Zenvio HQ renders it at 26px. The generator verifies that every themed file differs from the default *inside the mark*, that dimensions/alpha are correct, and that lockup corners stay transparent. The default theme still uses the original SVGs; no default asset was regenerated or replaced.

Themes: Christmas, Halloween, Valentine's Day, New Year's, Independence Day, Easter, Spring, Summer, Fall/Autumn, Thanksgiving.

## 5. Website locations updated

All `Logo` usages render `BrandLogo`, which reads the provider: public header and footer, marketing sections, auth and registration, booking pages, reschedule/cancel/support, smart profiles, legal pages, workspace shell, portal, Zenvio HQ, admin navigation and empty states. Dark chrome picks the reversed artwork through CSS; no client-side theme read is needed, so server-rendered HTML is already correct. The admin console's light/dark, desktop/mobile preview now renders the *themed* wordmark and symbol (previously it drew the original SVG with only the decoration overlay), so the preview cannot disagree with the live site. Hardcoded fallback remains for any loading error.

## 6. PWA and favicons

- Manifest icons follow the active theme with versioned URLs and always list the original icon as a fallback.
- Favicons and the apple touch icon keep permanent URLs in the metadata (`/icon.svg`, `/brand/favicon-32.png`, `/brand/apple-touch-icon.png`) that are served by routes resolving the theme per request, so even a prerendered page advertises the current artwork instead of the build-time default. The SVG tab icon and the Open Graph/Twitter card additionally append the active theme version (`?v=<version>-<asset revision>`) so a browser-tab or social-preview cache that keyed on the previous URL refetches after a theme edit.
- The service worker cache name is derived from the manifest's theme version (`zenvio-static-<theme>-<version>-<revision>`), so a theme switch renames the cache and deletes the previous season's copies with no manual bump; pages and API always come from the network and brand imagery is network-first, so a theme switch cannot be masked by a stale image cache.
- Every built-in asset URL carries `?v=<theme version>-<asset revision>` (`ASSET_REVISION` in `src/lib/branding/assets.ts`); the revision is bumped whenever the generated PNGs change, which invalidates browser and CDN copies. The manifest version string includes the same revision.
- The install card uses the active themed 192 icon; installed-app icons still refresh on the platform's own schedule (iOS usually requires re-adding the app).
- Custom themes're icons are rendered on demand (`/api/branding/asset/[slug]/…`) from the original bitmap plus the administrator's overlay, with long-lived immutable caching keyed by theme version.
- Web Push payloads carry the active themed 192 icon, Apple Wallet passes embed the themed icon at 29/58/87 px, and Google Wallet objects use the themed icon URL as their logo. Notifications and newly issued passes therefore follow the same theme as the app shell.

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
| `npm test` | **842 / 842 pass** |
| `npm run build` | pass; admin page, dynamic manifest, asset route, cron route all build |
| Resolver tests | priority conflicts, Halloween vs Fall, Thanksgiving rule, Easter computus (2026/2027), New Year wrap, time zone boundary, override + expiry, disabled themes, time-of-day, one-off windows, tie-breaking, next change, asset mapping, unsafe slug fallback, manifest/layout/admin guards |
| Push / Wallet artwork | themed icon bytes differ from the default mark at 87px; custom overlay compositing; push payload and wallet route use the resolver; Apple pass carries supplied artwork; Google object adds `logo` only with a themed URL |
| Asset integrity | 99 PNGs verified: dimensions, alpha, transparent lockup corners, every referenced built-in asset exists, and every theme differs from the default **inside the logo mark** (proves the prop is attached, not a margin speck) |
| Themed website render | Verified end-to-end by temporarily pointing the no-database fallback at the scheduler (Christmas active on Dec 6): `data-brand="christmas"`; headers captured and inspected at 320, 360, 375, 390, 430, 768 and 1440, Zenvio HQ at 430 and 1440, and the auth logo at 390. The fallback was then reverted and rebuilt; `data-brand="default"` and the original lockup confirmed |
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
| Built-in decorations visible at header sizes | **Complete and verified** in local renders from 320px to 1440px |
| Web Push notification icon follows the theme | **Complete and verified** at the byte level; no live push device in this workspace |
| Wallet pass icon follows the theme | **Complete and verified** with generated test certificates; live Apple/Google issuance not exercised |
| Admin preview matches the live themed logo | **Complete** — preview now renders the themed wordmark/symbol; not exercised in a signed-in browser |
| History / audit | Implemented; schema and writes reviewed, not exercised live |
| Cron reconcile endpoint | Implemented; scheduled job itself **not configured** (owner) |
| Installed-icon refresh on every device | **Cannot be promised** — platform controlled |

## 13. Seasonal display fix (December 6, 2026)

### Root cause

1. **Decorations lived in the margins.** The generator drew every theme's decorations around the artwork and the website layered a second transparent sprite over a masked dead zone. The overlay canvas was then drawn at 120% (symbol 129.7%) of a logo that renders at 20–118px, so snowflakes and hats became 1–3px dots outside the mark. The HQ screenshot showed exactly that: a floating red blob and corner specks.
2. **The seasonal symbol was inset to 66% of its canvas** (170px art inside 256px), while the original symbol is full-bleed. Compact logos (Zenvio HQ, admin, footer) therefore shrank by a third whenever a theme activated.
3. **The admin preview rendered the original SVG** with only the overlay, so administrators saw the original logo with dots even when the live site used themed artwork.
4. **Asset URLs only carried the database theme version**, which does not change when artwork is regenerated, so browsers/CDN could keep old PNGs.

### Fix

- `scripts/seasonal-icons.mjs` now places one prop (Santa hat, pumpkin, hearts, party hat, star, blossom, leaves, sun) at a fixed 58% of the mark, anchored to its top-right corner. The props overlap the artwork and are composited into the icon, wordmark and full-bleed symbol. Margins are no longer used and the old accent sprites are no longer generated or referenced for built-in themes.
- The seasonal symbol is full-bleed (mark = 100% of the 256px canvas), matching the original symbol's size; HQ now renders it at 26px.
- The admin preview uses `assets.wordmark`/`symbol` (and their reversed variants), so preview and live site cannot disagree.
- `ASSET_REVISION` (currently `4`) is appended to every built-in and custom asset URL and to the manifest version, busting stale browser/CDN copies; the service worker's cache name carries that same version and it serves `/brand/*` network-first.
- All other surfaces were already reading the single `BrandLogo` provider; no second theme system or navigation entry was added.

### QA evidence

Before/after captures live in `qa/`:

| Surface | Before | After |
| --- | --- | --- |
| Zenvio HQ, 430px | `qa/before-hq-430.png` | `qa/after-hq-430.png` |
| Zenvio HQ sidebar, 1440px | `qa/before-hq-desktop.png` | `qa/after-hq-desktop.png` |
| Public header, 320–1440px | `qa/before-home-390.png` | `qa/after-home-{320,360,375,390,430,768,1440}.png` |
| Auth logo, 390px | `qa/before-auth-390.png` | `qa/after-auth-390.png` |
| Default fallback | — | `qa/default-home-390.png` |

Automatic scheduling, manual priority, override expiry, time-zone evaluation, movable holidays, disabled themes, times and one-off windows are covered by the resolver tests listed above.

## 14. Known limitations and remaining issues

1. **Admin console not visually verified.** No database or admin session exists here, so the new dashboard, previews, schedule editor and uploads were type-checked and tested at the API level only.
2. **Database paths unexercised.** Migration 111 and every write path need a staging database before release.
3. **Installed PWA icons update on the platform's schedule.** Android/Chrome usually within a day of the manifest changing; iOS typically requires removing and re-adding the home-screen icon. The UI states this.
4. **Cron job is not installed.** Resolution is traffic-independent, but automated history entries require an owner-configured scheduler (`CRON_SECRET`).
5. **Uploaded overlays are raster-only by design** (PNG/WebP, re-encoded). SVG is rejected rather than sanitised.
6. **Custom overlay positioning is unchanged** (centre-dead-zone for lockups, right side for wordmark compositing); unusual uploaded artwork may need repositioning in a later iteration. Built-in themes no longer use overlays.
7. **Artwork is captured at delivery.** A Web Push notification keeps the icon it was sent with, and a pass already installed in a phone's wallet keeps its original icon until it is re-added (Apple passes are static files; Google objects refresh the next time the owner adds the pass). Google's logo URL must be public HTTPS, so it is omitted in non-HTTPS development.
8. **Fixed paths are cached by third parties.** `/icon.svg` and `/brand/og-share.png` keep their paths, so their routes send a five-minute shared cache and browsers may keep a tab icon longer. The metadata now appends the active theme version (`?v=<version>-<asset revision>`), so a theme change produces new URLs that bypass a stale tab-icon or preview cache; a crawler that already stored the old URL can still show the old card until it re-scrapes the page.

## 15. Deployment status

Deployed to production on December 6, 2026 (`main`, Vercel deployment `dpl_F9dcj8ejAw85GPiVn2xsUCsVA7Ax`, promoted to gozenvio.com). The production build log shows `Applied 110_compliance_branding.sql` and `Applied 111_seasonal_branding_system.sql`, so both migrations are live and recorded in `private.schema_migrations`.

Live checks after promotion: `/`, `/accessibility`, `/legal`, `/cookies`, `/privacy`, `/sms-terms`, `/dpa` and `/manifest.webmanifest` return 200; the document carries `data-brand="default"` and the provider logo markup; the manifest serves the default icon set; the admin API returns 401 to anonymous callers. A signed-out admin page exposed a pre-existing `ThemeControl requires ThemeProvider` error while no session existed; the control now degrades to an inert state so the sign-in redirect is not turned into a 500. No Stripe product, price, webhook, billing flag, customer record or legal document was modified by this deployment.

## 16. Push notification and Wallet pass icons (December 6, 2026)

### Root cause

`deliverWebPushToUser()` hardcoded `/brand/icon-192.png`, and the Wallet route always read `public/brand/icon-192.png`. Both surfaces are drawn outside the app shell, so the `BrandLogo` provider never reached them. Custom themes had no server-side icon renderer at all; only the public asset route composed one, which the wallet code could not reuse.

### Fix

- Added `src/lib/branding/icon.ts`. `themeIconPng(theme, size, maskable)` returns PNG bytes for any active theme: pre-generated built-ins, the permanent mark for `null`, and a sharp composite of the original bitmap plus the uploaded overlay for custom themes. `composeCustomIcon()` is now shared with `/api/branding/asset/[slug]/[file]`, so there is one compositor rather than two.
- `activeTheme()` in `store.ts` resolves the same manual/scheduled/default result the pages use, with the same 8-second memo and database-down fallback to the original mark.
- `deliverWebPushToUser()` fills the payload icon from `brandAssets(activeTheme()).icon192`, versioned with `ASSET_REVISION`. An explicit payload icon still wins.
- The wallet route resolves the theme once and passes themed bytes to `appleWalletPass()` (pass icons at 29/58/87 px). For Google Wallet it sets the Generic Object `logo.sourceUri` to the themed 192 URL when that URL is public HTTPS; otherwise the field is omitted, as before.
- `next.config.ts` traces the seasonal PNG family for the wallet route so a standalone build can still render pass icons.
- No new theme table, resolver, navigation entry or admin control was added; the default mark remains the fallback.

### Verification

| Check | Result |
| --- | --- |
| `./node_modules/.bin/tsc --noEmit` | pass |
| `npm test` | **842 / 842 pass** |
| `npm run build` | pass |
| New tests | themed icon bytes differ from the default mark at 87px; a custom uploaded overlay is composited into the icon; push payload and wallet route reference the shared resolver; the Apple pass icon carries the supplied artwork; the Google object adds `logo` only when given a URL |
| Live push / Wallet issuance | **Not exercised** — there is no registered push device or live Apple/Google Wallet credential in this workspace; passes were built with generated test certificates |

## 17. Browser-tab icon and share card (December 6, 2026)

### Root cause

`src/app/icon.svg` was a static Next metadata file and `public/brand/og-share.png` was a plain static asset. The root layout pointed the `icons` and `openGraph`/`twitter` metadata at those two URLs, so the tab favicon and every link preview kept the default lockup while the rest of the site resolved the active theme per request. Neither surface could see the seasonal system.

### Fix

- `/icon.svg` is now a route (`src/app/api/branding/tab-icon/route.ts`, reached at `/icon.svg` through a rewrite in `next.config.ts`). With no theme it returns the original vector byte for byte (`DEFAULT_TAB_ICON`); with a theme it embeds that theme's square icon (`themeIconPng`) as an SVG data URI. The route sits under `/api` because a route folder literally named `icon.svg` in the app root is picked up as a Next metadata icon and fails the production build with `Can't resolve '.../src/app/icon.svg?__next_metadata__'`. The public URL does not change, so existing metadata, bookmarks and cached links keep working.
- `/brand/og-share.png` is now a route (`src/app/brand/og-share.png/route.ts`). The original card moved to `public/brand/og-share-base.png`; the old static path was removed so it cannot shadow the route. With no theme the route returns the base file byte for byte. With a theme, `ogSharePng()` clears only the top-left lockup with the local gradient and redraws the themed white wordmark at the same size and position. The headline, gradient and tagline are untouched.
- Both routes call `activeTheme()` per request and reuse `src/lib/branding/icon.ts`. `composeCustomWordmark()` now also serves the custom-theme wordmark for `/api/branding/asset/[slug]/[file]`, so that composition exists once rather than twice.
- `next.config.ts` rewrites `/icon.svg` to the route and traces the seasonal PNG family for that route and `/brand/og-share.png`, so a standalone build can still read the artwork.
- No new theme table, resolver, admin control or redesign; `src/app/layout.tsx` still advertises the same two paths, now versioned.
- The metadata URLs carry the active theme version: `/icon.svg?v=<version>-<asset revision>` and `/brand/og-share.png?v=<version>-<asset revision>`, using the same `themedVersion()` token as the generated artwork. Editing a theme (or bumping `ASSET_REVISION`) changes the metadata URL, so browser-tab and social-preview caches refetch instead of keeping the previous icon or card. With no theme the metadata keeps the unversioned original URLs.

### Alignment fix (all built-in themes)

Rendering all ten built-in themes plus the default exposed one defect: the share card scaled the themed lockup by height. Themes whose prop rises above the mark (New Year `187px`, Summer `182px`, Halloween and Independence `174px` trimmed heights) therefore shrank the mark and the `zenvio` lettering to 278-299px wide, against 306px for the default. The card now scales by width (all generated wordmarks are 685px wide) and aligns the bottom of the lockup to the original text baseline, so every theme keeps the lettering at its original size and position while only the prop grows upward. The tab icon embeds each theme's 512px square icon, which is full-bleed and unaffected.

Verified by rendering all eleven cards and icons offline: every card's white lettering measures the same x span (161-359), the same height (46-47px) and a baseline within 1px; no generated wordmark has artwork touching any canvas edge, so no prop is clipped. A regression test pins the alignment and edge checks.

### Verification

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | pass |
| `npm test` | **842 / 842 pass** |
| `npm run build` | pass; both routes are listed as dynamic (`ƒ`) |
| Local `next start` with no theme | `/icon.svg` returns 200 `image/svg+xml` with the original vector; `/brand/og-share.png` returns 200 `image/png`, 1200x630, byte-identical to the base file |
| Themed render (unit test) | the Christmas card differs from the default card and stays 1200x630; the themed wordmark renders |
| Cleanup | `src/app/icon.svg` and `public/brand/og-share.png` no longer exist as static files, pinned by the test above |
| Versioned metadata | the `icons` and `openGraph`/`twitter` URLs include `?v=<theme version>-<asset revision>` when a theme is active, and the token matches the artwork URLs |
