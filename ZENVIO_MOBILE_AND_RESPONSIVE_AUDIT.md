# Zenvio — Mobile and Responsive Audit

**Audit date:** 2026-12-06
**Commit reviewed:** `03be42e` (production serves an older build)
**Method:** rendered Chromium checks via the cloud browser at 320/375/390/430 px on `/`, `/pricing`, `/sign-in`, `/book/demo`; static CSS review of workspace/admin/booking styles. **No physical device, no iOS Safari, no Android Chrome, no tablet testing.**

## 1. What was actually measured

Playwright DOM measurements (viewport heights 844–900 px), anonymous production:

| Route | Width | Horizontal overflow | Form fields | Fields with font <16 px | Interactive targets | Targets <24 px |
|---|---|---|---|---|---|---|
| `/` | 320 / 375 / 430 | none (`scrollWidth − innerWidth = −15`, scrollbar) | 1 | 1 (checkbox 13 px, not a text field) | 3 | 0 |
| `/pricing` | 320 / 375 / 430 | none | 1 | 0 | 36–37 | 17–18 (inline nav/footer links + 16×16 checkbox) |
| `/sign-in` | 320 / 375 / 430 | none | 2 | 0 | 5 | 0 |
| `/book/demo` | 320 / 390 | none | 0 (no date chosen) | — | 11 | 4–5 (inline footer links) |

Other measured facts:

- Viewport meta is Next.js default `width=device-width, initial-scale=1`; **no `maximum-scale` and no `user-scalable=no`** (pinch-zoom preserved).
- `lang="en"` present; one `h1` per tested page.
- Focus outline measured as `solid 2px` on a focused button; global rules specify 3 px for links/buttons.
- Source: 10 `safe-area-inset` declarations, 88 `max-width` media queries, 18 `prefers-reduced-motion` rules.
- 125 fixed width/min-width declarations ≥500 px exist in app CSS as desktop defaults, but no horizontal overflow surfaced on the four public routes tested.

## 2. Findings

### MOB-01 — iOS focus zoom risk on workspace and booking inputs
- **Severity:** MEDIUM
- **Category:** Mobile usability / accessibility
- **Component:** `src/app/globals.css` form rules
- **Evidence:** `.stack-form input/textarea/select` → `font-size: 12px` (line 1902), `.search-field input` → 12 px (1608), `.time-range input` → 12 px (1749), `.booking-timezone select` → 12 px (862). Public `/sign-in` inputs measured at ≥16 px, so auth is unaffected; workspace and booking controls are not.
- **Actual vs expected:** iOS Safari zooms the page when a focused control's font size is below 16 px, leaving the user zoomed in and potentially disoriented. Expected: ≥16 px on form controls, or a deliberate exception with testing.
- **Reproduction:** on an iPhone (or Safari responsive mode), open a booking page, focus the timezone selector, or open any workspace form; the viewport zooms.
- **Impact:** friction and mis-taps on the two most important mobile flows (booking and workspace editing).
- **Recommended correction:** raise interactive control font size to 16 px at ≤480 px (keep compact typography elsewhere). Do **not** add `maximum-scale=1`; it breaks pinch-zoom and WCAG.
- **Verification status:** Confirmed by CSS and rendered font-size measurement; actual iOS zoom behaviour **Not tested** (no iOS device).
- **Remediation status:** Not started. Likelihood: high on iPhone. Impact: medium.

### MOB-02 — Several controls below the 44 px touch-target guideline
- **Severity:** LOW
- **Category:** Mobile usability
- **Component:** `.icon-button` 34×34 (globals.css:205), `.toggle` 28×16 (1402), booking calendar day buttons ~34 px (822), pricing compare checkbox 16×16.
- **Evidence:** rendered measurements; `/pricing` at 320 px reported one 16×16 checkbox among 18 under-24 targets (the rest are inline links, which WCAG 2.2 2.5.8 exempts).
- **Actual vs expected:** WCAG 2.2 AA 2.5.8 requires 24×24 CSS px (most controls pass); Apple HIG and common mobile guidance recommend 44×44. The 16 px checkbox fails 2.5.8 unless its label supplies the full target.
- **Impact:** mis-taps on calendar day pickers, toggles and icon-only controls, especially for motor-impaired users.
- **Recommended correction:** expand hit areas with padding/pseudo-elements to ≥44 px without changing visual size; confirm the compare toggle's label is clickable and ≥24 px.
- **Verification status:** Confirmed by measurement; label hit-area Not tested.
- **Remediation status:** Not started.

### MOB-03 — Authenticated mobile layouts unverified
- **Severity:** LOW
- **Category:** Coverage gap / potential risk
- **Component:** `/app/*`, `/admin/*`, inbox, calendar, tables, modals, drawers
- **Evidence:** 125 fixed-width declarations and dense grids (`.contact-row`, `.availability-layout`, `.settings-layout`, stats grids) with responsive overrides; none could be exercised without an account.
- **Actual vs expected:** public pages behave at 320 px; the risk concentrates in data tables, the calendar, the admin console (`/admin/operations` is the largest bundle) and bottom navigation.
- **Impact:** if a table or modal overflows on a 360 px phone, staff cannot complete work in the field.
- **Recommended correction:** run a device-lab pass at 320/375/390/430 on `/app/calendar`, `/app/clients`, `/app/inbox`, `/admin`, `/admin/operations`, plus the booking detail and team screens.
- **Verification status:** Not tested — no authorized account/session.
- **Remediation status:** Not applicable.

### MOB-04 — Positive observations
- **Severity:** INFORMATIONAL
- No horizontal overflow on four public routes from 320 px to 430 px.
- Pinch-zoom is enabled; viewport is not locked.
- Safe-area insets are used in 10 places (notch/home-indicator aware).
- Reduced-motion support exists (18 rules).
- Booking demo keeps a single-column, readable flow at 320 px.

## 3. Not performed

- No iOS Safari or Android Chrome testing; no physical devices or emulators.
- No tablet (768/1024) or desktop (1440) visual review.
- No authenticated workspace/admin/calendar/inbox testing.
- No PWA standalone-mode layout testing.
- No visual screenshot review, so alignment/spacing/clipping defects beyond overflow are **not assessed**.
- No testing with large text, screen magnification or orientation changes.

## 4. Recommended device matrix before release

iPhone SE (375×667), iPhone 14/15 (390×844), iPhone Pro Max (430×932), Pixel 7 (412×915), iPad (768×1024), and a 1440 desktop. Include Safari private mode, installed PWA, and keyboard-open states.
