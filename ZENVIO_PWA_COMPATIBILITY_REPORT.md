# Zenvio — PWA and Browser Compatibility Report

**Audit date:** 2026-12-06
**Commit reviewed:** `03be42e` (production serves an older build)
**Method:** manifest/service-worker source review, production anonymous fetches, icon dimension checks. **No device install, no offline test, no push test, no Lighthouse PWA audit, no iOS/Android browser testing.**

## 1. Manifest and icons

HEAD manifest (`src/app/manifest.ts`):

- `id` and `start_url` `/app`, `scope` `/`, `display` standalone, `orientation` any, theme `#151B38`, background `#F7F9FF`.
- Icons: `/brand/icon-192.png` and `/brand/icon-512.png`, both `purpose: "any"` — **no maskable icon in HEAD**.
- Shortcuts: Calendar, Inbox, Clients, each using the 192 px icon.

Deployed production manifest (`https://gozenvio.com/manifest.webmanifest`) differs:

- Four icons: `christmas-192`, `christmas-512`, `christmas-maskable-512`, plus original `icon-512`, all versioned `?v=christmas-1`.
- Deployed HTML also references `/brand/seasonal/christmas-favicon-32.png?v=1` and `/brand/seasonal/christmas-apple-180.png?v=1`.

Asset verification:

- Local HEAD: `public/brand/icon-192.png` 192×192, `icon-512.png` 512×512, `apple-touch-icon.png` 180×180, `og-share.png` 1200×630, `favicon-32.png` 32×32 — all valid.
- Local HEAD: **`public/brand/seasonal/` does not exist**; `git ls-tree -r HEAD` contains no seasonal assets.
- Production: all seven seasonal/standard icon URLs return `200 image/png` (sizes 1.4–27 kB).
- Git history: commit `c6c604f` (“Ship seasonal branding…”) added `autumn-*`/`christmas-*` assets, but they are absent from the current branch tree.

## 2. Service worker (`public/sw.js`)

- Cache name `zenvio-static-v3`; precaches `/offline.html` and `/brand/icon-192.png`; `skipWaiting()` + `clients.claim()`.
- Deletes non-current caches on activate (no stale version accumulation).
- Only same-origin `/_next/static/` and `/brand/` GETs are cached cache-first; navigations are network-first with `offline.html` fallback; **pages, APIs, documents and payments are never cached** (good privacy property).
- EventSource (`text/event-stream`) requests are never intercepted.
- `/sw.js` is served `no-store` with `Service-Worker-Allowed: /` (good update behavior).
- Push handler shows notifications with a deep link and focuses/navigates an existing window; default icon is `/brand/icon-192.png`.
- `offline.html` is self-contained (inline CSS, no bundles), `noindex`, responsive, with a retry button.

## 3. Findings

### PWA-01 — Branch lost the seasonal branding that production serves
- **Severity:** MEDIUM
- **Category:** Deployment/branding consistency
- **Component:** `src/app/manifest.ts`, `src/app/layout.tsx`, `public/brand/seasonal/`
- **Evidence:** production manifest/HTML reference Christmas icons and favicons; HEAD references only standard icons; `public/brand/seasonal/` is absent from HEAD even though `git log` shows commit `c6c604f` added seasonal assets and production serves them with 200.
- **Actual vs expected:** HEAD and production disagree on branding assets and manifest content. A deploy from HEAD will silently remove seasonal favicons/apple-touch/PWA icons and the maskable icon.
- **Impact:** inconsistent installed-app/tab branding; installing during the seasonal period may show a different icon than the website; future deploy reversions look like regressions.
- **Reproduction:** compare `https://gozenvio.com/manifest.webmanifest` with `src/app/manifest.ts`; `ls public/brand/seasonal` fails in HEAD.
- **Recommended correction:** decide the branding policy, restore the seasonal assets + manifest generator to the branch that is actually deployed (or remove seasonal references from production), and make production deploy from the reviewed commit. Do not hotfix assets only in the deployed build.
- **Verification status:** Confirmed by source/production comparison.
- **Remediation status:** Open; requires an owner decision.

### PWA-02 — No maskable icon in HEAD
- **Severity:** LOW
- **Category:** Installability / icon quality
- **Component:** `src/app/manifest.ts:16-17`
- **Evidence:** both HEAD icons are `purpose: "any"`; production includes `christmas-maskable-512`.
- **Actual vs expected:** Android adaptive icons expect a maskable 512 px asset; without one the icon is letterboxed inside the system mask.
- **Impact:** lower-quality home-screen icon on Android.
- **Recommended correction:** add a 512×512 `purpose: "maskable"` icon with the required safe zone (the production seasonal asset can be reused as the model).
- **Verification status:** Confirmed by source; rendered install icon Not tested.
- **Remediation status:** Not started.

### PWA-03 — Push notification icon ignores seasonal branding
- **Severity:** INFORMATIONAL
- **Component:** `public/sw.js` push defaults
- **Evidence:** default `icon`/`badge` are `/brand/icon-192.png` and `/brand/favicon-32.png`, while the deployed manifest uses seasonal icons.
- **Impact:** minor visual inconsistency in notifications during seasonal periods.
- **Recommended correction:** derive notification icons from the same branding source as the manifest.
- **Verification status:** Confirmed by source.

### PWA-04 — Install/offline/update behaviour unverified
- **Severity:** LOW
- **Category:** Coverage gap
- **Component:** installed PWA, service worker lifecycle
- **Evidence:** code paths look sound, but nothing was installed or taken offline; no iOS/Android/desktop install test; no update-with-open-tabs test; push requires VAPID secrets and user permission that are unavailable here.
- **Impact:** unknown real-device failures (iOS add-to-home-screen, standalone auth redirects, stale cache, notification permission).
- **Recommended correction:** install on iOS Safari and Android Chrome; verify offline launch, signed-out redirect, update after deploy, and a push notification end-to-end.
- **Verification status:** Not tested.
- **Remediation status:** Not applicable.

### PWA-05 — Positive observations
- **Severity:** INFORMATIONAL
- Service worker never caches private pages, APIs, documents or payments.
- Offline fallback is self-contained and works without the app bundle.
- Cache versioning and `no-store` on `/sw.js` give predictable updates.
- Manifest has id/scope/start_url/theme/background/shortcuts and valid icon dimensions.
- Original Zenvio logo remains available in the deployed icon set (`icon-512`) and `/icon.svg`, so seasonal branding does not erase the brand asset.

## 4. Not performed

- No installation on iOS, Android, Windows/macOS/ChromeOS.
- No offline/airplane-mode test, no cache-inspection test, no update-while-open test.
- No push notification delivery test.
- No Lighthouse PWA/installability audit.
- No browser compatibility matrix (Safari, Firefox, Edge); only Chromium via the cloud browser.
- No verification of the deployed build's service worker behavior beyond fetching `sw.js`.

## 5. Release recommendation

Treat PWA as **conditionally ready**: the code design is sound, but seasonal-brand divergence plus the absence of any real install/offline test means it should be listed as unverified in the release decision, not certified.
