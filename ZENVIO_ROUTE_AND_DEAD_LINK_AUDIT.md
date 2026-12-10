# ZENVIO_ROUTE_AND_DEAD_LINK_AUDIT

**Audit date:** 2026-12-06
**Commit audited:** `03be42e` (branch `freebuff/7b634b9f79b7a73c242fdc3a`)
**Production checked:** https://gozenvio.com (serves an older build than `03be42e`; see INFRA report)
**Method:** static route/link resolution over the whole `src/` tree + controlled anonymous HTTPS GETs.
**Read-only:** no source changes, no accounts, no authenticated actions, no form submissions, no load testing.

## 1. Scope and method

1. Enumerated every App Router `page.tsx`, `route.ts`, `layout.tsx`, `not-found`, `error` and `loading` file.
2. Extracted every literal internal destination from `href`, `router.push/replace` and `redirect()` across
   `src/**/*.ts(x)` (628 occurrences) and resolved each against the route set, including dynamic segments,
   rewrite targets, and non-page file routes (`/c/[token]`, `/p/[slug]/*`).
3. Reviewed navigation models (`src/lib/customer-nav.ts`, `src/lib/admin-console-nav.ts`,
   `src/lib/admin-sections.ts`, public header/footer/nav components) for destinations, visibility gates
   and duplicates.
4. Reviewed redirects (`next.config.ts`, `middleware.ts`), legacy booking-slug aliases, Smart Card token
   redirects, robots and sitemap consistency.
5. Spot-checked 21 anonymous production paths (HTTP status, redirect target, content-type, size) with 1 s
   spacing. No authenticated page or API was exercised.

**Limits:** no click-through of 708 buttons, no signed-in navigation, no visual inspection, no iOS/Android
device testing. Button inspection was static (JSX/HTML), not executed.

## 2. Inventory

| Surface | Count | Notes |
|---|---|---|
| Page routes (`page.tsx`) | 90 | 45 public/auth/booking + 45 `/app` + `/admin` console pages |
| API route handlers | 163 | 41 admin, 122 customer/public/integration |
| Non-page public handlers | 6 | `/c/[token]`, `/p/[slug]/{booking,click,lead,qr,vcard}` |
| Layouts | 24 | root, app, admin, marketing, marketplace, demo and console sections |
| Error/loading boundaries | 11 | root + `app`, `admin`, `p`, `portal` boundaries |
| Internal literal links resolved | 628 | 0 genuinely unmatched after dynamic/root normalization |
| Buttons inspected statically | 708 | 0 confirmed handler-less; see §6 |

### 2.1 Public, auth and booking pages

`/`, `/about`, `/features`, `/pricing`, `/privacy`, `/terms`, `/contact`, `/help`, `/support`, `/demo`,
`/early-access`, `/marketplace`, `/marketplace/order`, `/marketplace/orders`, `/marketplace/p/[id]`,
`/marketplace/studio/[id]`, `/shop/[host]`, `/gift-card`, `/review`, `/purchase/complete`,
`/sign-in`, `/sign-up`, `/reset-password`, `/sign`, `/sign/envelope`, `/team/accept`,
`/book/[host]`, `/book/[host]/[event]`, `/p/[slug]`, `/portal/[token]`, `/cancel`, `/class-cancel`,
`/reschedule`, `/classes/[id]`, `/team/[organization]/[event]`, `/request/[host]`, `/waitlist-offer`,
`/c/inactive`, `/maintenance`, `/not-found` (implicit).

### 2.2 Workspace pages (`/app`)

`/app`, `/app/calendar`, `/app/clients`, `/app/inbox`, `/app/business-profile`, `/app/team`,
`/app/smart-cards`, `/app/smart-cards/nfc-studio`, `/app/identity`, `/app/identity/{analytics,cards,contacts,design,nfc,qr}`,
`/app/documents`, `/app/templates`, `/app/payments`, `/app/growth`, `/app/growth/overview`, `/app/marketing`,
`/app/automation`, `/app/jobs`, `/app/connections`, `/app/billing`, `/app/notifications`, `/app/feedback`,
`/app/support`, `/app/assistant`, `/app/referrals`.

### 2.3 Admin pages (`/admin`)

`/admin`, `/admin/early-access`, `/admin/team`, `/admin/billing`, `/admin/financial-intelligence`,
`/admin/entitlements`, `/admin/suppliers`, `/admin/marketplace-tools`, `/admin/nfc`, `/admin/support-ops`,
`/admin/support-ops/popout`, `/admin/feedback`, `/admin/smarty`, `/admin/email-preview`, `/admin/launch`,
`/admin/assistant`, `/admin/support`, `/admin/operations`, `/admin/assistant`, `/admin/preview`,
`/admin/setup`, `/admin/economics`. `/admin/gelato` is a permanent 307 to `/admin/suppliers?view=integrations`
(`next.config.ts:8-16`); it is deliberately not a page.

