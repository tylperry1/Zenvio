# Zenvio — Accessibility Audit (WCAG 2.2 AA engineering review)

**Audit date:** 2026-12-06
**Commit reviewed:** `03be42e` (production serves an older build)
**Method:** source review plus scripted DOM inspection of rendered production pages at 320/375/430 px. **No screen-reader testing, no axe/Lighthouse audit, no keyboard-only walkthrough, no 200%/400% zoom test, no conformance certification.**

## 1. Rendered DOM results (anonymous production)

| Check | `/` | `/pricing` | `/sign-in` |
|---|---|---|---|
| `h1` count | 1 | 1 | 1 |
| Images without `alt` (visible) | 0 of 9 | 0 of 4 | 0 of 2 |
| Form fields without label/aria | 0 of 1 | 0 of 1 | 0 of 2 |
| Buttons without accessible name | 0 of 3 | 0 of 2 | 0 of 5 |
| Heading-level skips | 0 | **1 (H1 → H3)** | 0 |
| Duplicate IDs | 0 | 0 | 0 |
| `lang` | en | en | en |
| Landmarks | main 1, nav 4, footer 3 | main 1, nav 3, footer 1 | main 1 |
| Skip link | present | **absent** | **absent** |
| Focus outline (focused button) | present | present (`solid 2px`) | present |

Computed design-token contrast (light theme, `/`):

| Pair | Ratio | AA normal text (4.5:1) |
|---|---|---|
| `--text-primary` #151b38 on `--surface-page` #f6f8fc | 15.85 | pass |
| `--text-secondary` #4a5571 on `--surface-page` | 6.98 | pass |
| `--text-secondary` on `--surface-card` #ffffff | 7.42 | pass |
| `--text-inverse` #ffffff on `--action-primary` #365cff | 5.08 | pass |
| `--text-muted` #687390 on `--surface-page` | **4.44** | **fail (normal text)** |

Source-level positives: `prefers-reduced-motion` in 18 rules; native `<dialog>` + `showModal()` for modals (`src/components/modal.tsx:23`, `src/components/ui.tsx:247`); QR images use `role="img"` with labels; global `:focus-visible` outlines; form labels wrap controls, matching the zero unlabeled-field result.

## 2. Findings

### A11Y-01 — Muted text fails AA contrast
- **Severity:** MEDIUM
- **Category:** Color contrast (WCAG 1.4.3)
- **Component:** `--text-muted` token, `src/app/theme.css:16` (`#687390` on `#f6f8fc`)
- **Evidence:** measured 4.44:1, below the 4.5:1 requirement for normal-size text.
- **Actual vs expected:** helper text, timestamps and secondary metadata using `--text-muted` at 11–13 px fall just short. Expected ≥4.5:1.
- **Reproduction:** inspect computed styles of any `.muted`/`--text-muted` text on a light public page and calculate contrast.
- **Impact:** low-vision users struggle with timestamps/helper copy; a compliance gap for a public commercial site.
- **Recommended correction:** darken the light-theme muted token until it measures ≥4.5:1 on both `--surface-page` and `--surface-card`; re-check dark theme (`#c2cce0`) separately.
- **Verification status:** Confirmed by computed-style measurement on `/`; dark-theme ratio Not tested.
- **Remediation status:** Not started. Likelihood: certain. Impact: medium.

### A11Y-02 — Heading hierarchy skips a level on pricing
- **Severity:** LOW
- **Category:** Semantics (WCAG 1.3.1)
- **Component:** `/pricing`
- **Evidence:** rendered order is `H1` (“Everything Your Business Needs…”) followed directly by `H3` plan names (Free, Starter, Professional, Team, Enterprise) before any `H2`.
- **Actual vs expected:** heading levels should not skip; screen-reader users navigating by heading lose the plan-group structure.
- **Impact:** reduced navigability on a key conversion page.
- **Recommended correction:** make plan names `H2` (or add a visually hidden `H2` “Plans”), keeping card subheads at `H3`.
- **Verification status:** Confirmed by rendered DOM.
- **Remediation status:** Not started.

### A11Y-03 — No skip link on pricing or sign-in
- **Severity:** LOW
- **Category:** Bypass blocks (WCAG 2.4.1)
- **Component:** `/pricing`, `/sign-in`
- **Evidence:** `/` has “Skip to content”; the other two tested routes do not, despite having repeated navigation on pricing.
- **Actual vs expected:** a skip mechanism should be available wherever repeated navigation precedes main content.
- **Impact:** keyboard users tab through nav on every visit.
- **Recommended correction:** add the same skip link + `main id="main"` pattern used on `/`.
- **Verification status:** Confirmed by rendered DOM.
- **Remediation status:** Not started.

### A11Y-04 — 16×16 compare checkbox target
- **Severity:** LOW
- **Category:** Target size (WCAG 2.2 2.5.8)
- **Component:** `/pricing` plan comparison toggle
- **Evidence:** measured 16×16 px; the accessible name check passed, but the target is below the 24×24 minimum unless the associated label is part of the hit area.
- **Actual vs expected:** expected ≥24×24 CSS px or an equivalent label hit area.
- **Impact:** difficult to toggle on touch devices.
- **Recommended correction:** make the wrapping label the clickable target with ≥24 px height.
- **Verification status:** Confirmed size; label hit area Not tested.
- **Remediation status:** Not started.

### A11Y-05 — Modal and dynamic-content behaviour unverified
- **Severity:** LOW
- **Category:** Keyboard/focus management (WCAG 2.4.3, 4.1.3)
- **Component:** `modal.tsx`, `ui.tsx`, workspace/calendar panels
- **Evidence:** native `<dialog>` provides focus containment and Escape handling, but return-focus, initial focus, error announcements and live-region usage were not exercised; there are two parallel modal implementations.
- **Actual vs expected:** expected: focus returns to the trigger, errors announced via `role="alert"`/`aria-live`, no focus loss after async updates.
- **Impact:** keyboard and screen-reader users can lose context in dialogs and forms.
- **Recommended correction:** test each dialog and destructive confirmation with keyboard + screen reader; consolidate the two modal implementations.
- **Verification status:** Not tested.
- **Remediation status:** Not applicable.

### A11Y-06 — Positive observations
- **Severity:** INFORMATIONAL
- Zero missing `alt`, zero unlabeled fields and zero unnamed buttons on the tested pages.
- Focus-visible styling is global and visible.
- Reduced-motion rules exist.
- `lang="en"` and one `main` landmark per page.
- QR codes expose an accessible name via `role="img"`.

## 3. Not performed

- No NVDA/JAWS/VoiceOver/TalkBack testing.
- No axe-core, Lighthouse accessibility or other automated rule engine.
- No keyboard-only traversal, focus-order map, or dialog focus-return verification.
- No 200%/400% zoom or text-spacing testing.
- No authenticated workspace/admin/calendar/inbox/forms testing, no charts, no data tables, no error-state announcements.
- No dark-theme contrast measurement.
- No legal conformance claim is made.

## 4. Recommended verification before release

1. axe-core scan on `/`, `/pricing`, `/sign-in`, `/book/demo`, `/app`, `/app/calendar`, `/app/inbox`, `/admin`.
2. Keyboard + VoiceOver (macOS/iOS) pass on booking, sign-in, workspace dialogs and the calendar.
3. Contrast re-check after token change, both themes.
4. 200% zoom and 320 px reflow on the same routes.
