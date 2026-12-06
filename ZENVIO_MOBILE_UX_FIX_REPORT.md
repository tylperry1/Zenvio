# ZENVIO_MOBILE_UX_FIX_REPORT

**Product:** Zenvio — gozenvio.com
**Work:** Mobile usability remediation in the development workspace only
**Date:** 6 December 2026
**Production deployment:** not performed (not authorised)

---

## 1. Original issues discovered

1. **Chat widget header overlap** (from the supplied iPhone screenshot): `Chat with Zenvio`, a text `Expand` control, an `Open full page` link and a close button collided at phone widths.
2. **Unwanted iPhone auto-zoom** on form focus (from the supplied iPhone screenshot), reported on login but present on every form.
3. **Consent notice covering the chat launcher and the phone bottom navigation** — discovered during live mobile testing in this audit.
4. **Support panel header** carried the same collision pattern as the public chat widget.
5. **Composer pushed out of view** in long conversations, with nested scroll regions.
6. **Keyboard-oblivious panel height** — `100dvh` does not shrink when the iOS keyboard opens.
7. **Sub-44 px touch targets** on chat, support, rating, dialog, install-card and public-menu controls.
8. **Two bare tables** without a horizontal scroll container.
9. **Stale mobile workaround** (`.sp-panel-head { flex-wrap: wrap }`) that wrapped the header instead of fixing it.
10. **320px public header overflow** — the CTA and menu button sat 48px past the header bar (the hamburger was ~10px visible) and were clipped by `overflow: clip`.
11. **Launcher under the consent notice at 641–740px** (landscape phones and small tablets), because the stacking rule stopped at 640px while the notice is 544px wide.
12. **Short landscape screens** — a 216px notice in a 320px-tall viewport left the stacked launcher floating over content.

## 2. Root cause of each issue

| Issue | Root cause |
| --- | --- |
| Header overlap | The expand control was a **text** button rendered inside a 30 × 30 icon box, so its label escaped the button and painted over the `Open full page` link. The row had no shrink contract (`min-width: 0`, truncation) and two competing text actions. |
| Focus zoom | Shared control typography resolved to 13–14 px (`--ds-text-sm` / `--ds-text-md`), with additional per-feature overrides at 11–13 px. iOS Safari zooms to any focused control under 16 px. There was no platform-wide floor. |
| Consent over launcher/nav | Two independently positioned fixed surfaces at the bottom of the viewport, with no shared exclusion offset; the notice simply painted on top. |
| Composer hidden | `.sp-panel-body` scrolled the whole thread and `.sp-messages` added a second inner scroll area; the composer lived at the end of the outer scroller. |
| Keyboard | `dvh` units do not respond to the iOS keyboard; only `window.visualViewport` reports the visible height. |
| Small targets | Desktop density (28–36 px icon buttons) was reused on phones. |
| Bare tables | Markup added outside the design-system table wrapper. |

## 3. Routes and components audited

**Routes inspected:** `/`, `/pricing`, `/help`, `/demo`, `/about`, `/contact`, `/early-access`, `/sign-in`, `/sign-up`, `/support`, `/marketplace`, plus the route groups `/app/*` (dashboard, calendar, clients, smart-cards, inbox, identity, team, billing, payments, settings, growth, jobs, assistant, support), `/admin/*` (dashboard, analytics, billing, users, suppliers, entitlements, team, operations, privacy, launch), `/book/[host]`, `/portal/[token]`, `/p/[slug]`, `/team/*`, `/sign/*`, `/reschedule`, `/cancel`.

**Components inspected:** `layout.tsx`, `app-shell`, `shell` CSS, `public-site-header`, `public-site-nav`, `public-site-footer`, `visitor-support`, `platform-support`, `public-chat`, `assistant`, `modal`, `ds.tsx` (Panel, Button, Field, Table, Drawer), `auth-form`, `legal-consent-banner`, `pwa` (install card, service worker registration), `booking-page`, `client-portal`, `smart-cards`, `guest-order`, `admin-navigation`, `admin-center`, `admin-users-activity`, `admin-billing-center`, and every shared stylesheet under `src/app/`.

## 4. Files changed

