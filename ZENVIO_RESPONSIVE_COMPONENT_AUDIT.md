# ZENVIO_RESPONSIVE_COMPONENT_AUDIT

**Product:** Zenvio
**Focus:** Shared responsive components, breakpoints, and per-width behaviour
**Date:** 6 December 2026

---

## 1. Breakpoint inventory

The platform carries **38 distinct `max-width` breakpoints** across 23 stylesheets. Usage density:

| Breakpoint | Declarations | Notes |
| --- | --- | --- |
| 640 px | 34 | Primary phone breakpoint (shell nav, chat panel, assistant, subscriptions) |
| 900 px | 19 | Tablet / public header collapse; **new** control-typography floor |
| 760 px | 16 | Booking and calendar layouts |
| 560 px | 11 | Legal notice, dense form rows |
| 1100 px | 10 | Breadcrumb and rail collapse |
| 860 px | 9 | Support console, panel geometry |
| 700 px | 9 | Marketing sections |
| 520 / 480 px | 14 | Booking extras, marketplace |
| 430 / 440 / 450 px | 8 | Small-phone refinements |
| 360 / 380 / 390 / 400–420 px | ~14 | Small-phone typography and titles |

Required test widths map as follows: 320 (small mobile), 360, 375, 390, 430 (large mobile), 768 (small tablet), 1024 (tablet/laptop), 1440 (desktop).

**Observation (not changed):** breakpoints are scattered (640 vs 600 vs 650; 768 vs 760 vs 761; 1023 vs 1024) and several were added per-screen. Consolidating them into a documented scale is a refactor with real regression risk and was out of scope for this remediation; the new mobile baseline deliberately uses the two existing anchors (900 px and pointer type) rather than adding another width.

---

## 2. Shared components — current responsive behaviour

| Component | File | ≤ 360 | 375–430 | 640 | 768–1024 | 1440 | State |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Panel header (chat/support) | `design-system.css`, `visitor-support.tsx`, `platform-support.tsx` | Title wraps to two lines, 3 × 44 px actions | Title single line, 3 × 44 px actions, 8 px gap | Same, panel is 12 px inset bottom sheet | 36 px actions | 36 px actions, 400 px panel | **Fixed** |
| Panel body / thread | `design-system.css` | Single scroll area; composer sticky at foot | Same | Same | Same | Same | **Fixed** (not observed with a live conversation) |
| Chat launcher | `design-system.css` | 46 px tall pill, safe-area right/bottom, stacks above consent notice | Same | Same | Bottom-right, 48 px | Same | **Fixed** (stacking) |
| Support/assistant panel | `design-system.css`, `experience.css` | Panel clears phone navigation | Same | Assistant full-bleed, support inset | Side panel | Side panel | Unchanged; header + targets fixed |
| Form controls | `mobile.css` + 20 feature sheets | 16 px floor, ≥ 38 px box | 16 px | 16 px | 16 px on touch, 13–14 px on fine pointer | 13–14 px | **Fixed** |
| Labels, hints, errors | `globals.css` | 12–13 px labels (text, not controls — no zoom impact) | Same | Same | Same | Same | Unchanged |
| Buttons (`.ds-btn`, `.ui-btn`, `.button`) | `design-system.css`, `ui.css`, `globals.css` | Full-width actions where layout defines it; ≥ 38 px min height | Same | Same | Inline | Inline | Unchanged |
| Tables | `ds.tsx` `.ds-table-wrap`, `.ui-table-wrap`, `.billing-table-wrap` | Scrolls inside its container; page never scrolls sideways | Same | Same | Same | Full width | **Fixed** for the two bare tables |
| Dialogs (`<dialog class="modal">`) | `globals.css` | `width: calc(100% − 35px)`, `max-height: 90svh`, 20 px padding, close 44 px | Same | Same | 500 px max | Same | Target size fixed; structure unchanged |
| Drawers (`.ds-drawer`) | `design-system.css` | Full width | Full width | Full width | Side panel | Side panel | Unchanged |
| Phone navigation | `shell.css` | 5 destinations, 52 px targets, safe-area bottom | Same | Visible ≤ 640 | Rail sidebar | Rail sidebar | Unchanged (variable moved to `:root`) |
| More sheet | `shell.css` | Bottom sheet, 46 px rows, scrollable, 44 px close | Same | Same | Hidden | Hidden | Unchanged |
| Public header | `public-site.css` | Logo + 44 × 44 menu only (CTA yields ≤ 380 px, where the bar cannot hold both; the menu repeats the CTA) | Logo + CTA + 44 × 44 menu, all inside the bar | 44 × 44, CTA shrinks | Inline nav ≥ 900 | Inline nav | **Fixed** (toggle + 320 px fit) |
| Consent notice | `legal.css`, `mobile.css` | 285 px tall at 320 × 568; launcher stacks above it and the nav clears it | ~240 px tall | launcher stacks above | left-anchored card, launcher to its right | same | **Fixed** (stacking ≤ 740 px, internal scroll ≤ 520 px tall) |
| Install card | `design-system.css` | Above nav, close 44 px, clears consent | Same | Same | Hidden > 1024 | Hidden | Target size fixed |
| Charts (`BarChart`) | `ds.tsx` | Responsive width, hidden data table for assistive tech | Same | Same | Same | Same | Unchanged |
| Calendar / agenda | `suite.css` | 1 column ≤ 420, 2 columns ≤ 850 | 2 columns | 2 columns | Week grid | Week grid | Unchanged |
| Booking form | `globals.css`, `booking-page.tsx` | Extra fields collapse to 1 column ≤ 520 | 1 column | 1 column | 2 columns | 2 columns | Controls fixed via floor |

