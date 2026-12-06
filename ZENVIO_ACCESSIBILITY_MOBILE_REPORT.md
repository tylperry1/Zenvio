# ZENVIO_ACCESSIBILITY_MOBILE_REPORT

**Product:** Zenvio
**Target:** WCAG 2.2 Level AA, with mobile-specific risks called out
**Date:** 6 December 2026
**Method:** Source review plus live DOM measurement in Chromium at phone, tablet and desktop widths. No automated accessibility engine (axe, Pa11y, Lighthouse) was available in this workspace, and no screen reader was run.

---

## 1. What changed for accessibility

| Area | Change | Rationale |
| --- | --- | --- |
| Zoom | The platform now explicitly keeps `width=device-width, initial-scale=1` and adds **no** scale limits. A repo test fails if `maximum-scale` or `user-scalable=no` appears. | WCAG 1.4.4 Resize Text, 1.4.10 Reflow. Preventing zoom would have "fixed" the reported symptom at the cost of accessibility. |
| Focus zoom | 16 px control floor on touch viewports | Prevents Safari's focus zoom without removing the user's own zoom |
| Chat/support panel | Focus moves into the panel when it opens and returns to the launcher on close/Escape; every header control has `aria-label` + `title`; the expand toggle exposes `aria-pressed` | 2.4.3 Focus Order, 2.4.7 Focus Visible, 4.1.2 Name/Role/Value |
| Header collision | Text labels inside icon-sized buttons removed; controls are now distinct 44 px targets with accessible names | 2.5.8 Target Size, 3.3.2 Labels |
| Touch targets | Icon-only controls in overlays raised to 44 × 44 px at ≤ 640 px (chat header, support header, rating stars, dialog close, install-card close, assistant actions, more-sheet close); public menu toggle 36 → 44 px | 2.5.8 Target Size (minimum 24 × 24); 44 px is the iOS platform guideline |
| Tables | Two bare tables wrapped in horizontal scroll containers | 1.4.10 Reflow — content reachable without page-level sideways scrolling |
| Long text | `overflow-wrap: anywhere` for paragraphs, list items, definition values, table cells and small print at touch widths | 1.4.10 Reflow without truncating content |
| Bottom surfaces | Consent notice no longer covers the launcher or the phone navigation | 2.1.1 Keyboard / 2.5.5 Target Size In Practice — controls were unreachable |
| Text inflation | `-webkit-text-size-adjust: 100%` | Prevents iOS landscape inflation breaking measured layouts |

No colours, fonts, spacing tokens, button styling or brand elements were changed. No accessibility overlay was introduced.

---

## 2. WCAG 2.2 AA checklist — status on mobile

| Criterion | Status | Evidence / note |
| --- | --- | --- |
| 1.3.1 Info and Relationships | Unchanged | Semantic `<table>`, `<dialog aria-labelledby>`, `<header>`, lists preserved; tables wrapped, not replaced by divs |
| 1.4.3 Contrast (Minimum) | Not re-measured | Brand tokens untouched; existing contrast work (cobalt `#365cff`, midnight `#151b38`, white surfaces) preserved. A contrast pass with tooling is outstanding. |
| 1.4.4 Resize Text | Pass (design) | No scale caps; 16 px control floor; rem/px mix unchanged |
| 1.4.10 Reflow | Improved | `scrollWidth === clientWidth` at 320–1440 px on tested routes; tables scroll internally |
| 1.4.11 Non-text Contrast | Unchanged | Focus rings and borders untouched |
| 1.4.12 Text Spacing | Not re-measured | `overflow-wrap` helps long strings; no text-spacing override test run |
| 2.1.1 Keyboard | Preserved | Panels close on Escape, launcher is a real `<button>`, focus returns on close |
| 2.4.3 Focus Order | Improved | Focus enters the chat panel on open instead of staying behind it |
| 2.4.7 Focus Visible | Preserved | Header controls gained an explicit `:focus-visible` ring at 2 px cobalt |
| 2.5.5 Target Size (Enhanced, AAA) | Partial | 44 px for overlay icon controls; compact in-table links remain smaller |
| 2.5.8 Target Size (Minimum, AA) | Pass where measured | Smallest measured interactive control ≥ 36 px on desktop, 44 px on phones |
| 3.2.3 Consistent Navigation | Unchanged | Existing menu structure and permissions untouched |
| 3.3.1 / 3.3.2 Labels and Instructions | Pass | Icon-only controls have `aria-label`; form labels unchanged |
| 3.3.3 Error Suggestion | Unchanged | Existing inline notices kept |
| 4.1.2 Name, Role, Value | Improved | `aria-label` + `title` on every header control; `aria-pressed` on the expand toggle |
| 4.1.3 Status Messages | Unchanged | Existing `aria-live` notice on the consent banner and chat notices |

