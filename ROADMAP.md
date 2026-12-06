> Current launch execution and complete route inventory are tracked in [the final audit](docs/qa/FINAL_LAUNCH_AUDIT.md). Earlier release notes below are historical evidence.

# Zenvio 3.0 implementation status

Read docs/ROADMAP.md and docs/qa/ZENVIO_2_0_FULL_QA_AUDIT.md for historical features and evidence. This document tracks the requested backend launch delta. Classification is source-based until current tests prove otherwise.

| Area | Status | Remaining acceptance / implementation |
|---|---|---|
| Auth, booking, tenant boundaries | Verified complete in isolated baseline CI | Final revision and real-provider acceptance required |
| Google/Microsoft calendars | Implemented but unverified live | OAuth/refresh acceptance; external editing incomplete |
| Stripe Billing/Connect | Billing open in production; Connect implemented but unverified live | Billing: production smoke test after opening and add-on acceptance. Connect: platform/test-mode review, webhook setup and host capability checks before `APPOINTMENT_PAYMENTS_ENABLED` |
| Email queue/webhooks/inbound | Implemented but unverified live | Verified inbound domain, separate secret, sender and reply acceptance |
| SMS / Telnyx | Implemented but unverified live | Approved sender/campaign, delivery/consent acceptance; automatic reminders implemented behind a separate flag |
| AI / Gemini / Workers AI | Implemented but unverified live | Model/tool/privacy approval and budget acceptance |
| Daily / R2 | Implemented but unverified live | Private-room/storage/scanner acceptance; actual video usage incomplete |
| Packages / gift cards / membership / coupons | Implemented but unverified | Latest settlement/concurrency CI and separate gated Connect checkout acceptance |
| Loyalty | Incomplete | Internal ledger exists; rewards/referrals/reviews/journeys incomplete |
| Recurrence / classes / waitlists | Implemented but unverified live | Free recurrence, capacity, credit admission and cancellation offers; paid recurrence/exclusive holds incomplete |
| Locations / travel buffers | Not started | Multi-location and service-area rules |
| Workflows / invoices | Incomplete | Existing durable workflows retained; advanced journeys/payment schedules incomplete |
| Sequential/drawn signing | Implemented but unverified live | Isolated ordering/evidence tests pass; independent identity provider incomplete |
| Supplier automation | Blocked by external configuration | Real catalog reads only; ordering/returns/refunds incomplete |
| Admin metrics / controls | Incomplete | Actual aggregate/provider data implemented; cohorts and full usage/margins incomplete |
| Widgets / mini-sites | Incomplete | Existing public booking pages; new backend configuration incomplete |
| Export/deletion | Implemented but unverified | Additional histories and retention blockers require final revision CI |
| Shared contracts | Implemented but unverified | Published contracts; frontend adoption and complete forms remain |

All unsupported capabilities remain disabled. “Verified complete” requires final-revision evidence and, for providers, real authorized acceptance.

## Current backend implementation delta

Implemented but live-provider-unverified: Gemini/Workers AI abstraction and spending controls; Telnyx outbox/consent/receipts; Daily private access; optional scanned R2 uploads; internal credit ledger; sequential/drawn signing and final-PDF evidence; free atomic recurring appointments; actual-data admin APIs and Stripe revenue snapshots; Printful catalog reads. See docs/LAUNCH_OPERATIONS.md for hard boundaries. These do not complete all advanced engines.

### Original 25-category coverage

| # | Category | Classification on this release |
|---|---|---|
| 1 | Branding / marketing | Implemented but unverified by backend workstream; frontend-owned |
| 2 | Authentication / onboarding | Existing implementation; isolated acceptance passes, real email acceptance blocked |
| 3 | Scheduling / availability | Existing core verified in isolated CI; advanced capacity/location rules incomplete |
| 4 | Public booking | Existing core verified in isolated CI; provider-live acceptance blocked |
| 5 | Calendar integrations | Implemented but live-provider-unverified; external editing incomplete |
| 6 | Email / notifications | Implemented but delivery-unverified; inbound routing not started |
| 7 | Contacts / CRM | Existing core verified in isolated CI; import/merge incomplete |
| 8 | Master administration | Implemented but new metrics/frontend integration unverified |
| 9 | Integration vault | Existing encryption retained; new key fields implemented, provider validation blocked |
| 10 | Subscriptions / Stripe Billing | Blocked by external test-mode/catalog acceptance; annual pricing not approved |
| 11 | Teams | Existing isolated workflows verified; remaining ownership/invitation scope incomplete |
| 12 | Document signing | Sequential/drawn/evidence implemented; isolated fixtures pass; identity provider blocked |
| 13 | Security / legal | Release fixtures pass; provider/retention/security certification not claimed |
| 14 | Customer messaging | Telnyx/inbox bridge implemented, unverified live; inbound email incomplete |
| 15 | Advanced intake | Existing forms plus calendar privacy opt-in implemented; frontend adoption incomplete |
| 16 | Contractor workflows | Existing isolated API/browser fixtures pass; real settlement blocked |
| 17 | Advanced CRM | Internal credit ledger implemented; memberships/rewards/referrals incomplete |
| 18 | Workflow automation | Existing queue/actions verified in isolation; advanced journey actions incomplete |
| 19 | Appointment payments | Blocked by external Connect/test-mode acceptance; no live charges made |
| 20 | Analytics / reporting | Real aggregate APIs and reconciled MRR snapshots implemented; cohorts/margins incomplete |
| 21 | Marketplace | Existing native/manual fulfillment verified in isolation; real catalog purchasing blocked |
| 22 | Supplier integrations | Printful read adapter implemented; ordering/returns/refunds blocked |
| 23 | Public API / webhooks | First-party APIs and signed callbacks implemented; public developer platform not started |
| 24 | Video | Daily access implemented; actual usage/webhooks/live acceptance blocked |
| 25 | AI / advanced automation | Provider abstraction and approval/usage controls implemented; real models/terms acceptance blocked |

