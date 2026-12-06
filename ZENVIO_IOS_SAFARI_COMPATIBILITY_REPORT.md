# ZENVIO_IOS_SAFARI_COMPATIBILITY_REPORT

**Product:** Zenvio
**Focus:** iOS Safari 16–18 behaviour, installed PWA, viewport and safe areas
**Date:** 6 December 2026

---

## 1. Why iOS Safari zoomed into fields

WebKit zooms the page when a focused form control's **computed** font size is below 16 px. It is not about the visual size, the input's height, or the page zoom level — it is the resolved `font-size` of the control at focus time.

Zenvio's controls resolved below that threshold in most of its surfaces:

| Layer | Resolved size | Scope |
| --- | --- | --- |
| `--ds-text-sm` (13 px) / `--ds-text-md` (14 px) | 13–14 px | Design-system fields, `.ds-select`, `.ds-search`, `.mkc`, `.sc`, `.rv-field`, composer |
| `label { font-size: 13px }`, `label small` 12 px | 13 / 12 px | Global form label typography (inherited by controls inside labels) |
| `.workspace input, .workspace select, .workspace textarea { font-size: 13px }` | 13 px | Workspace settings and forms |
| `.ps-field … { font-size: 12px }`, `.tm-form`, `.cx-input-wrap` | 12–14 px | Profile studio, team, admin connections |
| `.market-cart input`, `.market-product-content select` | 12 px | Marketplace |
| `.subscription-calculator input` | 16 px (already correct) | Billing calculator — the only surface that already behaved |

The reported login-page zoom was therefore one symptom of a platform-wide condition, not a login-page bug.

## 2. The fix

`src/app/mobile.css` (new, imported **last** in `src/app/layout.tsx`) establishes one floor:

```css
@media (max-width: 900px), (pointer: coarse) {
  input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"])…,
  select,
  textarea { font-size: 16px !important; line-height: 1.4; }
}
```

- `max-width: 900px` covers every phone and small tablet viewport.
- `pointer: coarse` covers larger touch devices (iPad, touch laptops) where the layout is wider but WebKit still zooms.
- `!important` is deliberate and documented: roughly twenty feature sheets set 11–15 px controls, and the floor must win rather than drift per screen. Only `font-size` is forced; colour, padding, radius, height and focus styles are untouched.
- Controls where 16 px text is meaningless (checkbox, radio, range, colour, file, hidden, buttons) are excluded, so dense checkbox rows keep their layout.
- `html { -webkit-text-size-adjust: 100%; }` prevents iOS landscape text inflation.

**Zoom is still available to the user.** There is no `maximum-scale`, no `user-scalable=no`, no `touch-action` restriction and no JavaScript `preventDefault` on gesture events. `tests/mobile-ux.test.mjs` fails the build if a zoom restriction is ever introduced.

Verified live in emulation: sign-in email/password 16 px and 48 px tall at 390 px; `/help` search 16 px; no control under 16 px on nine public routes at 375 px.

> Emulated Chromium proves the computed values WebKit's rule depends on. It does not prove WebKit's zoom animation is gone — that requires an iPhone.

## 3. Viewport configuration

`src/app/layout.tsx` now declares:

```ts
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#151B38",
};
```

Rendered output: `<meta name="viewport" content="width=device-width, initial-scale=1">` — confirmed on every tested route.

- No duplicate viewport tags (single source: the Next.js `viewport` export).
- No `maximum-scale`, no `user-scalable=no`, no `minimum-scale`.
- No CSS transform-based scaling anywhere in the app shell.
- No fixed-width layout: every page measured has `scrollWidth === clientWidth` at 320–1440 px.

**`viewport-fit=cover` was intentionally not added.** Turning on edge-to-edge would make `env(safe-area-inset-*)` non-zero and require every fixed header/footer to be padded for the notch and home indicator. That cannot be validated without a device, so the app keeps Safari's default inset behaviour, where the browser handles the unsafe area and the existing `env()` rules degrade harmlessly to their `max()` fallbacks.

## 4. Safe-area handling

| Surface | Rule |
| --- | --- |
| Chat launcher (public) | `right: max(14px, env(safe-area-inset-right)); bottom: calc(14px + env(safe-area-inset-bottom))` |
| Chat panel (public) | `left/right: max(12px, env(safe-area-inset-*))`; bottom offset = `max(12px, 100dvh − visual-viewport-top − visual-viewport-height + inset)` |
| Support panel (in-app) | `top: max(56px, inset-top)`, `left/right/bottom` insets, height minus phone navigation |
| Phone navigation | `padding: 6px max(6px, inset-left) calc(6px + inset-bottom) max(6px, inset-right)`; `--shell-bottom-nav = 65px + inset-bottom` |
| More sheet | bottom padding includes `env(safe-area-inset-bottom)` |
| Consent notice | clears the phone navigation via `--shell-bottom-nav`; above it on public pages |
| Install card | `bottom: calc(82px + env(safe-area-inset-bottom))` plus the consent height when the notice is open |

No extra padding was added where the existing layout already handled the inset; the only structural change is that `--shell-bottom-nav` is now published on `:root` at ≤ 640 px so surfaces outside `.shell` can read it.

## 5. Keyboard handling

iOS does not resize the layout viewport when the keyboard opens, so `dvh`-based panel heights stay full height and a composer can end up behind the keyboard.

`src/components/visual-viewport.tsx` now publishes:

- `--app-vvh` — `visualViewport.height` in px
- `--app-vv-top` — `visualViewport.offsetTop` in px

and listens to `visualViewport` `resize` and `scroll`. The chat panel uses them so that:

- `max-height: calc(var(--app-vvh, 100dvh) − 24px − inset-bottom)`
- `bottom: max(12px, calc(100dvh − var(--app-vv-top) − var(--app-vvh) + inset-bottom))`

which keeps the panel and its docked composer above the keyboard on focus, and restores the compact bottom sheet when the keyboard closes. The same variables are available to the support and assistant panels.

Status: implemented, not observed on a device (no database in this workspace means the chat conversation UI could not be reached; only the widget shell rendered).

## 6. Installed PWA

- Manifest: standalone display, `start_url: /app`, scope `/`, theme `#151B38`, 192/512 icons, three shortcuts.
- iOS meta: `appleWebApp: { capable: true, title: "Zenvio", statusBarStyle: "default" }` → an opaque status bar, so content never starts under the clock.
- Service worker (`public/sw.js`): network-first navigations with a static offline page, cache-first only for `/_next/static/*` and `/brand/*`, never caches pages, API responses, client records or documents; `text/event-stream` bypassed; served with `no-cache` + `Service-Worker-Allowed: /`.
- Fixed chrome (topbar, bottom navigation, launchers) uses the safe-area rules above, so the installed app and Safari share one layout.

Status: configuration reviewed; **launch from the iOS home screen was not tested** — no device or simulator was available.

## 7. Remaining WebKit risks (untested)

1. Focus-zoom animation on a physical iPhone (the computed values are correct; the platform behaviour is unverified).
2. Keyboard overlap on the chat composer with the keyboard open.
3. `visualViewport` resize timing during rotation and when the URL bar collapses.
4. Momentum scrolling and `overscroll-behavior: contain` inside the chat thread.
5. Rubber-band position of the fixed bottom navigation in standalone mode.
6. Date/time input rendering (`input[type=date]`, `[type=time]`) at 16 px inside compact toolbars.
