# ZENVIO_MOBILE_UX_AUDIT

**Product:** Zenvio — gozenvio.com
**Scope:** Full-platform mobile usability, responsive design and interaction audit
**Workspace:** Development only. No production deployment, no merge to `main`, no live data touched.
**Audit date:** 6 December 2026
**Method:** Source inspection of the shared CSS layers (16,723 lines across 23 stylesheets), React component review, cascade analysis, and live measurement in Chromium at 320/360/375/390/430/768/1024/1440 px against the running development build.

---

## 1. Executive summary

Two defects were confirmed from the supplied iPhone screenshots and both were traced to shared components rather than page-level styling:

1. **Chat widget header collision.** A text-labelled `Expand` button was rendered inside a 30 × 30 icon box (`display: grid; place-items: center`), so its label overflowed its own box and collided with the adjacent `Open full page` link. The header row also had no shrink/truncation contract: the title could not shrink and the actions could not stay grouped, so any narrow viewport produced overlapping controls.
2. **iPhone focus zoom.** Inputs, selects and textareas computed to 11–15 px in roughly twenty feature stylesheets, so iOS Safari applied its automatic focus zoom on every form. The root cause was the shared control typography (`--ds-text-sm` / `--ds-text-md` = 13/14 px, plus `label { font-size: 13px }` and `.workspace { input, select, textarea { font-size: 13px } }`), not the login page alone.

A third confirmed defect was found during live testing: **the analytics consent notice covered the chat launcher (and the phone bottom navigation inside the signed-in shell)**, making those controls unreachable until the visitor answered it.

All three were fixed in shared code. Pinch-to-zoom remains enabled.

---

## 2. Findings

Severity: **Critical** = blocks a primary action or forces unwanted zoom; **High** = control unreachable or unusable on a common phone; **Medium** = degraded usability; **Low** = polish / guideline.

| # | Sev | Finding | Root cause | Affected routes | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Critical | Chat widget header controls overlapped; `Expand` text spilled out of its button and collided with `Open full page` | Text label inside a 30 × 30 icon-only button (`.ds-root.ds-root .sp-panel-head button`), plus redundant text actions in a non-wrapping flex row with no `min-width: 0` / truncation on either side | `/`, `/help/`, `/demo`, `/marketplace` (every route that mounts `PublicChat`) | Fixed |
| 2 | Critical | Unwanted automatic zoom when focusing email, password, chat, booking and settings fields on iOS Safari | Every shared control style below 16 px: `--ds-text-sm` 13 px and `--ds-text-md` 14 px used for inputs; `label` 13 px; `label small` 12 px; `.workspace input/select/textarea` 13 px; admin `.tm-form`, `.cx-input-wrap`, `.ps-field`, `.ds-search`, `.ds-select`, `.mkc`, `.sc`, `.rv-field`, booking and marketplace forms 12–14 px | Whole platform (auth, booking, portal, chat, settings, admin) | Fixed |
| 3 | Critical | Analytics consent notice covered the chat launcher at 320–430 px; inside the shell it also covered the fixed bottom navigation | Both surfaces are `position: fixed` at the bottom; the notice (`z-index: 70`, full width) painted over the launcher (`z-index: 60`) and the nav (`z-index: 32`). Nothing published an exclusion offset | Public pages with the notice; all signed-in app routes at ≤ 640 px | Fixed |
| 4 | High | Support panel header (`Help & support`) had the same collision pattern as the public widget | Same markup/CSS as finding 1 (`platform-support.tsx` → `.sp-panel-head`) | All `/app/*` routes (shell topbar) | Fixed |
| 5 | High | Long conversations pushed the chat composer out of view; the message list scrolled inside a scrolling panel body (nested scrolling) | `.sp-panel-body` scrolled the whole thread while `.sp-messages` had its own `max-height`, so the composer sat at the end of a scroll region | `/` chat widget, `/app/support` panel | Fixed (CSS; live conversation not reachable in this workspace — see §5) |
| 6 | Medium | Fixed overlays outside the shell cannot clear the phone bottom navigation | `--shell-bottom-nav` was defined on `.shell`, so descendants of `body` (consent notice) had no value to read | Signed-in app at ≤ 640 px | Fixed |
| 7 | Medium | Panel geometry ignored the iOS keyboard: a focused composer would be hidden behind it | Chat panel `max-height` used `100dvh`, which does not shrink when the iOS keyboard opens (only `visualViewport` does) | Public chat widget, support panel | Fixed (`--app-vvh` / `--app-vv-top`) |
| 8 | Low | Public header menu toggle was 36 × 36 px at ≤ 600 px | Fixed sizing in `public-site.css` | All public pages at ≤ 600 px | Fixed (44 × 44) |
| 9 | Low | Icon-only controls below the 44 px guideline: chat header 30 px, rating stars 32 px, `.icon-button` 34 px, PWA close control, assistant panel actions | Desktop-dense sizing applied unchanged on phones | Chat/support, reviews, dialogs, install card, assistant | Fixed at ≤ 640 px |
| 10 | Low | Two tables rendered without a horizontal scroll container | `guest-order.tsx` (order items) and `client-portal.tsx` (estimate lines) used bare `<table>` | `/marketplace/orders` guest order, `/portal/[token]` | Fixed |
| 11 | Low | Legacy mobile patch `.sp-panel-head { flex-wrap: wrap }` at ≤ 640 px made the header wrap into two ragged rows instead of fixing the collision | Workaround layered on the symptom in `workspace-polish.css` | Chat/support panels | Removed |
| 12 | Info | No zoom-restricting viewport metadata existed; the viewport was already responsive (`width=device-width, initial-scale=1`) and there were no duplicates | — | Platform-wide | Confirmed correct; made explicit in the `viewport` export |
| 13 | High | At 320px the public header's CTA and menu button sat **48px past the bar**: the hamburger was only ~10px visible and the CTA was clipped | `.logo` is a fixed 144px box + 130px CTA + 44px menu = 340px of content in a 292px bar; the header sits inside `overflow: clip`, so nothing scrolled and nothing shrank | Every public page at ≤ ~355px | Fixed (header CTA yields below 380px; the menu repeats it) |
| 14 | Medium | The consent notice covered the chat launcher on **641–740px** viewports (landscape phones, small tablets) | The launcher's stacking rule was scoped to `max-width: 640px`, but the notice card is 544px wide and reaches under the right-hand launcher up to ~740px | Public pages at 641–740px | Fixed (stacking now applies ≤740px) |
| 15 | Medium | On **short landscape** screens the notice took 68% of the height and the stacked launcher floated over page content or the header | A 216px notice plus a 46px launcher cannot share a 320px-tall viewport with a 61px header | Landscape phones (320–430px tall) | Fixed (notice scrolls internally ≤520px tall; launcher yields only on short *and* narrow screens) |