No entire partially implemented category is relabeled Verified complete based only on source presence.

Waitlist/attendance delta: owner-scoped opt-in lists, durable cancellation offers, expiring hashed offer tokens, idempotent acceptance and audited ended-appointment attendance/policy APIs are implemented. Frontend offer review and live email acceptance are still required. Classes/capacity, paid waitlists and automatic no-show fees are not implemented.

## October 31 implementation reconciliation

The later implementation supersedes older “not started” statements above: classes/capacity and credit admission are implemented with migrations 049–050; package checkout, monthly membership grants, gift-card redemption, coupons and proportional refund recovery are implemented with migration 051; authenticated inbound email threading is implemented with migration 052. No live-provider acceptance is implied. Checkout requires separate release-validation and live flags; inbound replies require a verified domain and separate signing secret. Frontend forms remain integration work.

Customer journeys now available in the release candidate: `/app/growth`, `/shop/[host]`, `/gift-card`, `/purchase/complete`, `/classes/[id]`, `/class-cancel` and `/waitlist-offer`. Automated SMS reminders now use the durable outbox with explicit appointment consent and current-booking checks, disabled by default. Class creation currently exposes free sessions; credit admission remains an owner API. Full external-provider acceptance, advanced growth/workflow and supplier scope remain open.


## Marketing, attribution and reviews (Claude branch `launch/claude-experience`)

Migration 055 adds `private.booking_sources`, `private.booking_page_views`, `private.review_requests` and `private.reviews`. It is additive and changes no earlier migration or contract.

- `/api/book` records a validated source after a successful reservation, inside `after()` with errors swallowed. Booking behavior is unchanged.
- New routes:
  - `POST /api/marketing/visit` (public, same-origin, throttled, aggregate only)
  - `GET /api/marketing/sources` (owner)
  - `GET/POST /api/reviews` (owner)
  - `POST /api/reviews/submit` (token)
  - `GET /api/reviews/public` (published summary)
- New pages: `/app/marketing` and `/review` (token in fragment). `public/widget.js` adds a floating booking button.
- Account export includes the new histories.
- Review emails use the existing Resend key. Without it, owners get a private link to share.
- Status: implemented and verified end to end against a local Postgres in a production build. Live email delivery is unverified.

Daily usage continuation: signed participant-session ingestion, room history, tenant/master usage APIs and estimated costs are implemented; final provider-billed reconciliation and live acceptance remain unverified. Migration 056 is additive. Invalid provider cap values now fail closed before reservation queries.

Coupon administration continuation: owner creation/pause/reactivation now has a user-facing flow and scoped status API; class date entry uses a native local picker with DST validation. Provider checkout activation is unchanged. No migration is needed.

## Marketplace upgrade: custom branding, printing, promotional and NFC products

One unified marketplace; see [docs/MARKETPLACE_AUDIT.md](docs/MARKETPLACE_AUDIT.md) for the reuse assessment. Migration 057 is additive.