### 2.4 API groups

```
admin(41) marketplace(13) calendars(8) growth(6) bookings(6) support(5) messaging(5)
billing(5) video(4) profile(4) portal(4) nfc(4) reviews(3) assistant(3) smart-profiles(2)
profile-design(2) marketing(2) inbox(2) classes(2) auth(2) plus 40 single-route groups.
Full list: `find src/app/api -name route.ts` (163 files).
```

## 3. Navigation and link resolution results

- **Customer navigation** (`src/lib/customer-nav.ts:44+`) contains 34 destinations covering workspace,
  business, connected and account groups. Every destination exists in the route inventory, with two
  aliases that intentionally share a page (`/app?view=…`, `/demo?view=…`).
- **Admin navigation** (`src/lib/admin-console-nav.ts`) destinations all resolve; `/admin/gelato` resolves
  through the configured 307. `/admin/support-ops/` normalizes to `/admin/support-ops`.
- **Public header/footer/nav** (`src/components/public-site-{header,footer,nav}.tsx`) destinations are all
  real pages; no placeholder anchors, no `href="#"`, no `javascript:` URLs (0 bare `<a>` without `href`).
- **Marketing CTAs** resolve to `/sign-up`, `/pricing`, `/demo`, `/early-access`, `/contact`; all 200
  anonymously.
- **Auth redirects**: `/app`/`/admin` pages call `getAuth().api.getSession()` and redirect to `/sign-in`
  (HEAD, `src/app/app/page.tsx:14-16`, `src/app/admin/page.tsx:21-23`). Production behaviour differs; see
  ROUTE-05.
- **Legacy/alias routes**: published Smart Card slugs resolve through `private.smart_profile_slug_redirects`;
  `/c/[token]` maps physical cards to `/p/{slug}`, `/book/{slug}`, review or website destinations and sends
  invalid/inactive cards to `/c/inactive` (`src/app/c/[token]/route.ts:42-70`). Booking slug aliases resolve
  via `resolveBookingSlug` and redirect to the canonical `/book/{slug}` (`src/app/book/[host]/page.tsx:17-26`).
- **Sitemap** lists 9 marketing URLs; all returned 200. **Robots** disallows the private surfaces
  (`src/app/robots.ts`). `/p` is excluded from robots and additionally sets `robots: {index:false}` per
  profile (`src/app/p/[slug]/page.tsx:44-49`).

## 4. Findings

### ROUTE-01 — Admin alert "Open" links point to two routes that do not exist — MEDIUM
- **Category:** Broken link / operational UX · **Component:** Financial Intelligence alerts
- **Route:** `/admin/connections`, `/admin/pricing` (rendered from `/admin/financial-intelligence`)
- **Evidence:** `src/lib/financial-intelligence.ts:193`, `:746`, `:769` create alert `href` values
  `/admin/connections` and `/admin/pricing`. The alert list renders them as links:
  `src/components/financial-intelligence.tsx:1013` (`<Link className="ds-btn" href={a.href}>Open</Link>`).
  Neither path exists under `src/app/admin/` (the real surfaces are `/app/connections` and
  `/admin/billing` / `/admin/launch`), and no redirect exists in `next.config.ts`.
- **Reproduction:** sign in as master admin → Financial Intelligence → Alerts → any database-unavailable,
  provider sync-error or pricing-discrepancy alert → click **Open**.
- **Actual:** navigation to a 404 (or `/admin` fallback, depending on deployment) from the incident UI.
  **Expected:** the alert opens the page where the problem is fixed.
- **Impact:** during an operational incident the remediation link is a dead end; an admin must find the
  correct console manually.
- **Correction:** change the three targets to `/app/connections` (provider credentials) and
  `/admin/billing` or the launch console pricing view; add a route-existence assertion to
  `admin-console-nav`/financial tests.
- **Verification:** Confirmed by static route inventory (the two paths have no `page.tsx`). Link click not
  executed (requires master-admin session).
- **Remediation:** Open · **Likelihood:** High when the alert fires · **Impact:** Medium (ops delay)

### ROUTE-02 — Missing booking/profile/portal slugs answer HTTP 200 (soft 404) — LOW
- **Category:** Route semantics / SEO · **Routes:** `/book/[host]`, `/p/[slug]`, `/portal/[token]`,
  `/shop/[host]`