---

## 3. Mobile-specific findings

### Resolved

1. **Unreachable controls.** At 320 × 568 the consent notice (309 px tall) painted over the chat launcher; `elementFromPoint` at the launcher's centre returned the notice. After the fix the launcher sits above the notice (y 191–237 vs notice top 250) and is the topmost element at its own centre.
2. **Overlapping, unlabelled-looking controls.** The chat header's `Expand` text escaped its 30 px button, so sighted users saw two adjacent labels and the button's accessible name did not match what they saw. Now three icons, each labelled and tooltipped, no overlaps at 320, 390 or 1440 px.
3. **Touch size.** Chat header controls 30 → 44 px, rating stars 32 → 44 px, dialog/PWA/assistant/more-sheet closes 34–36 → 44 px on phones.
4. **Focus placement.** Opening the chat used to leave focus on the launcher behind the panel; focus now moves into the panel.
5. **Keyboard-hidden composer.** The panel now lifts by the keyboard height (`visualViewport`), so the composer and send button stay reachable while typing.
6. **Clipped navigation at 320px.** Logo (144px) + CTA (130px) + menu (44px) = 340px in a 292px header bar, clipped by `overflow: clip`: only ~10px of the menu button was hittable. The header now drops its duplicate CTA below 380px, so the logo and the full 44px menu are always visible; the same CTA remains in the menu.

### Open

1. **Consent notice footprint.** At 320 px it occupies 54 % of a 568 px viewport. It no longer blocks controls, but it obscures content. Shortening the copy is a content decision, deliberately not taken here.
2. **Contrast and text-spacing audits.** Not run with tooling in this workspace.
3. **Screen-reader passes.** No VoiceOver/TalkBack run; the chat and support panel announcements after opening are therefore unverified.
4. **Non-modal chat dialog.** Background content stays interactive while the chat is open (intentional for a chat widget). If Zenvio wants modal semantics, a focus loop and `aria-modal="true"` should be added deliberately.
5. **Chart alternatives.** `BarChart` already ships a visually hidden data table; the other custom visualisations in analytics were not individually re-checked.
6. **Signed-in surfaces.** Calendar, CRM, Smart Cards, messaging, settings, billing and Master Admin were corrected through shared components but not rendered in this workspace (fixture mode needs a Postgres instance, which is unavailable), so their mobile announcements and focus order are unverified.
7. **Launcher on short landscape screens.** When the consent notice is open on a viewport ≤ 520px tall and ≤ 740px wide, the chat launcher is hidden until the visitor answers; there is no room for the header, the 216px notice and a floating launcher at once. The chat remains reachable from `/support`. Recorded as a deliberate trade-off.
8. **Text-only zoom.** Reflow at 200% text zoom was not measured separately from viewport emulation.

---

## 4. Regression protection

`tests/mobile-ux.test.mjs` (4 tests, part of `npm test`) asserts:

1. No `maximum-scale` / `user-scalable=no` anywhere in `src/` (comments stripped first, so documentation of the rule is allowed).
2. The root `viewport` stays responsive and `mobile.css` loads after the feature sheets.
3. The 16 px control floor exists, targets the right control types and applies to phones and touch tablets.
4. Chat and support headers keep the truncating title, the icon-only action group, accessible names and no text inside an icon button.

`npm test` result after the changes: **756 tests, 756 pass, 0 fail.**