| Priority | Item | Status |
| --- | --- | --- |
| P0 | Existing marketplace audit | Completed |
| P0 | Supplier acquisition dashboard (Admin → Suppliers & pricing) | Completed and verified |
| P0 | Supplier integration framework | Partially implemented: supplier records track connector, API availability and integration status; Printful read-only adapter exists; no shared submit/track interface yet |
| P0 | First verified supplier connector | Blocked: needs approved account and credentials |
| P0 | Product category expansion (6 families, 47 categories, backward compatible) | Completed and verified |
| P0 | Supplier-backed product catalog | Partially implemented (manual products with supplier SKU; Printful catalog read-only) |
| P0 | Retail pricing engine and below-cost guard | Completed and verified |
| P0 | Storefront upgrade | Partially implemented (family navigation); product pages and premium redesign pending |
| P0 | Product customization MVP and brand asset uploads | Partially implemented (existing options and artwork upload); Brand Studio not started |
| P0 | Stripe checkout integration | Existing checkout reused; guest checkout completed and verified (migration 058) |
| P0 | Order management and supplier fulfillment tracking | Existing manual queue reused; automated submission blocked |
| P0 | Resend marketplace notifications | Implemented, awaiting Resend configuration: confirmation, in production, shipped, delivered and refunded emails are queued with the status change and sent once (idempotency key per order and kind); delivery verified up to the provider call |
| P0 | Admin cost visibility and marketplace economics | Completed and verified |
| P1 | NFC digital profiles, QR codes, permanent card links, deactivation and reassignment | Completed and verified |
| P1 | NFC physical product ordering | Blocked: needs manufacturing partner |
| P1 | Subscriber discounts | Partially implemented (rule field; checkout application pending) |
| P1 | Additional connectors, Brand Studio, business card editor, bulk pricing tiers, brand kits, templates, reorder | Not started |
| P2 | AI-assisted design, advanced mockups, corporate and team purchasing, multi-brand workspaces, automated supplier selection, supplier analytics, campaigns, recurring orders | Not started |

## Gelato: first live supplier integration (marketplace upgrade)

Gelato is the first supplier connected under the marketplace upgrade. It extends the existing catalog, checkout (including public guest checkout), order emails, orders and admin console; nothing was duplicated. Migration 061 is additive (numbered to avoid 059–060 reserved by the pricing workstream). Details and the activation checklist are in [docs/GELATO_INTEGRATION.md](docs/GELATO_INTEGRATION.md). Printful, 4over and NFC manufacturing partners stay on the broader marketplace roadmap above.

### P0 — Initial Gelato launch

| Item | Status |
| --- | --- |
| Gelato API connection (vault key, real authenticated test, health, error log) | Implemented, awaiting activation (no live key in CI; verified against a scripted Gelato API) |
| Product onboarding: admin-only browser, explicit selection, draft import, duplicate prevention | Implemented, awaiting activation |
| Catalog synchronization of imported products only (costs, tiers, availability, specs) | Implemented, awaiting activation |
| Product variants (sizes/colors), per-variant enable and retail override | Completed and verified (local integration and browser tests) |
| Retail pricing rules: global/category/product markup, minimum margin, minimum profit, minimum retail; automatic pause on unprofitable fixed prices | Completed and verified |
| Product customization (Brand Studio: uploads, text, fonts, colors, placement, print areas, saved designs) | Completed and verified |
| Artwork validation (format, size, DPI, transparency, bounds, safe zone) and server-rendered print PDFs | Completed and verified |
| Stripe checkout: existing flow (including guest checkout) extended with live supplier quote and server-side profit revalidation | Implemented, awaiting activation (live Stripe and Gelato quote not exercised) |
| Automated order submission after verified payment; idempotent, lookup-before-retry, manual review queue | Implemented, awaiting activation (no real order placed) |
| Fulfillment status synchronization (polling + tokenized webhook that re-fetches state) | Implemented, awaiting activation |
| Shipping tracking (carrier, number, link, shipped/delivered) | Implemented, awaiting activation |
| Customer notifications via the existing marketplace order-email queue (confirmation, production, shipped, delivered, refund, delay) | Implemented, awaiting activation (delivery unverified) |
| Master-admin management (Commerce → Gelato) with audit records | Completed and verified |
| Financial reporting (revenue, supplier cost, shipping, processing estimate, refunds, contribution) | Completed and verified (formulas; no live orders yet) |

### P1 — Marketplace expansion

| Item | Status |
| --- | --- |
| Advanced Brand Studio (rotation, layer locking, curved text, more fonts) | Not started |
| Reusable brand kits and saved design templates | Not started (saved designs per product exist) |
| Bulk ordering and quantity discounts | Partially implemented (supplier quantity tiers priced per item; mixed-size bulk entry not started) |
| Subscriber marketplace benefits | Partially implemented (rule field stored; not applied at checkout) |
| Promotional discount codes on marketplace checkout | Not started |
| Additional Gelato products | Ready for admin import |
| Improved mockup generation (photo-real product mockups) | Not started (approximate color preview only) |
| Additional supplier integrations (Printful ordering, 4over, NFC partner) | Not started |

### P2 — Advanced marketplace