### Not found (checked, no action needed)

- No `maximum-scale`, `user-scalable=no`, or other zoom blocking anywhere in `src/`.
- No duplicate `<meta name="viewport">`; no CSS transforms used to fake scaling.
- No page-level horizontal overflow on any tested public route at any tested width (see §4).
- Tables across the app are already wrapped in `.ds-table-wrap`, `.ui-table-wrap`, `.billing-table-wrap`, `.allowance-table-wrap` or `.admin-table-wrap` in 38 of 40 files that render tables; only the two in finding 10 were bare.
- Fixed-width hazards in the CSS (`width: 550px` in `globals.css`, `min-width: 580px` in `platform.css`, `min-width: 520px` in `subscriptions.css`, `min-width: 720px` in `admin.css`) all sit inside scroll containers or decorative `overflow: hidden` parents.

---

## 3. Shared components responsible for repeated issues

| Shared component / layer | File | Issues it caused |
| --- | --- | --- |
| Panel header pattern (`.sp-panel-head`) | `src/app/design-system.css`, `src/app/workspace-polish.css` | Findings 1, 4, 11 |
| Chat/support panel markup | `src/components/visitor-support.tsx`, `src/components/platform-support.tsx` | Findings 1, 4, 5 |
| Control typography tokens and reset | `src/app/theme.css`, `src/app/globals.css`, `src/app/design-system.css` | Finding 2 |
| Feature-sheet control overrides | `ui.css`, `workspace-design.css`, `admin/admin.css`, `profile-studio.css`, `subscriptions.css`, `suite.css`, `marketplace/shop.css` | Finding 2 |
| Root layout / viewport | `src/app/layout.tsx` | Finding 12 (implicit default) |
| Shell navigation variables | `src/app/shell.css` | Finding 6 |
| Floating surfaces | `legal-consent-banner.tsx`, `design-system.css` (`.vc-launcher`), `experience.css` (`.as-launcher`), `pwa.tsx` | Finding 3 |
| Icon-only control sizing | `design-system.css` (`.sp-icon-btn`, `.sp-rating`), `globals.css` (`.icon-button`), `public-site.css` | Findings 8, 9 |
| Table surfaces | `guest-order.tsx`, `client-portal.tsx` | Finding 10 |