- **Evidence (dynamic):** `GET /book/doesnotexist` → 200, HTML 24,154 B, title “Choose an appointment”;
  `GET /p/doesnotexist` → 200, title “Profile not found”; `GET /portal/doesnotexist` → 200;
  `GET /shop/doesnotexist` → 200. The UI correctly shows an unavailable state:
  `src/components/booking-profile.tsx:71-77` (client-fetched error), `src/app/p/[slug]/page.tsx:25-40`
  (`MissingProfile` explicitly chosen over `notFound()`), portal skeleton/error in
  `src/components/client-portal.tsx:137-138`.
- **Reproduction:** open any of those URLs anonymously and inspect status + body.
- **Actual:** 200 with a “not available” page. **Expected:** 404 (or 410) for unknown/expired bearer
  resources, so crawlers, link checkers and monitoring see the truth.
- **Impact:** search engines and uptime/link monitors treat dead booking links as live; cached/shared links
  give no status signal. `robots` blocks `/book` and `/portal`, and `/p` sets noindex, which limits SEO harm.
- **Correction:** return `notFound()` from server components where the resource lookup can run server-side;
  for client-fetched booking/portal pages, add a server-side existence probe or a route handler that sets
  the status, and render the friendly unavailable page from `not-found.tsx`.
- **Verification:** Confirmed dynamically (anonymous GET). No authenticated variant tested.
- **Remediation:** Open · **Likelihood:** Certain · **Impact:** Low

### ROUTE-03 — `/api/catalog` is shipped but dead; production returns 404 — LOW
- **Category:** Dead API / documentation drift · **Route:** `/api/catalog`
- **Evidence:** `src/app/api/catalog/route.ts` exists (7 lines) and is built, but no component, test or
  documented client references it (`code_search` for `/api/catalog` returns only the route file). Production
  `GET /api/catalog` → 404, while docs state the route was deleted.
- **Impact:** dead surface and stale documentation; small unnecessary attack/support surface.
- **Correction:** delete the route and its inventory mention, or document it as an operational endpoint if
  it is intentionally kept.
- **Verification:** Confirmed (static + anonymous production probe).
- **Remediation:** Open · **Likelihood:** Certain · **Impact:** Low

### ROUTE-04 — Disabled marketplace returns a bare 404 with the homepage title — LOW
- **Category:** Feature gating / dead link · **Route:** `/marketplace` and children
- **Evidence:** `src/lib/studio/page-access.ts:8` calls `notFound()` when
  `marketplaceVisible()` is false; visibility comes from `private.platform_settings`
  (`src/lib/marketplace-visibility.ts:4-8`). Production: `GET /marketplace` → 404, and the HTML `<title>` is
  the marketing homepage title (`Zenvio — Good things, on the calendar.`) rather than a 404 title.
  `GET /marketplace/orders` → 307 `/sign-in`; `GET /marketplace/p/x` → 404. The customer nav item is hidden
  while gated (`src/lib/customer-nav.ts:190`), so this affects shared/direct URLs, not the sidebar.
- **Actual:** direct link shows an unexplained 404 with marketing metadata. **Expected:** a clear
  “marketplace isn’t open yet” page, or a redirect to a page that explains availability.
- **Impact:** customers following a shared storefront link conclude the site is broken; support load;
  wrong metadata in link previews.
- **Correction:** render a gated landing state (200 or 404 with correct metadata and explanation) instead of
  `notFound()`, or redirect to a marketing page with a notice.
- **Verification:** Confirmed dynamically + static. Visibility flag value in production inferred from 404.
- **Remediation:** Open · **Likelihood:** Medium · **Impact:** Low

### ROUTE-05 — Unauthenticated `/app` and `/admin` return HTTP 200 console shells — INFORMATIONAL
- **Category:** Route semantics / information disclosure · **Routes:** `/app`, `/admin`
- **Evidence (dynamic):** both return 200 HTML (37,330 B and 22,704 B) with the public CSP. `/app` contains
  “Loading your workspace” and no email/customer data or totals; `/admin` contains the console title only.
  HEAD redirects server-side (`src/app/app/page.tsx:14-16`, `src/app/admin/page.tsx:21-23`), so this is a
  deployment/runtime streaming difference (Next can flush a 200 shell before a redirect settles), matching
  the production-build drift noted in the INFRA report.
- **Impact:** status-code-based monitoring cannot distinguish signed-out from signed-in consoles; a brief
  console shell is shown to anonymous visitors before the client redirect. No data exposure found.
- **Correction:** deploy `03be42e` (P1 chain) and verify `/app`/`/admin` redirect status on the deployed
  build; if streaming still forces 200, gate at middleware with a 307.