| File | Change |
| --- | --- |
| `src/app/layout.tsx` | Explicit responsive `viewport` export (`width: device-width`, `initialScale: 1`, theme colour; **no** zoom restrictions), imports `mobile.css` last, mounts `VisualViewportVars`. |
| `src/app/mobile.css` | **New.** Platform-wide mobile baseline: 16 px control floor, `-webkit-text-size-adjust`, long-string wrapping, 44 px targets for overlay icon controls, bottom-surface stacking. |
| `src/components/visual-viewport.tsx` | **New.** Publishes `--app-vvh` / `--app-vv-top` from `window.visualViewport` so fixed panels clear the iOS keyboard. |
| `src/components/visitor-support.tsx` | Rebuilt panel header (truncating title + icon-only action group), focus moves into the panel on open and returns to the launcher on Escape. |
| `src/components/platform-support.tsx` | Same header pattern for the in-app support panel. |
| `src/components/icons.tsx` | Added `expand` and `collapse` glyphs for the panel control. |
| `src/app/design-system.css` | New header contract (`.sp-panel-title` / `.sp-panel-actions` / 36 px desktop, 44 px mobile), single-scroll thread with sticky composer, `--app-vvh` panel heights, 320 px title wrapping. |
| `src/app/workspace-polish.css` | Removed the legacy header `flex-wrap` workaround; expanded panel uses `dvh`. |
| `src/app/shell.css` | `--shell-bottom-nav` published on `:root` at ≤ 640 px so overlays outside `.shell` can clear the phone navigation. |
| `src/components/legal-consent-banner.tsx` | Publishes its measured height as `--legal-consent-height` (with `ResizeObserver`) while open. |
| `src/app/public-site.css` | Mobile menu toggle normalised to 44 × 44 px at every width where it appears (36 px on phones, 40 px on tablets); header CTA yields below 380 px so the menu stays fully visible at 320 px (the menu repeats the same CTA). |
| `src/app/mobile.css` | Launcher/install-card stacking extended from ≤ 640 px to ≤ 740 px (the notice reaches the launcher up to that width); notice scrolls internally on ≤ 520 px-tall viewports; launcher yields only on short **and** narrow screens. |
| `tests/mobile-ux.test.mjs` | Now 6 tests, adding guards for floating-surface stacking and the 320 px header rule. |
| `src/components/guest-order.tsx` | Order items table wrapped in `.ds-table-wrap`. |
| `src/components/client-portal.tsx` | Estimate line table wrapped in `.ui-table-wrap`. |
| `tests/mobile-ux.test.mjs` | **New.** Regression guards for zoom restrictions, viewport configuration, the 16 px floor and the header contract. |

## 5. Shared components corrected

- **Panel header** — one contract used by the public chat widget and the signed-in support panel: title flexes and truncates, actions are a fixed icon-only group, no text can collide at any width.
- **Form controls** — one platform-wide 16 px floor at touch sizes, instead of per-screen fixes. All inputs, textareas, selects, date/time fields, chat composers and search fields inherit it.
- **Fixed bottom surfaces** — launchers, install card, consent notice and phone navigation now stack predictably via published offsets.
- **Table surfaces** — every table in the app now renders inside a horizontal scroll container.
- **Touch targets** — a shared mobile minimum for icon-only controls in overlays.

## 6. Mobile-specific improvements

- Header title wraps rather than truncating at ≤ 360 px; ellipsises between 361 and 430 px.
- Chat panel is anchored inside the visible viewport with `env(safe-area-inset-*)` left/right/bottom and lifts by the keyboard height.
- One scroll area per chat: conversation scrolls, composer stays docked at the panel foot.
- Public mobile menu toggle and all overlay icon actions are 44 × 44 px at phone widths.
- Long identifiers (emails, tokens, URLs) wrap instead of widening a page.
- `text-size-adjust: 100%` prevents iOS landscape text inflation.

## 7. Chat widget fixes

- Header: `Chat with Zenvio` (with glyph) left, then three labelled icon controls right — expand/collapse, open full page, close. The redundant visible `Expand` / `Open full page` wording is gone; each control carries `aria-label` **and** `title` (tooltip) and an explicit `aria-pressed` on the expand toggle.
- Measured at 320 px: title 27–146 px, actions 154–290 px, 8 px gap, zero control overlaps, zero clipping, all three targets 44 × 44.
- Panel stays inside the viewport and inside the safe area; expanded mode fits at 320 and 390 px (12,12 → 293,768 in a 320 × 780 viewport) and returns to compact on minimize; close removes the panel and returns focus to the launcher; Escape also closes.
- Composer is sticky at the panel foot; the message list no longer scrolls inside a scrolling panel.

## 8. Input auto-zoom fixes

- A single enforced floor: `input`/`select`/`textarea` (excluding checkbox, radio, range, colour, file, hidden and button types) compute to **16 px** at `max-width: 900px` **or** `pointer: coarse` — phones, tablets and touch laptops.
- Verified live: sign-in email and password fields compute to 16 px at 390 px width and are 48 px tall; `/help` search 16 px at 375 px; no control anywhere on nine public routes measured under 16 px.
- The floor is enforced in one place so future feature sheets cannot reintroduce the defect.

## 9. Safe-area fixes

- Chat panel: left/right/bottom insets use `env(safe-area-inset-*)` with `max()` fallbacks (so a device without insets still gets 12 px).
- Support panel: top/left/right/bottom use the same pattern and subtract the phone navigation height.
- Consent notice clears the phone navigation via `calc(0.6rem + var(--shell-bottom-nav))` inside the shell.
- Launchers, install card and assistant launcher respect the bottom inset and now stack above the consent notice.
- `viewport-fit=cover` was deliberately **not** added: enabling edge-to-edge would require padding every fixed header for the notch, and it cannot be validated without an iOS device. Existing `env()` rules already carry safe fallbacks, so the layout is correct in both normal Safari and standalone PWA.

