# ZENVIO_UX_AND_VISUAL_DEFECT_REPORT

**Audit date:** 2026-12-06 · **Commit:** `03be42e`
**Method:** source/CSS inspection and static HTML review of production responses.
**Visual inspection was NOT performed.** No screenshots were taken, no browser layout was observed, no
viewport was resized, no device or screen reader was used. This report therefore makes **no claim** about
alignment, spacing, contrast, clipping, overlap, typography rendering, hover/focus visuals, mobile overflow,
or dark/light appearance. Those remain explicitly unverified (see §5). Statements below are limited to
concrete source and HTML evidence.

## 1. What was reviewed

- 269 TSX components and the global styles (`src/app/design-system.css`, `workspace-polish.css`, page CSS).
- Navigation models and labels (`src/lib/customer-nav.ts`, `admin-console-nav.ts`, `admin-sections.ts`).
- Static HTML of the production marketing home, pricing, sign-in, `/app` and `/admin` shells, public profile
  not-found and booking not-found responses.
- Error/empty/loading boundaries: root `error.tsx`, `global-error.tsx`, `not-found.tsx`, and
  `app`, `admin`, `p`, `portal` `error.tsx`/`loading.tsx`.
- Control inventory: 708 `<button>`, 0 bare `<a>`, 0 `href="#"`/`javascript:` URLs.

Positive source-level signals only (not visual confirmation): 165 CSS media queries including 900/1000/1100 px
breakpoints; 62 `role="alert"` and 11 `aria-live` usages; shared `ds-*` design-system classes; explicit
loading skeletons (`Skeleton`) and route `loading.tsx` boundaries for the main consoles.

## 2. Findings

### UX-01 — One consolidated identity is labelled four different ways — LOW
- **Category:** Terminology / information architecture · **Surfaces:** `/app/smart-cards`,
  `/app/identity/*`, `/app/business-profile`, public profile pages
- **Evidence:** source literal counts: **28** “Smart Cards”, **26** “Digital Identity”, 3 “Smart cards”,
  2 “Business profile”, 2 “Booking profile”. `src/lib/customer-nav.ts:107` labels the item “Smart Cards” and
  links `/app/smart-cards`, while the canonical editor is described as “Digital Identity → My Profiles”
  (`src/app/app/identity/page.tsx:5-9`). Growth contains an `<h2>Smart Cards & NFC</h2>`
  (`src/components/commerce/growth-center.tsx`). Both `/app/smart-cards` and `/app/identity` render the same
  `SmartCards` component with different initial tabs.
- **Actual:** the same business identity is presented as Smart Cards, Digital Identity, Business profile and
  Booking profile in different places. **Expected:** one product noun with clearly named sub-tabs.
- **Impact:** owners are unsure whether they are editing one profile or several; support and documentation
  must explain synonyms; increases risk of editing the wrong surface.
- **Correction:** choose one canonical label (the repo documents “unified business profile”), use it in nav,
  headings, empty states and emails; keep “Smart Card”/“NFC” as the physical-product names only.
- **Verification:** Confirmed static (labels and routes). Visual hierarchy not inspected.
- **Remediation:** Open · **Likelihood:** Certain · **Impact:** Low

### UX-02 — Disabled features produce an unexplained redirect or bare 404 — LOW
- **Category:** Misleading interface / empty state · **Routes:** `/marketplace`, feature-flagged `/app/*`
- **Evidence:** `src/middleware.ts:46` redirects a disabled feature page to `/app` with no query, banner or
  message; `src/lib/studio/page-access.ts:8` renders `notFound()` for a hidden marketplace. Production
  `/marketplace` returns 404 with the marketing homepage `<title>`.
- **Actual:** the user is silently moved, or shown a generic 404. **Expected:** “This feature isn’t available
  on this workspace yet” with a route back and a support link.
- **Impact:** looks like a bug; users retry or contact support; shared links appear broken.
- **Correction:** a single `FeatureUnavailable` state used by middleware redirects and storefront gating,
  with the feature name and next action.
- **Verification:** Confirmed static + anonymous production 404. Feature flags themselves not inspected.
- **Remediation:** Open · **Likelihood:** Medium · **Impact:** Low