Because findings 1–6 live in shared layers, fixing them corrected every chat/support surface, every form on the platform, and every bottom-anchored overlay at once instead of patching individual pages.

---

## 4. Responsive measurement results (live)

Measured in Chromium against the development server, after the fixes.

| Width | Routes tested | Page horizontal overflow | Controls < 16 px |
| --- | --- | --- | --- |
| 320 | `/`, chat widget | none | 0 |
| 360 | `/`, `/pricing`, `/help`, `/about`, `/contact`, `/early-access` | none | 0 |
| 375 | `/`, `/pricing`, `/help`, `/demo`, `/about`, `/contact`, `/early-access`, `/sign-in`, `/sign-up` | none | 0 |
| 390 | same nine routes | none | 0 |
| 430 | `/`, chat widget | none | 0 |
| 768 | `/`, `/pricing`, `/help`, `/support` | none | 0 |
| 1024 | `/`, `/pricing`, `/help`, `/support` | none | 1 (desktop-only search field, by design) |
| 1440 | `/`, `/pricing`, `/help`, `/support` | none | 1 (same) |

Chat widget geometry:

| Width | Title | Actions | Gap | Button targets | Panel bounds | Expanded bounds | Close |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 320 | 27–146 px | 154–290 px | 8 px | 44 × 44 each | 12–308 × 591–768, inside viewport | 12,12 → 293,768 inside | works |
| 390 | 27–216 px | 224–360 px | 8 px | 44 × 44 each | 12–378 × 630–768, inside viewport | 12,12 → 363,768 inside | works |
| 1440 | flexes | right-aligned | — | 36 × 36 each | 400 px wide, inside viewport | — | works |

Consent-notice stacking at 320 × 568: notice 309 px tall (10–295 × 250–558); launcher moved to 143–291 × 191–237; no overlap; the launcher is the topmost element at its own centre (`elementFromPoint` → `.vc-launcher`).

---

### Device matrix (after the fixes)

Measured with real device emulation (authenticated preview origin, `pointer: coarse`, touch enabled):

| Device / viewport | Page overflow | Controls < 16px | Fixed-surface overlap | Chat panel fit |
| --- | --- | --- | --- | --- |
| iPhone SE (320×568) | none | 0 | none | expanded 12,12→293,768 inside |
| iPhone 8 (375×667) | none | 0 | none | inside |
| iPhone 14/15 (390×844) | none | 0 | none | inside |
| Pro Max (430×932) | none | 0 | none | inside |
| Foldable (540×960, 600×1024, 700×900) | none | 0 | none | inside |
| iPhone SE landscape (568×320) | none | 0 | none (launcher yields while notice open) | expanded 12,12→556,308 inside |
| iPhone 8 landscape (667×375) | none | 0 | none | inside |
| iPhone 14 landscape (844×390) | none | 0 | none | expanded 12,76→808,370 inside |
| Pro Max landscape (932×430) | none | 0 | none | inside |
| iPad portrait (768×1024, 820×1180, 834×1112) | none | 0 | none | desktop geometry, inside |
| iPad landscape (1024×768, 1165×820, 1351×1024) | none | 0 | none | inside |
| Laptop (1440×900) | none | 0 | none | inside |
| Desktop (1920×1080) | none | 0 | none | inside |

`/support`, `/pricing`, `/help`, `/features`, `/sign-in`, `/sign-up` were re-measured at 320, 360, 768 and tablet widths: no page-level overflow and no undersized controls (the single exception is a 13px desktop-only search field at ≥1024px on a fine pointer, which does not trigger iOS zoom).

## 5. Coverage and limits

**Audited in a real browser:** public marketing shell (320–1920px, portrait and landscape), pricing, features, help, demo, about, contact, early access, support, sign-in, sign-up, the public chat widget (header, expanded state, close) on phones, landscape phones and tablets, the public mobile menu, and consent-notice stacking on every device class above.

**Audited by source and cascade analysis only (not rendered here):** the signed-in workspace shell, calendar, CRM, Smart Cards, messaging, settings, billing, Master Admin, analytics, the support panel, dialogs, booking pages, client portal and PWA standalone mode. These require a populated database and authenticated session, which this workspace does not have (`/api/support/visitor` returned an error inside the widget, and `/app/*` requires sign-in). Their shared components were fixed in place, but the rendered result was not observed.

**Not performed:** any testing on a physical iPhone or in iOS Safari; installed iOS PWA launch; Android Chrome on a device; automated accessibility scans (no axe/Lighthouse runner in the dependency set); completing a booking workflow; signed-in dashboard and Master Admin navigation walks.
