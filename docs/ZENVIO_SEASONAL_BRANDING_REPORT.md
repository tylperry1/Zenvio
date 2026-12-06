# Seasonal branding report (PWA icon phase)

> This report covers the earlier PWA-icon-only phase. The full website + PWA + scheduler system is documented in
> [`ZENVIO_SEASONAL_BRANDING_SYSTEM.md`](ZENVIO_SEASONAL_BRANDING_SYSTEM.md).

**Date:** December 6, 2026
**Feature:** seasonal decorations on the installed-app (PWA) icon, generated from the original Zenvio icon.

## 1. Identity preservation

- Source asset: `public/brand/icon-512.png` (512×512 RGBA). It is **not modified**; `public/brand/seasonal/default-512.png` is a byte copy of it, and the app's default icon paths are unchanged.
- Decorations are drawn in code as small vector layers composited onto the source, positioned at edges and corners. The central Z, its geometry, proportions, white fill, cobalt rounded-square background and silhouette are untouched.
- The website logo, in-app branding, colour tokens and typography were not changed.
- No holiday illustration replaces the mark. The Christmas hat sits at the top-right corner and partially overlaps the icon's corner, as in the supplied mockup; the Z itself is never covered in the centre.

## 2. Themes and schedule

| Theme | Slug | Default window |
| --- | --- | --- |
| Default Zenvio | — | permanent fallback |
| Christmas | `christmas` | Dec 1 – Dec 26 |
| Halloween | `halloween` | Oct 1 – Oct 31 |
| Valentine's Day | `valentines` | Feb 1 – Feb 15 |
| New Year's | `newyear` | Dec 27 – Jan 5 (crosses the year boundary) |
| Independence Day | `independence` | Jul 1 – Jul 7 |
| Easter / Spring | `spring` | Mar 1 – May 31 |
| Fall / Autumn | `autumn` | Sep 15 – Nov 10 |

Windows are stored in `private.seasonal_themes` and editable. Evaluation uses the configured timezone (`America/New_York` default) so a theme flips at local midnight, not UTC midnight.

## 3. Generated assets

`node scripts/seasonal-icons.mjs` writes 33 files to `public/brand/seasonal/` (510 KB):

- per theme: `{slug}-192.png`, `{slug}-512.png`, `{slug}-maskable-512.png`, `{slug}-apple-180.png`;
- default: `default-192.png`, `default-512.png`, `default-maskable-512.png`, `default-apple-180.png`;
- `manifest.json` index with generation metadata.

Maskable variants fill the full square with cobalt and keep the mark inside the 80% safe area. Dimensions were verified with `sharp` metadata for every file.

## 4. Administrative controls

Master-admin-only page `/admin/branding/seasonal` (Platform → Seasonal branding):

- preview grid of all eight icons with the active one marked;
- mode: off / scheduled / manual;
- manual theme selection, timezone, and the resolved schedule window;
- save, restore default immediately, and theme history (`private.seasonal_branding_history`, written with the acting admin);
- explicit note that installed PWAs refresh icons on the platform's own schedule.

API: `GET/PATCH/POST /api/admin/branding/seasonal` (`preview`, `restore`), validated against the theme table, master-admin session required, same-origin mutations, every write audited.

## 5. PWA wiring

- `src/app/manifest.ts` is now dynamic: it resolves the active theme and returns themed icons with `?v=<theme>-<updatedAt>`, always including the default icon as a fallback, with `id`, `start_url`, `scope`, colours and shortcuts unchanged.
- With no database (as in this workspace) it returns the default icon set and does not fail: verified by requesting `/manifest.webmanifest` from the running build.
- `public/sw.js` cache version bumped `zenzio-static-v3` → `v4` so installed clients refetch static assets. Caching rules are unchanged (public immutable assets only; pages and API responses always go to the network).

## 6. Limits and caveats

| Item | Status |
| --- | --- |
| Android/Chrome installed icon refresh | Platform-controlled, usually within a day of the manifest changing. |
| iOS home-screen icon | Safari typically keeps the existing icon until the user removes and re-adds the web app. Documented in the admin page. |
| Custom decorative overlay upload | **Not implemented.** The schedule and preview work; uploading an arbitrary overlay would need image validation and moderation before it is safe to publish platform-wide. |
| Per-audience themes | Not implemented; the icon is platform-wide by design. |
| Visual verification of the admin grid | Not possible without an admin session; the icon images themselves were opened and checked. |

## 7. Verified

- `node scripts/seasonal-icons.mjs` runs clean; all 33 assets exist at 192/512/180 with no dimension mismatches.
- `node --test tests/seasonal-branding.test.mjs` — 13/13 (timezone boundaries, year wrap, manual override, disabled theme, icon paths, default fallback).
- `npm run build` — `/manifest.webmanifest` builds as a dynamic route; `/admin/branding/seasonal` builds.
- `/manifest.webmanifest` served locally returns the default icon set with cache-busting `?v=default-1` and a maskable entry.