### UX-03 — Help search lacks search semantics and result feedback — INFORMATIONAL
- **Category:** Usability / accessibility-adjacent · **Route:** `/help`
- **Evidence:** `src/app/help/page.tsx:72-78` uses `<form className="hc-search">` with no `role="search"` or
  `aria-label`, a native submit button, and results filtered server-side from `q`. There is no result count
  or `aria-live` announcement; the no-results message is plain text.
- **Actual:** search works via a full-page GET, but assistive tech and users get no landmark or result count.
  **Expected:** search landmark, labelled input, announced result count.
- **Impact:** minor; search still functions.
- **Correction:** add `role="search"`, an accessible form label, and a polite result-count/status message.
- **Verification:** Confirmed static. Keyboard/screen-reader behaviour not tested.
- **Remediation:** Open · **Likelihood:** Low · **Impact:** Low

### UX-04 — Anonymous console shells show workspace chrome before sign-in — INFORMATIONAL
- **Category:** First-impression / misleading state · **Routes:** `/app`, `/admin`
- **Evidence:** production returns 200 HTML containing “Loading your workspace” and console chrome to
  anonymous visitors (37 kB). HEAD redirects server-side, but the deployed build does not. Detailed in
  ROUTE-05.
- **Impact:** a signed-out visitor or stale bookmark briefly sees an internal-looking console shell, then is
  redirected.
- **Correction:** deploy HEAD and verify a 307; otherwise gate at middleware.
- **Verification:** Confirmed from production HTML only; no visual timing observed.
- **Remediation:** Mitigated in code, not deployed · **Likelihood:** Certain · **Impact:** Low

### UX-05 — Duplicate editors for Growth and identity — INFORMATIONAL
- **Category:** Duplicate screens · **Routes:** `/app/growth` vs `/app/growth/overview`,
  `/app/smart-cards` vs `/app/identity`
- **Evidence:** nav points to `/app/growth/overview` (`src/lib/customer-nav.ts:119`) while `/app/growth`
  renders the full `GrowthCenter`; nav “Smart Cards” marks `/app/identity` active as well
  (`src/lib/customer-nav.ts:112`). Both tab sets are real and functional.
- **Impact:** two URLs for one job can present different chrome/initial tab; bookmarks and support links may
  land users in a different view than the sidebar suggests. No broken destination.
- **Correction:** redirect aliases to the canonical URL, or label the alternate view explicitly.
- **Verification:** Confirmed static; neither screen visually compared.
- **Remediation:** Open (design decision) · **Likelihood:** Low · **Impact:** Low

### UX-06 — No handler-less controls found in static review — INFORMATIONAL (positive)
- **Category:** Dead button check · **Component:** all TSX
- **Evidence:** 708 buttons; 19 heuristic suspects manually inspected; all are submit buttons inside forms
  with `onSubmit` handlers (help, team booking, envelopes, market tools, assistant admin). 0 bare anchors,
  0 placeholder hrefs. One form without `action` (`/help`) still submits a native GET.
- **Impact:** none found. **Caveat:** a handler existing does not prove the business operation succeeds; no
  click or mutation was executed.
- **Verification:** Static only.

## 3. Accessibility observations deferred

Form labels, focus order, contrast, modal focus traps, table semantics, chart alternatives and reduced-motion
are assessed in `ZENVIO_ACCESSIBILITY_AUDIT.md`. This report does not duplicate or pre-empt those findings.

## 4. Visual defect candidates requiring a rendered check

These were **not** confirmed and must not be treated as defects until observed:

- Long tables in admin marketplace/suppliers and financial intelligence on narrow widths.
- Modal/drawer height with the on-screen keyboard on `/app/inbox` and booking forms.
- The `/p/[slug]` public profile at 320–390 px with long business names and action rows.
- Sticky headers/bottom bars overlapping content in the workspace shell.
- Seasonal Christmas PWA icons/branding versus the standard logo in installed mode.

## 5. Not verified

- No screenshots, no viewport resizing, no iOS Safari/Android Chrome, no screen reader, no zoom/reflow test.
- No contrast measurement; no computed-style or layout measurement.
- No signed-in workspace or admin console was viewed.
- Therefore this audit cannot state that the UI “looks right”, is consistent, or is free of overlap/clipping;
  it only reports source-level terminology, state-handling and control findings.
