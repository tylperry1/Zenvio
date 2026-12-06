# Zenvio accessibility audit

**Date:** December 6, 2026
**Target:** WCAG 2.2 Level AA (engineering target, not a conformance claim)
**Method:** automated axe-core 4.10.2 scan of public pages in a real Chromium browser (Playwright, cloud browser) against a local production build, plus source review. Manual keyboard and screen-reader passes were **not** possible in this environment.

## 1. What was scanned

Desktop 1440×900: `/`, `/pricing`, `/sign-up`, `/legal`, `/privacy`, `/cookies`, `/accessibility`, `/privacy-choices`, `/privacy-request`, `/dpa`, `/terms`, `/sms-terms`.
Mobile 390×844: `/`, `/cookies`, `/privacy-request`, `/accessibility`.

Rules: `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`.

Raw evidence: [`docs/qa/accessibility-scan.json`](qa/accessibility-scan.json).

## 2. Findings and remediation

| # | Rule | Impact | Where | Cause | Fix | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `color-contrast` | serious | Marketing home, 38 nodes | `--mk-faint` (#6c7793) on white is 4.47:1 for 10.5px mono labels and row counts | Token changed to #5c6782 (5.65:1); dark-panel mono labels use #a9b6d6 (7.84:1) | Fixed and re-scanned |
| 2 | `color-contrast` | serious | Plan comparison table heads, 17 nodes | Shared table token #687390 on #f1f4fa is 4.28:1 | `.marketing-v3 .ui-table th` uses `--mk-faint-strong` | Fixed and re-scanned |
| 3 | `link-in-text-block` | serious | Every legal page, 55 nodes total | Inline links relied on colour alone | Inline links in legal prose are underlined (`src/app/legal.css`), thicker on hover | Fixed and re-scanned |
| 4 | `scrollable-region-focusable` | serious | Marketing home at 390px | Horizontally scrollable comparison table could not receive keyboard focus | Wrapper is `tabIndex=0`, `role="region"`, labelled "Plan comparison" | Fixed and re-scanned |

After remediation, every scanned page at both viewports reports **zero axe violations** (24–35 rules passing per page).

## 3. Defect found outside axe

`src/app/legal.css` was imported after the `metadata` export in `src/app/layout.tsx`. It compiled, but the stylesheet was never linked into prerendered HTML — so consent notice styles, legal table styles and the new link underlines did not apply in production. The import was moved up with the other global stylesheets and verified by checking the built HTML (6 stylesheets before, 18 after) and by confirming the computed `text-decoration` of a legal link.

## 4. Source-review fixes already in the code

These predate this audit and were verified rather than changed:

- Consent notice is a labelled dialog (`role="dialog"`, `aria-label`, `aria-live="polite"`) with real buttons.
- Form errors use `role="alert"`; labels wrap their inputs on booking, request and legal forms.
- The modal component traps and restores focus.
- Charts pair colour with text values and labels.
- `prefers-reduced-motion` is honoured for animations.

## 5. Known gaps (tracked in Compliance Center)

| Area | Gap | Severity |
| --- | --- | --- |
| Master Admin / Analytics / Compliance | Not scanned: requires an authenticated session and a database | high |
| Data tables | Several scroll horizontally on phones; reading order is imperfect even when focusable | medium |
| Charts | Accessible names exist, but no data-table alternative for every chart | medium |
| Legal pages | Heading order and landmarks clean; long documents lack a skip-to-section control beyond the table of contents | low |
| PWA | Installed icon refresh is platform-controlled; decorative seasonal icons do not change app content | low |
| Marketing | Decorative product mock-ups are hidden from assistive tech inconsistently | low |

## 6. Not tested

- Manual keyboard-only traversal of every flow.
- NVDA, JAWS or VoiceOver passes.
- 200% browser zoom and text-only resizing.
- 768px and 1024px breakpoints.
- Dynamic states: modals, drawers, live activity polling announcements, toast queues.
- iOS/Android installed PWA behaviour.

These are listed in the Compliance Center as open accessibility findings rather than claimed as passing.

## 7. How to re-run

The script `scripts/a11y-audit.mjs` performs the same scan and writes `docs/qa/accessibility-scan.json`. It could not run in this workspace because the bundled Chromium needs system libraries that are not installed (no root); the scan above was executed through the cloud browser with the identical axe configuration and page list. On a machine with Playwright browsers installed, run:

```bash
npm run build
npx next start -p 3000
node scripts/a11y-audit.mjs http://127.0.0.1:3000
```