AI-assisted design, team purchasing, multi-brand management, advanced supplier routing, promotional bundles, NFC smart business card manufacturing, digital business profiles beyond the existing smart profiles, and enterprise purchasing workflows: not started.


## Approved pricing revision: 2026-11-v3 (superseded)

Approved in November 2026 and retired when the surfaces were consolidated onto one catalog between 2026-11-22 and 2026-11-25: Individual $29.99, Teams $49.99 with 3 seats, extras $9.99 monthly. Those amounts are history, not the current offer. The single catalog in `src/lib/pricing-catalog.mjs` now sets Starter $9.99/$95.88, Professional $19.99/$191.88, Team $34.99/$335.88 with 3 included seats and an additional seat at $5.00/$48.00, monthly and annual respectively, and paid enrollment is open in production (see the November 25–December 6 window below). Current gates, unfinished meters and add-on acceptance are recorded in [docs/PRICING_AND_BILLING.md](docs/PRICING_AND_BILLING.md) and [docs/BILLING_LAUNCH_CHECKLIST.md](docs/BILLING_LAUNCH_CHECKLIST.md); `PRICING_IMPLEMENTATION.md` was removed in that consolidation.

## Customer service center (extends native support, migration 067)

Builds on the native support tickets from migration 066; the API contract, idempotent message references, attachments and reply emails are unchanged.

| Item | Status |
| --- | --- |
| Customer chat at `/app/support`: topics, online/away indicator, chat thread with images, mark resolved, 1–5 rating, reply to reopen | Built and verified locally (production build, browser end to end, existing support fixture) |
| Top-bar help button with unread badge and compact chat panel (Help Center, assistant and suggestion links) | Built and verified locally |
| Employee Support inbox: All / Mine / Unassigned, status, topic and name/email search; priority ordering; KPIs (needs reply, unassigned, waiting, first response, satisfaction) | Built and verified locally |
| Assign, priority, status, internal notes, saved replies (create/delete), "then wait / resolve" after a reply, customer context panel | Built and verified locally |
| "File as suggestion" sends a customer message to Suggestions & feedback; Customer service navigation group | Built and verified locally |
| Live updates (migration 068) | Built and verified locally: server-sent events push changes to customers, website visitors and the employee inbox (about 1–2 s end to end); slower polling takes over if a stream can't connect. Refresh buttons and a Live indicator on every support view |
| Website visitor chat (migration 068) | Built and verified locally: "Chat with us" on the home, pricing and help pages and at `/support`; no account needed; private token in an HttpOnly cookie, reply emails carry a private link; CAPTCHA when configured, rate limits and a honeypot; images are account-only |
| Employee alerts (migration 068) | Built and verified locally: chime and desktop notifications in the inbox, waiting count in the tab title and console navigation, email to away employees for new chats and replies to their assigned conversations (on/off per employee). Emails send once Resend is configured |

## November 17–21 release window: Digital Identity and public profile redesign