## 10. Accessibility findings

- Focus: chat panel receives focus on open and returns focus to the launcher on close/Escape; all header controls keep visible `:focus-visible` rings.
- Labels: every icon-only control has an `aria-label` and a matching `title`.
- Touch targets: overlay icon controls raised to 44 × 44 px on phones (WCAG 2.2 AA minimum is 24 × 24; 44 is the iOS guideline).
- Zoom: pinch-to-zoom and text resizing remain available; no `maximum-scale`, no `user-scalable=no`, no overlay-based accessibility substitute. A repo test now fails if a zoom restriction is introduced.
- Semantics: tables keep their headers and are wrapped, not replaced; dialogs keep `role="dialog"` and labelled titles.
- Open items: the consent notice is 309 px tall at 320 px (over half of a 568 px screen) — legal copy was not shortened because that is a content decision; the chat/support panel is a non-modal dialog without a focus trap (intentional, documented).

## 11. Responsive test results

| Widths | Result |
| --- | --- |
| 320 / 360 / 375 / 390 / 430 | No page-level horizontal overflow on `/`, `/pricing`, `/features`, `/help`, `/sign-in`, `/sign-up`; no control below 16 px; chat header collision-free; menu fully inside the header (after the 380 px CTA rule) |
| 540 / 600 / 700 (foldables) | No overflow, no undersized controls, launcher lifted above the notice, no overlaps |
| 568×320 / 667×375 / 844×390 / 932×430 (landscape) | No overflow; notice and launcher never collide; expanded chat inside the viewport (12,76→808,370 at 844×390; 12,12→556,308 at 568×320) |
| 768 / 820 / 834 portrait, 1024 / 1165 / 1351 landscape (tablets) | No overflow, no undersized controls, no fixed-surface overlaps, chat panel inside the viewport |
| 1440 / 1920 | No overflow; desktop chat panel 400 px with 36 px controls |
| Public mobile menu at 390 | Toggle 44 × 44, 8 items at 42 px each, menu fully inside the viewport |
| `/support` at 320 and 768 | No overflow, no undersized controls |

## 12. Actual iOS testing status

**No testing was performed on an iPhone, iPad, iOS Safari or an installed iOS PWA.** No such device or simulator was available in this environment. All device-width results come from Chromium at emulated viewports, which reproduces the CSS conditions (viewport width, 16 px zoom trigger, layout) but cannot reproduce WebKit's keyboard, rubber-banding, safe-area insets or the focus-zoom animation. The 16 px floor addresses the documented Safari trigger; it is not a substitute for an on-device confirmation.

## 13. Remaining issues

1. On-device verification on iPhone Safari (browser + installed PWA) is outstanding.
2. The consent notice occupies 309 px of a 320 × 568 viewport; stacking fixed the blocked controls, but shortening the copy is a content decision.
3. Chat composer keyboard behaviour (panel lifting via `--app-vvh`) is implemented but could not be observed because the visitor API needs a database this workspace lacks.
3a. On short landscape phones (≤ 520 px tall and ≤ 740 px wide) the chat launcher is hidden while the consent notice is open, so the notice owns the screen until answered; the launcher returns immediately after. Documented trade-off rather than a stacking impossibility.
3b. Text-only zoom (200%) reflow was not separately measured.
4. Signed-in surfaces (workspace, calendar, CRM, Smart Cards, messaging, settings, billing, Master Admin) were corrected through shared components but not rendered here.
5. Print/receipt tables (`.order-receipt`, `aria-hidden`) intentionally remain unwrapped.
6. The chat/support panel is a non-modal dialog; background interaction is not blocked (by design for a chat widget).

## 14. Tests passed

- `npm run typecheck` (`tsc --noEmit`) — clean.
- `npm test` — **758 tests, 758 pass, 0 fail** (including 6 mobile regression tests).
- `npm run build` — production build completed (exit 0).
- Live responsive checks described in §11.
- Chat interaction checks at 320 / 390 / 1440: open, expand, minimize, close, focus return, bounds.
- Consent-notice stacking check at 320 px.

## 15. Tests failed

- None in the final run. One new test failed on its first run because it matched explanatory prose in a CSS comment; the test now strips comments before matching. The application code was not changed to satisfy the test.

## 16. Tests not performed

- Physical iOS Safari / iOS PWA / Android Chrome device testing.
- Authenticated workspace, booking-completion, Smart Card, dashboard and Master Admin walkthroughs (no database or session in this workspace).
- Automated accessibility scans (axe/Lighthouse/Pa11y not installed), screen-reader passes.
- Visual-regression baselines for signed-in pages.
- Service-worker offline behaviour under a real network drop.