- **Verification:** Confirmed dynamically; no data-leak found in the returned HTML.
- **Remediation:** Mitigated in code, not deployed · **Likelihood:** Certain · **Impact:** Low

### ROUTE-06 — Duplicate/legacy identity and growth surfaces all resolve — INFORMATIONAL
- **Category:** Information architecture · **Routes:** `/app/smart-cards`, `/app/identity`,
  `/app/business-profile`, `/app/growth`, `/app/growth/overview`, `/c/[token]`
- **Evidence:** `/app/smart-cards` renders `<SmartCards />` and `/app/identity` renders
  `<SmartCards initialTab="profile" hub />` (`src/app/app/smart-cards/page.tsx:6`,
  `src/app/app/identity/page.tsx:9`). The nav “Smart Cards” item marks both `/app/smart-cards` and
  `/app/identity` active (`src/lib/customer-nav.ts:107-112`). `/app/growth` renders the full `GrowthCenter`
  while the nav points at `/app/growth/overview` (`src/lib/customer-nav.ts:119-124`). All resolve; none 404.
- **Impact:** two editable entry points for one business identity can diverge in perceived behaviour, and
  bookmarks may land on a different tab than the nav implies. Not a broken route.
- **Correction:** decide one canonical editor URL and redirect the aliases, or label the non-canonical tab
  explicitly.
- **Verification:** Confirmed static; behaviour of each tab not executed.
- **Remediation:** Open (design decision) · **Likelihood:** Medium · **Impact:** Low

### ROUTE-07 — Sitemap/robots consistency — INFORMATIONAL
- **Category:** Crawlability · **Component:** `src/app/sitemap.ts`, `src/app/robots.ts`
- **Evidence:** sitemap lists only marketing pages; robots disallows app/admin/api/portal/sign/cancel/
  reschedule/team/request/book/demo/marketplace/support. Not disallowed and not in the sitemap:
  `/p`, `/shop`, `/review`, `/gift-card`, `/c`, `/classes`, `/waitlist-offer`, `/purchase/complete`.
  `/p` is noindex per profile; `/shop` has no robots metadata.
- **Impact:** intentional for `/p`; `/shop` storefronts may be indexed while `/marketplace` is blocked —
  a product decision rather than a defect.
- **Correction:** document the intended indexability of `/shop` and `/review`; add rules if they should be
  excluded.
- **Verification:** Confirmed static + robots/sitemap fetched (200).
- **Remediation:** Open (policy) · **Likelihood:** Low · **Impact:** Low

## 5. Redirects verified

| Source | Result | Evidence |
|---|---|---|
| `/admin/gelato` | 307 → `/admin/suppliers?view=integrations` | `next.config.ts:8-16`, production probe |
| `/marketplace/orders` | 307 → `/sign-in` (anonymous) | production probe |
| `www.gozenvio.com`, `zenzio-two.vercel.app` | 307 → `gozenvio.com` | `src/middleware.ts:50-58` |
| `/book/{alias}` | redirect to canonical `/book/{slug}` | `src/app/book/[host]/page.tsx:17-26` |
| `/c/{token}` | 302 → profile/booking/review/website, or `/c/inactive` | `src/app/c/[token]/route.ts` |
| unknown `/book|/p|/portal` | 200 soft 404 | production probes (ROUTE-02) |

No redirect loop or chain longer than one hop was found in the inspected configuration.

## 6. Buttons and forms (static only)

- 708 `<button>` elements exist. A heuristic flagged 19 without an adjacent `onClick`/`type`/`disabled`;
  manual inspection of the six plausible suspects showed all are submit buttons inside forms with an
  `onSubmit` handler (help search, team booking, envelopes “Save template”, market tools, assistant admin).
- 0 `<a>` elements without `href`. 0 `href="#"`, `javascript:` or placeholder anchors.
- 1 `<form>` without `action`/`onSubmit`: `/help` search (`src/app/help/page.tsx:72`). It submits a native
  GET with `name="q"` and the page reads `searchParams`, so search still works, but it has no
  `role="search"` or explicit method and is not a JS-driven filter.
- **Not tested:** actual clicks, focus order, keyboard activation, and success/failure of each mutation.
  No conclusion is drawn about whether each button achieves its business outcome.

## 7. Not verified

- Every authenticated route and every POST/PATCH/DELETE workflow (no accounts/session/DB).
- Whether `/marketplace` visibility is intended to be off in production (no admin access to
  `private.platform_settings`).
- Legacy production Smart Card/NFC tokens (no real token available).
- Search-engine indexation and social previews (no crawler/social fetch performed).
- Mobile/visual layout (see UX report; no screenshots taken).