This section fills the gap between the 2026-11-12 checkpoint and `fc489fa` (2026-11-21), covering the PRs merged between 2026-11-17 and 2026-11-21 (#91–#110 plus the surrounding Nov 17 merges). The largest workstream was Digital Identity: PR #103 made the existing Smart Profile record the single identity layer behind Smart Cards, NFC Studio, QR codes, booking, contact exchange and analytics, with `/p/{slug}` as the canonical public URL and `/c/{token}` as the stable physical-card redirect. Content edits update the live profile without reprogramming printed cards or tags, and prior slugs keep resolving. Migrations 104–105 add the identity tables and slug guard and are additive; no earlier migration was rewritten.

Model, routes and entitlements are documented in [docs/DIGITAL_IDENTITY.md](docs/DIGITAL_IDENTITY.md); tag programming and device limits in [docs/NFC_STUDIO.md](docs/NFC_STUDIO.md).

| Work | Status |
| --- | --- |
| Digital Identity record, canonical `/p/{slug}`, `/c/{token}` redirects, slug redirect history (migrations 104–105) | Implemented, pending release QA; `tests/digital-identity.test.mjs` runs in the existing `npm test` job. No live acceptance claimed |
| Identity Management Center at `/app/identity` (profiles, cards, NFC, QR, contact exchange, analytics, design & branding) | Implemented, pending release QA; legacy Business Profile and Growth entry points deep-link into it |
| Profile analytics by link/card/QR/NFC, plus booking conversion from `booking_sources` | Implemented; conversions count only verified bookings, asserted in isolated tests |
| Contact exchange: vCard, privacy toggles, optional consented lead capture | Implemented, pending release QA |
| NFC Studio write/read and `/c/{token}?src=nfc` programming (PR #101, migration 103) | Implemented, pending device acceptance: the required iPhone (Capacitor) and Android physical-tag matrix has no recorded results |
| Entitlements: `features.smartCards` flag, 5 profiles / 50 cards / 100 NFC tags | Unchanged and not re-priced; ceiling copy points to Plan & billing |
| Public profile premium redesign (PRs #104, #107, #108, #109, #110) | Implemented, including layout and compact-card repairs and solid primary CTAs for contrast; page-by-page visual signoff on real devices is pending |

The eight-step acceptance checklist in `docs/DIGITAL_IDENTITY.md` remains open. Nothing in this window activates a provider flag, changes a Stripe price, raises a plan ceiling or makes a live charge.

### Other work merged in the same window

| Area | PRs | Status |
| --- | --- | --- |
| Smarty autocomplete, typed booking addresses, E.164 phones and team location policy (migrations 097–098) | #87, #91 | Implemented, awaiting Smarty vault credentials and activation; no live provider acceptance recorded |
| Inbox messaging repair and three-panel workspace (migrations 099–100) | #92, #98, #99 | Implemented, pending release QA; `tests/messaging-inbox-auth.test.mjs` covers the ACL and read-cursor fixes |
| Host appointment editing, move/duration handling and inbox acceptance (migrations 101–102) | #95, #96, #97 | Implemented, pending release QA |
| Support Operations Center, alerts and popout layout | #86, #89 | Implemented, pending release QA |
| Design-system migration and admin console IA: billing, subscriptions, clients, payments, navigation | #76, #84, #85, #90 | Implemented, pending page-level visual acceptance |
| Pricing v4, Stripe sync, Financial Intelligence, coupons and add-ons (migrations 086–087, 089, 091–094) | #74, #79, #80, #81, #83 | Implemented behind gates in this window; current catalog and activation gates are in [docs/PRICING_AND_BILLING.md](docs/PRICING_AND_BILLING.md) and [docs/BILLING_LAUNCH_CHECKLIST.md](docs/BILLING_LAUNCH_CHECKLIST.md) |
| Unified notification orchestration and provider sync degraded states (migrations 088, 090) | #78, #82 | Implemented, pending release QA |
| Blank `/p` profiles, blank card/navigation screens, public profile layout and CTA sizing | #100, #102 | Fixed; render and navigation regression tests added |
| Customer-facing copy honesty pass | #94 | Fixed; covered by `tests/customer-facing-content.test.mjs` |
| Platform polish and calendar copy | #88 | Implemented, pending release QA |
| Production deploy retries after Vercel rate limiting | #93 | Deployment operation only; no product change |

Migrations 086–105 added across this window are additive; no earlier migration was rewritten.

## November 22–25 release window: one pricing catalog, marketing restyle and public navigation

Main moved from `fc489fa` through PR #111 and a run of direct merges to 2026-11-25. This window replaced the versioned pricing surfaces with a single catalog, rebuilt the public chrome, and recorded a launch audit in [ZENVIO_FINAL_LAUNCH_QA_REPORT.md](ZENVIO_FINAL_LAUNCH_QA_REPORT.md) (audit commit `31b394a`, production deployment `dpl_4hw5NmszaxvqxpQRy3mbyXYfFxN9` READY/PROMOTED).

| Work | Status |
| --- | --- |
| One pricing catalog (`src/lib/pricing-catalog.mjs`) behind public pages, homepage, help, checkout, subscription changes, Stripe mappings, webhooks, entitlements, seats, customer billing, Master Admin, revenue reporting and financial intelligence; legacy v1–v4 modules, gates, endpoints and provisioning scripts removed | Implemented and deployed; the audit verified the approved amounts in production on `/pricing`, the homepage and `/api/pricing`. Checkout itself is still unaccepted |
| Live Stripe catalog: eight v4 prices (Starter, Professional, Team and extra seat, monthly and annual) matching the catalog amounts and intervals | Verified read-only in live Stripe (`livemode`, `zenvio_catalog_version=2026-11-v4`); Stripe holds 0 subscriptions, 0 invoices and 0 charges |
| Legacy v3 Stripe inventory archived after a zero-subscription check and explicit owner approval | Recorded in [LEGACY_PRICING_REMOVAL_REPORT.md](LEGACY_PRICING_REMOVAL_REPORT.md) and [docs/stripe-legacy-archive-manifest.md](docs/stripe-legacy-archive-manifest.md); financial history untouched. The audit snapshot taken that day still observed the v3 prices live, so the archive is recorded as a separate later action |
| Paid enrollment | Closed by design and verified closed: `/api/pricing` returns `previewOnly` with `enrollment.enabled: false`, and `/api/billing` returns `checkoutEnabled: false`. No Stripe test-mode acceptance has ever been recorded and the live webhook lacks three terminal-state events, so the audit's verdict on taking money is NO |
| Marketing restyle: rebuilt public surface, theme-aware chrome, shared footer, pricing aligned to the marketing layout, contrast fixes | Deployed and checked in production: 8 public pages × 5 widths (390–1920) with no horizontal overflow and an H1 on every page. This is not a signed-in screen review |
| Customer navigation: one model in `src/lib/customer-nav.ts` for the desktop rail, mobile bottom bar, More sheet, breadcrumbs and palette; consolidated settings; unified public header; new `/features` and `/about`; `/help` added to the sitemap | Verified in a production build: 643 tests passed, typecheck and build passed, responsive browser checks done (`tests/customer-navigation.test.mjs`). Authenticated wide-viewport screenshots were not taken, so signed-in visual acceptance remains open; `/support` and `/demo` are still missing from the sitemap |
| Admin console reorganisation and merged billing modules | Implemented, pending role-by-role QA: the audit had no master-admin session, so admin controls were not exercised |
| Migrations 106 (webhook terminal states), 107 (entitlement override catalog version) and 110 (single billing catalog) | Additive. 106/107 are recorded as applied by the promoted build and pass the guarded rollback harness 8/8; 110 landed after the audit and has no recorded application evidence here. The billing work also added `095_billing_stripe_hardening.sql` and `096_public_pricing_v4_display.sql`, reusing prefixes already held by the support-ops migrations, so duplicates 034/037/095/096 remain and files apply in filename order |
| Documentation consolidation: `PRICING_IMPLEMENTATION.md`, `docs/PRICING_V4_ACTIVATION.md` and `docs/SUBSCRIPTION_PACKAGES.md` removed; `docs/PRICING_AND_BILLING.md`, `docs/BILLING_LAUNCH_CHECKLIST.md`, `docs/BILLING_MIGRATION_AND_CLEANUP.md`, `docs/BILLING_ROLLBACK_PROCEDURE.md` and the Stripe catalog/archive references added | Documentation only; the checklist still states that paid checkout stays closed until every gate is cleared |
| Revenue Center | Not implemented: no schema, code or migration 108. The audit classifies it as a scope gap, not a switch to activate |

### Open items recorded by that audit

- Transactional email and password-recovery delivery are blocked without provider or mailbox acceptance, and signup succeeds without proving email ownership.
- Backup/PITR and a restore drill are blocked, and production schema was not directly inspected.
- No application-level error monitoring; alerting is platform-only.
- Signed-in 768/1440 customer and admin layouts were not viewed, and pricing at 1440 px was judged functional but not balanced (3+2 cards) with no follow-up visual acceptance.
- The audit covers `31b394a`. Later commits in this window, including the product-mock contrast fix on 2026-11-25, and this documentation change itself were not audited.

## November 25–December 6 release window: paid platform activation, Analytics Center and legal alignment

Main moved from `3cdcf8c` to `7c1c6ed` in 28 commits between 2026-11-25 and 2026-12-06, and the merged head is live: Vercel production deployment `dpl_3ator3512pS3KZMspCPzvuibsATT` is READY/PROMOTED for `7c1c6ed` with the `gozenvio.com` alias. Two new surfaces shipped — a master-admin Analytics Center and a published legal and consent layer — and billing moved from "implemented in code" to "open in production". On 2026-12-06 `GET https://gozenvio.com/api/pricing` returned `previewOnly: false` with `enrollment.enabled: true` for Starter, Professional and Team, monthly and annual, at the canonical amounts (999/9588, 1999/19188, 3499/33588; extra seat 500/4800). Add-ons still return `available: false`.

That open state is not one switch. `publicPricingSurface()` enables enrollment only when the `billing` settings row, `BILLING_VALIDATED=true`, the `launch_controls` checkout switch, live Stripe keys, the eight price mappings, full coverage of the 16-event webhook contract, a passing `stripe_sandbox_acceptance_passed` and a passing `billing_lifecycle_acceptance_passed` operation-log record (each within 30 days) all hold. All of them therefore exist in production; the acceptance records live in the production database, not in the repository.

| Work | Status |
| --- | --- |
| Email verification and signup hardening (`a02ef55`, 2026-11-30): enforcement derived from `mailReady()` instead of a second env read, 24 h single-use token, `verify-resend`, signup fails closed with 503 when no sender is readable, chat launcher removed from auth and pricing pages, mobile banner and fixed-chrome clearance | Implemented and deployed. The release handoff records 655 tests, typecheck and build passing. No live signup has been exercised: the handoff could not determine whether a verified Resend sender exists (production env carried no `RESEND_API_KEY` or `AUTH_EMAIL_FROM`), so the first real signup is still the acceptance step |
| Production release handoff and execution report ([ZENVIO_PRODUCTION_RELEASE_HANDOFF.md](ZENVIO_PRODUCTION_RELEASE_HANDOFF.md), [ZENVIO_FINAL_LAUNCH_EXECUTION_REPORT.md](ZENVIO_FINAL_LAUNCH_EXECUTION_REPORT.md), `3ad66fc`) | Documentation only. The handoff's "not pushed, not merged, not deployed" describes 2026-11-30 and is superseded by the promoted build above |
| Stripe webhook event contract of 16 events (`src/lib/webhook-events.mjs`, `9db8bdb`) with coverage and missing-event detection | Implemented, and now satisfied in production: paid enrollment fails closed while the existing endpoint lacks a required event. The 2026-11-30 read-only audit found seven events missing, so the endpoint was updated afterwards; the dashboard change itself is not recorded in the repository |
| Readiness from Stripe v2 event destinations and safe failure diagnostics (`9db8bdb`, `5017069`, `7228e96`) | Implemented: readiness matches the existing live endpoint by id, mode and production URL; admin diagnostics report the failing stage without returning credential values |
| Admin-only test-mode billing lifecycle harness (`POST /api/admin/launch/billing-lifecycle`, `9db8bdb`, `c874d61`, `5dccd5e`): canonical Starter checkout, subscription sync, entitlements, Team seats, grace and recovery, cancellation, portal, invoices, reporting, tenant isolation, driven through signed webhook deliveries | Implemented; test-mode only. A passing run writes the `billing_lifecycle_acceptance_passed` record that the open enrollment gate requires. Not run from this workspace, and the harness deliberately refuses live-mode keys |
| Feature-to-plan matrix and server enforcement (`src/lib/feature-matrix.mjs`, `requireFeature()`, `b71050f`): verified review requests, advanced client-portal link creation, growth tools and the AI assistant on Professional; Team workspace and roles | Enforced server-side, with retired plan ids (`individual`, `pro`, `team`, `teams`) resolving so historic subscriptions keep access. A bounded past-due grace window and past-due/unpaid/incomplete guidance with Update payment method are included (migration 111). Campaigns, advanced analytics, marketplace studio and authenticated API access remain ungated and are disclosed in `PENDING_PLAN_GATES` rather than claimed as enforced |
| Master Admin activation checklist of 12 go-live items (`src/lib/activation-checklist.ts`), with Unknown never counted as a pass | Implemented; readable only inside an authenticated master-admin session, so its current completion is not recorded here |
| Isolated CI fixtures so sign-up works without a mail provider (`src/lib/fixture-mode.ts`, `ZENVIO_ISOLATED_FIXTURES`) | Implemented behind a loopback-only guard that rejects production hostnames, remote databases and partial configuration (asserted in tests). The 2026-12-01 activation report records 680 tests, typecheck and build passing, plus every non-browser integration suite on a disposable Postgres; browser suites and Docker backup/restore stayed CI-only |
| Interaction repair across admin and customer drawers (`f1dd7d0`, `7d86a81`): errors surface where the action runs, copy/share/export and retry report real outcomes, duplicate submissions blocked, unsaved edits preserved | Fixed with source regression checks plus an isolated Playwright suite. Browser suites were not run in this workspace |
| Mobile fixed surfaces (`872f248`, `3c4502f`): one nav-height variable for install card, toasts, support and assistant panels, inbox rail and dialogs at 320–430 px | Fixed with a geometry browser suite; deployed, but not viewed on a device from here |
| Coupon browser check isolated from live Stripe (`a4e3e98`) | Test-only hardening: the coupon mutation is intercepted so a local run cannot create a real coupon |
| Analytics Center at `/admin/analytics` with tracked links (`ad8a2bd`, migration 108): ten views over traffic, acquisition, funnels, product, customers, revenue, live activity and system health, `/l/{slug}` redirects, allowlisted idempotent ingestion, daily rollups, 90-day retention function, audited CSV export | Implemented and deployed. [docs/ANALYTICS_CENTER.md](docs/ANALYTICS_CENTER.md) records 659 passing tests at the time; its “migration not applied, nothing deployed” status section predates the merge. Partial by design: server instrumentation covers registration and appointment creation only, so product and communications reports read zero; the retention purge has no schedule; no authenticated browser QA was run |
| Legal documents, consent and acceptance (`7c1c6ed`, migration 109): `/legal` hub plus `/terms`, `/privacy`, `/cookies`, `/sms-terms`, `/dpa`, `/subprocessors`, one canonical versioned source, consent notice gating first-party analytics (GPC and DNT always win), policy acceptance required and recorded at signup, privacy-request intake with a master-admin queue | Implemented and deployed; all seven public routes returned 200 on 2026-12-06, and a missing `/l/{slug}` returns 404. The audit in [docs/legal/ZENVIO_LEGAL_COMPLIANCE_AUDIT.md](docs/legal/ZENVIO_LEGAL_COMPLIANCE_AUDIT.md) lists the residual gaps rather than closing them |
| Plan-card copy and layout polish (`df264d2` through `3cdcf8c`) | Cosmetic and deployed; no acceptance claim |

### Corrections to earlier records

- The November 22–25 section records that paid enrollment was "closed by design and verified closed" and that migration 108 did not exist. Both were true for the 2026-11-24 audit and are no longer current: enrollment is open in production as of 2026-12-06, and migrations 108 (analytics), 109 (legal compliance) and 111 (billing payment recovery) now exist, closing the 108/109 gap that audit described.
- The same section records the legacy v3 Stripe prices as still live at audit time and the archive as a later action. The 2026-11-30 read-only check found `zenvio_individual_v3`, `zenvio_team_v3` and `zenvio_team_extra_v3` and their products already inactive, so that item is closed without a code change.
- Migration 110 remains the only recent migration that removes data (the retired `pricing` and `pricing_v3_launch_promotion` settings keys). Migrations 108, 109 and 111 are additive.

### Other work merged in the same window

| Area | Commits | Status |
| --- | --- | --- |
| October upgrade documentation reconciled with the single catalog | `46a823b` | Documentation only |
| Release and QA browser checks updated for canonical pricing, the read-only catalog, billing tabs and the Commerce nav group; filtered suppliers link disambiguated | `4cf6c8b`, `ac57454`, `c138b2b`, `78e2f10`, `691ab9e` | Test and copy changes only; no product behaviour |

### Open items at this head

- Enrollment is open, but no completed sale, invoice or smoke test is recorded in the repository. The eight-step production smoke test in [ZENVIO_PAID_PLATFORM_ACTIVATION_REPORT.md](ZENVIO_PAID_PLATFORM_ACTIVATION_REPORT.md) still applies, and add-ons stay unavailable until `ADDON_BILLING_VALIDATED` is set.
- Sandbox and lifecycle acceptance are evidenced only by production operation-log rows; there is no committed acceptance artifact.
- A verified Resend sender is still unconfirmed from here, so public sign-up is the first thing to test after any sender change.
- Production migration state (`private.schema_migrations` for 108, 109 and 111) could not be inspected; the build applies migrations, but application is unverified.
- Analytics needs wider server instrumentation, a scheduled retention purge, consent-management UI and authenticated browser QA before its reports are meaningful.
- Legal still needs a stated entity and address, governing law, an EU/UK representative, counsel review, one-click unsubscribe and a decision on link measurement before a consent choice; acceptance recording is best-effort after account creation.
- No full-suite count is recorded for the merged head `7c1c6ed`: the reports carry 655 (2026-11-30) and 680 (2026-12-01) for their own commits.

## Commercial launch checklist

| Work | Classification |
| --- | --- |
| Monthly catalog, pooled allowances, promotion, legacy preservation | Verified complete in release bef68ea |
| Credit pack review, history and checkout entry | Built, including purchase history; not on sale. Credit-pack checkout needs `ADDON_BILLING_VALIDATED`, a synced Stripe price and an active current-catalog subscription, and `GET /api/pricing` still reports every add-on `available: false` |
| Recurring checkout and price synchronization | Open in production as of 2026-12-06: paid enrollment, the launch checkout switch and `BILLING_VALIDATED` are on, Stripe sandbox and full application lifecycle acceptance are recorded, webhook coverage passes, and all eight canonical `2026-11-v4` price mappings exist. Add-on purchase stays gated by `ADDON_BILLING_VALIDATED`, and no completed sale or production smoke test is recorded yet (see the November 25–December 6 window above) |
| Recurring storage and SMS packs | Missing implementation |
| SMS retail activation | Blocked by provider economics and registration approval |
| Provider cost anomaly indicators | Built, pending release QA |
| Provider invoice reconciliation and actual contribution margin | Missing complete implementation |
| Internal live support (chat, employee inbox, topics, priority, availability, ratings, suggestion filing) | Built, pending release QA (migrations 066–067) |
| Support alerts | Built: in-console sound and desktop notifications plus email to away employees. Background push to a closed browser or phone is not implemented |
| System email design | Built: shared branded layout for all system emails (inbox preview text, action buttons named for the task, backup link, consistent footer); marketplace and admin alert emails now use it. Preview several samples at Admin → Email preview |
| Gelato fulfillment and live integrations | Built, pending provider acceptance |

See [launch readiness](LAUNCH_READINESS.md) for activation gates.