---

## 2a. Device matrix (verified)

| Device class | Example viewports | Overflow | Undersized controls | Fixed-surface collisions | Chat panel |
| --- | --- | --- | --- | --- | --- |
| Small phone | 320×568 | none | 0 | none | inside |
| Phone | 360×800, 375×667, 390×844, 414×896, 430×932 | none | 0 | none | inside |
| Large phone / foldable | 480, 540, 600, 640, 667, 700, 720, 768 wide | none | 0 | none | inside |
| Landscape phone | 568×320, 667×375, 844×390, 932×430 | none | 0 | none (launcher yields only on short *and* narrow) | expanded inside viewport |
| Tablet portrait | 768×1024, 820×1180, 834×1112 | none | 0 | none | inside |
| Tablet landscape | 1024×768, 1165×820, 1351×1024 | none | 0 | none | inside |
| Laptop / desktop | 1440×900, 1920×1080 | none | 0 (desktop search field stays 13 px by design) | none | inside |

## 3. Layout rules now enforced

1. **No page-level horizontal scroll.** Measured `scrollWidth === clientWidth` at 320, 360, 375, 390, 430, 768, 1024 and 1440 px on all tested routes.
2. **Tables scroll, pages do not.** Every app table sits in a scroll container; the two exceptions found were corrected.
3. **Bottom surfaces stack, not overlap.** Launchers, install card, consent notice and phone navigation coordinate through `--legal-consent-height` and `--shell-bottom-nav`.
4. **Overlays fit the viewport.** Chat panel and support panel are inset by safe areas, with `max-height` driven by `--app-vvh`; expanded chat measured 12,12 → 293,768 inside a 320 × 780 viewport.
5. **Headers never collide.** Title truncates (361–430 px) or wraps (≤ 360 px); actions are a fixed icon group.
6. **Touch targets.** 44 × 44 px for icon-only overlay controls at ≤ 640 px; 24 px WCAG 2.2 AA minimum met everywhere measured.
7. **Control text is never below 16 px on touch.** One enforced floor.

---

## 4. Component-level gaps and follow-ups

| Item | Impact | Recommendation |
| --- | --- | --- |
| 38 breakpoints, several near-duplicates (640/650, 760/761/768, 1023/1024) | Maintenance risk; new screens pick inconsistent widths | Consolidate to a documented scale (320/360/480/640/900/1200) in a dedicated refactor |
| Consent notice height at 320 px | Covers > 50 % of a small viewport | Content decision: shorten the notice copy or collapse the trailing note on phones |
| Chat/support panel is a non-modal dialog | Background remains interactive | Keep for chat; if it should trap focus, add a focus loop deliberately |
| Desktop-only 13 px search fields | None on touch (floor applies); dense toolbar on fine pointers | Leave as is |
| Print receipt table | Hidden on screen | Leave as is |
| Tablet band 641–900 px uses desktop panel sizing for support | Functional, slightly wide | Review on a tablet device before tuning |

---

## 5. Verification coverage

**Rendered and measured:** public header/nav (incl. mobile menu), hero and marketing sections, pricing, help, demo, about, contact, early access, sign-in, sign-up, chat widget (compact + expanded), consent notice stacking, footer.

**Reviewed by source only:** workspace shell (sidebar, topbar, phone nav, more sheet), calendar, inbox, clients, Smart Cards, identity, settings, billing, payments, growth, jobs, assistant, support console, Master Admin surfaces, dialogs and drawers, booking and portal pages, marketplace, PWA install card.
