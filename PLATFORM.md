# Zenvio — Platform Master Document

**Document version:** 1.2
**Date:** 12 December 2026
**Repository:** `tylperry1/Zenvio` (branch `main`)
**Production:** https://gozenvio.com (Vercel project `zenvio`)
**Last audited commit in this repository:** `ad9d442` (12 December 2026)
**Audience:** humans and AI models that work on this platform together.

> This is the single entry document. It explains what the platform is, what it does, how it is built, what works, what does not, and how to change it safely. Every statement here comes from the repository at the commit above. Where a feature is built but not proven live, the document says so. Do not upgrade a status without evidence.

## TL;DR

1. Zenvio is a business operations platform for service businesses.
2. It is one Next.js app on one Postgres database.
3. Main jobs: booking, clients, messaging, documents, payments, growth, identity and marketplace.
4. Live on gozenvio.com: public site, free accounts, booking, and paid enrollment.
5. Paid enrollment is open since 2026-12-06 for Starter, Professional and Team.
6. Gated off: add-ons, SMS, video, inbound email, growth checkout and supplier ordering.
7. Built but not proven live: Google/Microsoft sync, Stripe Connect, Gelato and the AI layers.
8. Missing: error monitoring, a backup drill, multi-location, a public API and a Revenue Center.
9. No completed paid sale is recorded in this repository.
10. First rule for a new model: change a status only with evidence. A passing build is not a live test.

---

## Contents

1. [How to use this document](#1-how-to-use-this-document)
2. [Product summary](#2-product-summary)
3. [Current release status](#3-current-release-status)
4. [Technology stack](#4-technology-stack)
5. [Run, build and verify](#5-run-build-and-verify)
6. [Repository map](#6-repository-map)
7. [Architecture and conventions](#7-architecture-and-conventions)
8. [Data model](#8-data-model)
9. [Authentication, roles and access](#9-authentication-roles-and-access)
10. [Feature catalog](#10-feature-catalog)
11. [Route map](#11-route-map)
12. [API surface](#12-api-surface)
13. [Pricing, plans and entitlements](#13-pricing-plans-and-entitlements)
14. [Environment variables and integration vault](#14-environment-variables-and-integration-vault)
15. [Feature flags and activation gates](#15-feature-flags-and-activation-gates)
16. [Design system and UX rules](#16-design-system-and-ux-rules)
17. [Testing and evidence](#17-testing-and-evidence)
18. [Known gaps and open work](#18-known-gaps-and-open-work)
19. [Change log](#19-change-log)
20. [Working protocol for AI models](#20-working-protocol-for-ai-models)
21. [Glossary](#21-glossary)

---

## 1. How to use this document

This file is a handoff contract. It has three jobs:

1. **Context.** Give a new model enough detail to work without reading 70 other documents.
2. **Truth.** Record what is verified, what is built but unverified, and what is missing.
3. **Process.** Define how models exchange work: request, change, evidence, handoff.

Rules for every model that edits this repository:

- Read this file first, then the specific document named in the feature row.
- Change code only. Do not change a status from "implemented, unverified" to "verified" because a build passed.
- Add a migration. Never edit an applied migration.
- Keep the change small and tied to one requirement.
- Update this file when behaviour, flags, prices, routes or status change.
- Write the evidence you actually ran. Say what you did not run.

Status vocabulary used in this document:

| Status | Meaning |
|---|---|
| **Verified** | A test or a live check proved it on the stated revision. |
| **Implemented, unverified** | Source, schema and UI exist and compile. Live provider or browser acceptance is missing. |
| **Partial** | Some paths work; named parts are missing. |
| **Blocked** | Cannot progress without an external account, key, approval or provider. |
| **Not started** | No schema, code or route exists. |

Evidence classes:

- **Production** — observed on gozenvio.com or a live provider API.
- **Automated** — test suite on an isolated database or build.
- **Build** — typecheck and production build only.
- **Static** — source review only.
- **Not run** — not executed in the reporting environment.

---

## 2. Product summary

Zenvio is a business operations platform for service businesses. It combines:

- **Scheduling** — booking pages, appointment types, availability, time zones, buffers, recurring bookings, classes, waitlists, team booking.
- **Client management** — contacts, history, notes, CSV export, client portal, segmentation.
- **Communications** — email queue with retries, unified inbox (email, SMS, internal notes), templates, attachments, inbound replies, support chat, help center.
- **Documents** — native e-sign envelopes and templates with audit evidence.
- **Payments** — Stripe subscriptions, Stripe Connect appointment payments, customer packages, memberships, gift cards, coupons, internal balances.
- **Growth** — marketing attribution, reviews, referrals, campaigns, growth offers, analytics.
- **Identity** — digital business profiles, Smart Cards, QR codes, NFC tags and contact exchange.
- **Marketplace** — internal storefront with print-on-demand suppliers (Gelato, Printful read-only), Brand Studio, orders and fulfillment.
- **AI** — Zenvio Assistant (Anthropic) with approval-gated actions, and Zenvio HQ, a private executive layer with five AI directors on free models only.
- **Administration** — master admin console, delegated staff permissions, entitlements, integrations vault, analytics center, legal and compliance center.

It is a single Next.js application with one Postgres database. There is no separate backend service.

Positioning line: “Run Your Business. Not Your Budget.”
Flagship plan: Professional.

---

## 3. Current release status

| Item | State |
|---|---|
| Public site and free accounts | Live on gozenvio.com. Registration, onboarding, workspace, booking and deletion are verified in production at earlier revisions. |
| Paid enrollment | **Open in production since 6 December 2026** (Starter, Professional, Team; monthly and annual). |
| Add-ons | **Unavailable.** Every catalog add-on returns `available: false` until `ADDON_BILLING_VALIDATED` and separate acceptance are complete. |
| Completed paid sale | **None recorded** in this repository. The production smoke test is still the acceptance step. |
| Transactional email | Implemented through Resend. A verified sender was not confirmed from the workspace. First real signup is the acceptance test. |
| SMS | Implemented (Telnyx outbox, Twilio retained). Disabled by flags and by carrier registration. |
| AI provider | Zenvio Assistant needs `ANTHROPIC_API_KEY`. HQ needs `GEMINI_API_KEY` or `GROQ_API_KEY` (free tier only). Neither key is stored in this repository. |
| Mobile / responsive | 12–13 December reports record fixes for small widths, iOS Safari zoom and fixed surfaces. Signed-in wide-viewport visual acceptance remains open. |
| Error monitoring | **Not present.** Platform-level alerts only. |
| Backup / restore drill | **Not recorded.** |
| Live check (12 December 2026) | `/api/pricing` returns `previewOnly: false`, `enrollment.enabled: true` for Starter, Professional and Team, and `available: false` for every listed add-on. `/api/health` returns `status: ok`. `/api/config` returns `signupOpen: true`. `/pricing` shows the canonical amounts. |

The honest one-line verdict:

> The free platform is live and sound. Paid enrollment is open, but no sale is proven end to end from this repository. Many provider features are built and gated off. Do not describe a provider feature as working until an authorized live test is recorded in section 19.

---

## 4. Technology stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | Next.js 15.5.28, App Router | Server components by default. Client components marked `"use client"`. |
| UI | React 19.1.1, TypeScript 5.9.3 | One design system in `src/app/design-system.css` and `src/components/ds.tsx`. |
| Runtime | Node.js 22.x (`engines`), Node 24 on Vercel | README allows 22 or 24. |
| Database | Neon Postgres via `pg` 8.23.1 | Core records (`profiles`, `account`, `session`, `user`, `bookings`, `contacts`, `event_types`, `availability`) are in `public`. Operational tables are in `private`. HQ tables are in `hq`. |
| Auth | Better Auth 1.7.13 | HttpOnly cookies, Postgres-backed rate limits, email verification when a sender is configured. |
| Payments | Stripe SDK 23.x | Subscriptions, Connect, marketplace, growth commerce. Separate webhook secrets per surface. |
| Email | Resend | Durable queue in `private.delivery_jobs`. |
| SMS | Telnyx (primary), Twilio (retained) | Durable outbox, consent records, signed callbacks. |
| AI | Anthropic SDK 1.3.0; Gemini/Groq over HTTP | Assistant uses Anthropic. HQ uses free providers only. |
| Video | Daily | Private rooms, 15-minute tokens, signed usage webhooks. |
| Files | Postgres `bytea`; optional Cloudflare R2 | Sharp re-encodes images to WebP. Scanner is mandatory for R2. |
| PDF | `pdf-lib`, `pdfjs-dist` | Signing, invoices, print files. |
| 3D | Three.js 0.180.0 | HQ virtual office only. Client-only. |
| Wallet | `passkit-generator` | Apple Wallet passes; Google Wallet via API. |
| QR | `qrcode` | Smart cards and identity. |
| Push | `web-push` | Platform alerts. |
| Tests | `node --test`, Playwright 1.64.1 | Unit, integration (real Postgres), browser suites. |

Do not add a dependency unless the project already has an equivalent need. Prefer platform APIs and existing libraries.

---

## 5. Run, build and verify

> **Branch rules.** `main` requires a pull request and the `verify` and `legacy-fixtures`
> checks from `.github/workflows/upgrade-validation.yml`. Admin bypass is off, so a direct
> push to `main` is refused (`GH006`). Push a branch, open a pull request, wait for both
> checks, then merge.

```bash
npm install
cp .env.example .env.local     # fill DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL, NEXT_PUBLIC_APP_URL
npm run dev                    # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Node test runner over `tests/*.test.mjs` (unit and source-contract tests) |
| `npm run build` | Builds the PDF worker, applies configured migrations, then `next build` |
| `npm run db:migrate` | Applies pending migrations from `postgres/migrations` |
| `npm run billing:verify-live-catalog` | Read-only comparison of the catalog with Stripe |
| `npm run marketing:seed` / `capture` / `compose` / `subset` | Marketing screenshot pipeline |

Integration and browser suites live beside unit tests but do not run in `npm test`:

- `*.integration.mjs` — need a disposable local Postgres. **Never run them against production.**
- `*.browser.mjs` — need Playwright and a running build.
- `tests/support/` — shared fixtures, including `grantFixturePlan()`.

`/api/health` reports application availability and configuration presence. It does not test database connectivity.

Production builds apply pending migrations when `DATABASE_URL` is set. Preview deployments skip account migrations while they share the production database.

---

## 6. Repository map

```
src/app/                  Routes: marketing, auth, booking, app, admin, hq, portal, help, marketplace
src/app/api/              HTTP handlers (186 route files)
src/components/           Client and shared UI (design system, consoles, shells)
src/lib/                  Server services, domain logic, provider adapters
src/lib/hq/               HQ registry, policy, runtime, tools, gateway, legal, reports
src/app/design-system.css Design tokens and ds components
src/app/theme.css         Brand colors (cobalt, midnight) and seasonal themes
postgres/migrations/      122 SQL files, applied in filename order
tests/                    132 test files (unit, integration, browser); 3 helpers in tests/support/
scripts/                  Migration runner, billing sync, marketing capture, PDF worker
docs/                     Feature and launch documents
internal/                 Internal audits and route inventories
native/capacitor/         Native shell notes
```

Important single-source files:

| Concern | File |
|---|---|
| Prices, limits, allowances, add-ons, Stripe product ids | `src/lib/pricing-catalog.mjs` |
| Feature-to-plan matrix and enforcement type | `src/lib/feature-matrix.mjs` |
| Customer navigation model | `src/lib/customer-nav.ts` |
| Remembered sidebar groups | `src/lib/nav-preferences.ts` |
| Admin sections and delegated permissions | `src/lib/admin-sections.ts` |
| Scheduling maths | `src/lib/scheduling.mjs` |
| Recurrence rules | `src/lib/recurrence.mjs` |
| Billing webhook contract | `src/lib/webhook-events.mjs` |
| Integration vault fields and encryption | `src/lib/platform-settings.ts` |
| Security headers and origin checks | `src/lib/server.ts`, `src/middleware.ts` |
| Design tokens | `src/app/design-system.css` |
| Design components | `src/components/ds.tsx` |

Read before changing an area:

| Area | Document |
|---|---|
| Pricing and billing | `docs/PRICING_AND_BILLING.md`, `docs/BILLING_LAUNCH_CHECKLIST.md` |
| Provider gates and operations | `docs/LAUNCH_OPERATIONS.md` |
| Digital identity | `docs/DIGITAL_IDENTITY.md`, `docs/SMART_CARDS.md`, `docs/NFC_STUDIO.md` |
| HQ | `docs/ZENVIO_HQ.md` |
| Marketplace and Gelato | `docs/MARKETPLACE_AUDIT.md`, `docs/GELATO_INTEGRATION.md` |
| Analytics | `docs/ANALYTICS_CENTER.md` |
| Admin IA | `docs/ADMIN_CONSOLE_IA.md` |
| Legal | `docs/legal/*` |
| Launch evidence | `docs/qa/FINAL_LAUNCH_AUDIT.md`, `ZENVIO_PRODUCTION_RELEASE_HANDOFF.md` |

---

## 7. Architecture and conventions

### 7.1 Request flow

```
Browser → Next.js route (server component or /api handler)
        → session check (Better Auth) and same-origin check for mutations
        → input validation (server-side, typed)
        → domain service in src/lib
        → Postgres transaction (owner-scoped SQL in schema private)
        → provider adapter (Resend, Stripe, Google, Telnyx, Daily, Gelato)
        → audit row in private.operation_log / operation-specific history
```

### 7.2 Rules the code follows

1. **One source of truth.** Prices, limits and feature gates live in `pricing-catalog.mjs` and `feature-matrix.mjs`. Navigation lives in `customer-nav.ts`. Do not create a second table.
2. **Server-first.** Authorization, validation and money maths run on the server. The browser can hide a control, but never enforces a rule.
3. **Tenant isolation.** Every query binds the session user id. Cross-tenant reads return 404 or a neutral refusal, never another account's data.
4. **Mutations are same-origin.** `sameOrigin` is checked before the handler does work.
5. **Transactions for money and capacity.** Booking, checkout, credit grants, refunds, stock reservation and signing use row locks and unique constraints.
6. **Idempotency.** Provider callbacks, credits, approvals and orders use stable idempotency keys.
7. **Fail closed.** Missing key, missing flag, missing consent or unknown provider state stops the action. It does not guess.
8. **No fabricated data.** Metrics, reviews, savings, availability and legal claims are real or absent. UI shows “Not mapped”, “Not connected” or “Not available yet”.
9. **Durable work.** Email, SMS, calendar sync and HQ execution go through queues drained by a scheduler. A request handler never pretends to finish background work.
10. **Secrets stay server-side.** Provider keys are read from the encrypted vault first, then the environment. They are never returned by an API or put in a client bundle.

### 7.3 Database conventions

- Schemas: `public` for the Better Auth tables and core records, `private` for operations, `hq` for the executive layer. Most tables enable row-level security and revoke access from `anon` and `authenticated`; owner-scoped functions are the way in.
- Migrations: `postgres/migrations/NNN_name.sql`, applied in filename order, checksummed.
- **Never edit an applied migration.** Add a new file. Forward fixes only.
- Some prefixes are duplicated (`034`, `037`, `095`, `096`, `110`, `111`). Files still apply in filename order. Do not renumber existing files.
- Additive changes are preferred: new table, new nullable column, new index, new constraint added `NOT VALID` then validated.
- The build applies migrations. An applied migration is not proof that data is correct.

### 7.4 Error and empty states

Every async surface has three states: loading (skeleton), empty (explanation plus one next action), error (message where the action ran, with retry). A 403 from a plan gate shows an upgrade prompt with a link to Plan & billing.

---

## 8. Data model

The database has 122 migration files and 277 tables: 10 in `public`, 234 in `private` and 33 in `hq`. Every table name is listed below. Columns are not.

### 8.1 Identity and accounts

| Table | Purpose |
|---|---|
| `public.profiles` | Business profile: slug, headline, bio, accent, contact, location, social links, industry, booking instructions. |
| `public.account` | Account record: identity, plan reference, deletion state. |
| `public.session` | Better Auth session storage. |
| `private.subscriptions` | Plan, seats, period, Stripe ids, status, catalog provenance. |
| `private.entitlement_overrides` | Expiring per-account exceptions. |
| `private.organizations`, `private.team_invites`, `private.team_role_permissions` | Team workspace, invitations and roles. |
| `private.operation_log` | Audited admin and sensitive actions. |

### 8.2 Scheduling

`public.event_types`, `public.availability`, `public.bookings`, `private.booking_activity`, `private.booking_sources`, `private.booking_page_views`, `private.booking_series`, `private.booking_slug_aliases`, `private.appointment_waitlists`, `private.waitlist_offers`, `private.waitlist_slot_events`, `private.class_sessions`, `private.class_registrations`, `private.calendar_feeds`, `private.google_calendar_connections`, `private.google_calendar_events`, `private.google_calendar_jobs`, `private.microsoft_calendar_connections`, `private.microsoft_calendar_events`, `private.microsoft_calendar_jobs`.

Attendance is a column (`attendance_status`) on `public.bookings`. The no-show policy is a column on `public.event_types`.

Key constraints:

- Exclusion constraint prevents overlapping confirmed bookings per host.
- Unique cancel token hash per booking.
- Waitlist offers use hashed single-use tokens with expiry.

### 8.3 Clients and communications

`public.contacts`, `private.client_activity`, `private.client_tasks`, `private.message_threads`, `private.thread_messages`, `private.thread_message_revisions`, `private.thread_reply_addresses`, `private.thread_user_state`, `private.message_attachments`, `private.message_templates`, `private.sms_outbox`, `private.contact_consents`, `private.delivery_jobs`, `private.support_tickets`, `private.support_messages`, `private.support_replies`, `private.support_kb_articles`, `private.portal_links`.

### 8.4 Documents and signing

`private.signing_documents`, `private.signing_templates`, `private.signing_activity`, `private.signature_envelopes`, `private.signature_recipients`, `private.signature_events`, `private.envelope_usage`, `private.envelope_usage_invoices`, `private.pdf_templates`, `private.pdf_template_versions`.

Rules:

- Signing link token is 256-bit, stored only as SHA-256.
- Unsigned links expire after 14 days.
- Signed content is immutable. `private.protect_completed_evidence` blocks changes to a completed envelope (migration 044).
- One atomic row lock prevents double signing.

### 8.5 Money

`private.subscription_prices`, `private.subscription_price_history`, `private.subscriptions`, `private.stripe_events`, `private.stripe_webhook_events`, `private.subscription_revenue_snapshots`, `private.financial_invoice_snapshots`, `private.financial_invoice_refund_events`, `private.billing_coupons`, `private.subscription_addon_orders`, `private.customer_balance_accounts`, `private.customer_balance_entries`, `private.growth_offers`, `private.growth_orders`, `private.growth_memberships`, `private.growth_gift_cards`, `private.growth_coupons`, `private.growth_settlements`, `private.payment_requests`, `private.appointment_payments`, `private.host_payment_accounts`.

Rules:

- Amounts are integer cents (USD). Never floats.
- Ledger rows are append-only. Reversals use a single-use reference.
- Refunds recover credits proportionally and can freeze an account in debt.

### 8.6 Identity, marketplace, analytics, legal, HQ

| Group | Tables |
|---|---|
| Identity | `private.smart_profiles`, `private.smart_cards`, `private.nfc_tags`, `private.nfc_operations`, `private.smart_profile_views`, `private.smart_profile_slug_redirects` |
| Marketplace | `private.marketplace_products`, `private.marketplace_suppliers`, `private.marketplace_orders`, `private.marketplace_order_items`, `private.marketplace_artwork`, `private.saved_designs`, `private.marketplace_refunds` |
| Analytics | `private.analytics_events`, `private.analytics_daily`, `private.tracked_links`, `private.tracked_link_clicks` |
| Legal | `private.legal_documents`, `private.legal_acceptances`, `private.privacy_requests`, `private.compliance_items`, `private.compliance_evidence` |
| HQ | `hq.departments`, `hq.agents`, `hq.objectives`, `hq.key_results`, `hq.projects`, `hq.tasks`, `hq.executions`, `hq.execution_steps`, `hq.approvals`, `hq.memory`, `hq.reports`, `hq.audit_logs`, `hq.provider_usage`, `hq.regulatory_sources`, `hq.compliance_items`, `hq.compliance_risks`, `hq.vendors`, `hq.decisions` |
| Files | `private.stored_files`, `private.intake_uploads`, `private.profile_images` |

### 8.7 Platform, access and operations

`public.user`, `public.verification`, `public.rateLimit`, `private.platform_roles`, `private.staff_members`, `private.owner_bootstrap`, `private.auth_attempts`, `private.platform_settings`, `private.integration_secrets`, `private.request_limits`, `private.admin_audit_log`, `private.platform_alerts`, `private.incidents`, `private.system_events`.

`private.early_access_signups` still exists, but the interest list is retired.

### 8.8 AI, automation, jobs and notifications

`private.ai_conversations`, `private.ai_messages`, `private.ai_actions`, `private.ai_usage`, `private.ai_user_limits`, `private.workflow_rules`, `private.workflow_runs`, `private.jobs`, `private.job_activity`, `private.job_runner_state`, `private.class_cleanup_jobs`, `private.notifications`, `private.notification_attempts`, `private.notification_preferences`, `private.push_subscriptions`.

### 8.9 Email, SMS and messaging

`private.email_outbox`, `private.email_suppressions`, `private.email_usage_events`, `private.inbound_email_receipts`, `private.sms_provider_connections`, `private.communication_templates`, `private.message_records`, `private.messaging_threads`, `private.thread_activity`.

### 8.10 Billing extras

`private.billing_addons`, `private.billing_addon_audit`, `private.billing_admin_operations`, `private.billing_catalog_versions`, `private.billing_change_dispatches`, `private.billing_coupon_audit`, `private.billing_sync_runs`, `private.financial_sync_runs`, `private.stripe_sandbox_events`, `private.stripe_sandbox_runs`, `private.subscription_credit_entries`, `private.subscription_usage_reservations`, `private.workspace_meter_overrides`, `private.envelope_overage_settings`, `private.appointment_payment_events`, `private.appointment_refunds`, `private.memberships`, `private.growth_provider_events`.

### 8.11 Provider economics

`private.provider_connection_health`, `private.provider_cost_budgets`, `private.provider_cost_manual_expenses`, `private.provider_cost_sync_state`, `private.provider_economic_events`, `private.provider_usage_reservations`, `private.provider_webhook_events`.

### 8.12 Growth, reviews, links and analytics

`private.reviews`, `private.review_requests`, `private.referral_codes`, `private.referral_redemptions`, `private.feedback`, `private.estimates`, `private.link_attribution`, `private.link_conversions`, `private.link_visitor_days`, `private.analytics_session_days`, `private.analytics_settings`, `private.analytics_visitor_days`.

### 8.13 Branding, design, files and addresses

`private.seasonal_branding`, `private.seasonal_branding_history`, `private.seasonal_theme_assets`, `private.seasonal_themes`, `private.brand_assets`, `private.design_proofs`, `private.profile_designs`, `private.profile_photos`, `private.accessibility_findings`, `private.addresses`, `private.smarty_api_errors`.

### 8.14 Support

`private.support_agents`, `private.support_attachments`, `private.support_business_hours`, `private.support_director_drafts`, `private.support_escalation_rules`, `private.support_kb_categories`, `private.support_kb_feedback`, `private.support_kb_media`, `private.support_kb_searches`, `private.support_kb_versions`, `private.support_kb_view_daily`, `private.support_mentions`, `private.support_notifications`, `private.support_sla_policies`, `private.support_team_members`, `private.support_teams`, `private.support_tech_escalations`, `private.support_templates`, `private.support_ticket_events`.

### 8.15 Video

`private.video_rooms`, `private.daily_room_usage`, `private.daily_participant_usage`, `private.daily_webhook_receipts`.

### 8.16 Suppliers

`private.supplier_activity`, `private.supplier_api_errors`, `private.supplier_contacts`, `private.supplier_integrations`, `private.supplier_order_events`, `private.supplier_orders`, `private.supplier_price_snapshots`, `private.supplier_products`, `private.supplier_shipments`, `private.supplier_submissions`, `private.supplier_sync_runs`, `private.supplier_variants`, `private.supplier_webhook_events`.

### 8.17 Marketplace extras

`private.marketplace_admin_alerts`, `private.marketplace_categories`, `private.marketplace_families`, `private.marketplace_order_activity`, `private.marketplace_order_emails`, `private.marketplace_pricing_rules`, `private.marketplace_webhook_events`.

### 8.18 Identity extras

`private.nfc_batches`, `private.nfc_batch_items`, `private.smart_card_activity`, `private.smart_profile_actions`, `private.smart_profile_attribution`, `private.smart_profile_leads`.

### 8.19 Calendar and team scheduling extras

`private.google_calendar_oauth`, `private.google_calendar_cleanup`, `private.microsoft_calendar_oauth`, `private.microsoft_calendar_subscriptions`, `private.team_event_types`, `private.team_event_staff`.

### 8.20 HQ extras

`hq.settings`, `hq.provider_models`, `hq.activity`, `hq.messages`, `hq.documents`, `hq.legal_documents`, `hq.legal_document_revisions`, `hq.campaigns`, `hq.prospects`, `hq.privacy_requests`, `hq.regulatory_checks`, `hq.regulatory_updates`, `hq.request_limits`, `hq.task_dependencies`, `hq.accessibility_reviews`.

---

## 9. Authentication, roles and access

### 9.1 Roles

| Role | Scope | How it is granted |
|---|---|---|
| Guest | Public pages, booking, signing, portal, review, shop | Link or token only |
| Staff | Own workspace, assigned records | Team invitation |
| Administrator | Workspace settings and team management | Owner promotes |
| Owner | Full workspace, billing, deletion | Account creator |
| Zenvio staff | Delegated admin sections only | A `staff` row in `private.platform_roles` with `staffPermissions` from `admin-sections.ts` |
| Master admin | Everything, including `/hq` | A `master_admin` row in `private.platform_roles`, read by `public.current_platform_role()` on every request. `/api/owner/setup` creates the first row from `MASTER_ADMIN_EMAIL` |

### 9.2 Rules

- `/hq` and `/api/hq` re-check master admin on every request. A hidden button is never the control.
- Team management is never delegable in the Zenvio admin console. Inside a customer workspace, the `administrator` role includes the members permission by default.
- Signed-in members of a Free plan can use the workspace. Paid surfaces return 403 with an upgrade message.
- Guest links are scoped to one host and one record, rate-limited per IP, `no-referrer`, and revocable.
- Password reset and email verification fail closed (503) when no mail sender is configured.
- Isolated test fixtures require `ZENVIO_ISOLATED_FIXTURES=true` **and** loopback `DATABASE_URL` plus loopback `BETTER_AUTH_URL` or `NEXT_PUBLIC_APP_URL`. A production hostname rejects the mode.

---

## 10. Feature catalog

Each row names the status, the surface, and the gate or gap. This is the section to update when behaviour changes.

### 10.1 Scheduling and booking

| Feature | Status | Surface | Notes / gate |
|---|---|---|---|
| Public host page | Verified (earlier revision) | `/book/[host]` | Headline, business name, bio, accent color, active types. |
| Booking flow | Verified (isolated + production earlier) | `/book/[host]/[event]` | Two steps, time zone, notes, phone, company, purpose. |
| Availability engine | Verified (automated) | `src/lib/scheduling.mjs`, `src/lib/availability-rules.mjs` | Starts every 5, 10, 15, 20, 30 or 60 minutes; notice 0–10,080 minutes; window 1–365 days; up to 100 date exceptions; DST-safe. Defaults: 15 / 120 / 90. |
| Double-booking guard | Verified (automated) | Postgres exclusion constraint | Two concurrent POSTs return `[201, 409]`. |
| Cancellation | Verified | `/cancel`, `/api/cancel` | Private token; existing bookings stay valid after type deletion. |
| Reschedule | Implemented | `/reschedule`, `/api/reschedule` | Host and guest paths; rechecks conflicts. |
| Recurring bookings | Implemented, unverified live | `/api/bookings/recurring` | 2–5 free instances, atomic, DST rules, duplicate guard. |
| Classes / group sessions | Implemented, unverified live | `/classes/[id]`, `/api/classes` | Transactional capacity, credit admission, cancellation recovery. |
| Waitlists and cancellation offers | Implemented, unverified live | `/api/bookings/waitlists`, `/waitlist-offer` | An offer expires 30 minutes after it is sent or 2 hours before the start, whichever is first. Not exclusive holds. `WAITLIST_OFFERS_ENABLED`. |
| Attendance / no-show records | Implemented | `/api/bookings/attendance` | Ended owned appointments only. No automatic fee. |
| Team booking | Verified (automated) | `/team/[organization]/[event]` | Round robin assignment: the next staff member in turn, with `last_assigned_at` written in the same transaction. |
| Multi-location / travel buffers | Not started | — | No schema or rule. |
| Paid recurring appointments | Not started | — | Booking checkout is separate. |
| Widgets / mini-sites | Partial | `public/widget.js` | Floating booking button only. |

### 10.2 Calendars

| Feature | Status | Notes |
|---|---|---|
| Private ICS subscription feed | Implemented | `/api/calendars/feed`; titles, times, locations only. Secret URL. |
| Google Calendar OAuth | Implemented, unverified live | Up to 5 accounts per host, PKCE, encrypted tokens, busy-time checks. |
| Google booking export | Implemented, unverified live | Durable queue, stable event ids, leases, daily retry. |
| Microsoft Graph OAuth | Partial | Auth and conflict checks exist. External editing incomplete. |
| External event metadata edit | Implemented, gated | Title and location only, `If-Match` required. |
| Two-way sync of external edits | Not started | Google edits do not change Zenvio bookings. |

### 10.3 Clients and CRM

| Feature | Status | Notes |
|---|---|---|
| Contacts from bookings | Verified | Company fills an empty matching contact company. |
| Search, pagination, CSV export | Verified | `/api/clients`, server-paginated. |
| Client portal | Implemented | `/portal/[token]`, 30 days, revocable, hashed token. |
| Notes and history | Verified | Owner-scoped. |
| Import / merge / dedupe | Not started | — |
| Full contact editing | Partial | Limited fields. |

### 10.4 Communications

| Feature | Status | Notes |
|---|---|---|
| Transactional email queue | Implemented, delivery unverified | Resend; 5 attempts, 5-minute backoff; drained by scheduler and app activity. |
| Booking confirmation / cancellation email | Implemented | Queued in the booking transaction. |
| Unified inbox | Implemented | `/app/inbox`; email, SMS, internal notes, templates, attachments, assignment. |
| Inbound email replies | Implemented, gated | Verified domain, signed webhook, DMARC/SPF/DKIM, exact participant match. |
| SMS (Telnyx) | Implemented, blocked | Carrier registration, consent, spend caps; `TELNYX_MESSAGING_ENABLED`. |
| Automated SMS reminders | Implemented, off | `SMS_APPOINTMENT_REMINDERS_ENABLED`, explicit appointment consent. |
| Customer support chat | Implemented | `/app/support`; topics, ratings, reopen, SSE updates. |
| Help Center 2.0 | Implemented | `/help`; searchable articles, categories, ticketing, request form. |
| Website visitor chat | Implemented | No account; HttpOnly token, rate limits, honeypot. CAPTCHA only when both Turnstile keys are configured. |
| Employee support inbox | Implemented | `/admin/support-ops`; assignment, priority, SLA, saved replies. |
| Push to a closed browser or phone | Not started | Web push exists for platform alerts only. |

### 10.5 Documents and signing

| Feature | Status | Notes |
|---|---|---|
| Text agreements up to 9,000 characters | Verified | Templates optional. |
| Single recipient, typed name, consent | Verified | Receipt hash binds document, recipient, name, time, consent. |
| Sequential routing | Implemented, unverified live | Every recipient exactly once. |
| Drawn signature (PNG) | Implemented, unverified live | Bounded, re-encoded, hashed into evidence. |
| Signed PDF archive | Implemented | Stored once, hashed, integrity-checked. |
| Bulk envelope upload / multiple signers per envelope | Partial | Sequential recipients exist; PDF upload is absent. |
| Email invitations and reminders | Implemented, delivery unverified | Uses the shared delivery queue. |
| Independent identity verification | Not started | Interface exists; no provider. Self-attestation only. |
| Monthly allowances and overages | Implemented | Pooled per plan; owner-approved extras at $1 with a cap. |

### 10.6 Money

| Feature | Status | Notes |
|---|---|---|
| Plan catalog and checkout | Verified in code; enrollment open in production | See section 13. |
| Upgrade, downgrade, proration quote | Verified (automated) | Signed short-lived quote token. |
| Cancel and resume | Verified (automated) | Audited reason. |
| Stripe billing portal and invoices | Verified (automated) | Ownership checked. |
| Billing webhook | Implemented | 16-event contract, signature check, replay path. |
| Appointment payments (Connect) | Implemented, unverified live | `APPOINTMENT_PAYMENTS_ENABLED`. |
| Packages, memberships, gift cards, coupons | Implemented, unverified live | Separate growth webhook and flags. |
| Credit ledger, refund recovery | Verified (automated) | Idempotent, single-use reversals. |
| Marketplace checkout | Implemented, gated | Stripe Tax and shipping operations must be configured. |
| Revenue Center (ads/affiliates) | Not started | No schema, code or migration. Do not “activate” it. |

### 10.7 Growth, identity and marketplace

| Feature | Status | Notes |
|---|---|---|
| Booking source attribution | Verified | Recorded after a successful reservation. |
| Tracked links and Analytics Center | Implemented | `/admin/analytics`; ten views; daily rollups; CSV export. |
| Review requests and public reviews | Implemented | Professional gate; `/review` with fragment token. |
| Referrals | Partial | `/app/referrals` surface; rewards incomplete. |
| Campaigns | Implemented | Reporting and attribution; sending is not a separate paid gate yet. |
| Guest marketing emails | Implemented | Professional allowance. |
| Digital identity | Implemented | `/p/[slug]` canonical, `/c/[token]` physical card redirect. |
| NFC Studio | Implemented, device acceptance open | Write/read tags, `/c/{token}?src=nfc`. |
| Marketplace catalog | Implemented | Internal products, variants, suppliers, stock, orders. |
| Gelato integration | Implemented, awaiting activation | Catalog sync, quotes, order submission, tracking, emails. |
| Printful | Partial | Read-only catalog adapter. No ordering. |
| Brand Studio | Implemented | Uploads, text, fonts, colors, placement, print PDFs. |
| Native Capacitor shell | Partial | `native/capacitor`; no store release recorded. |

### 10.8 AI

| Feature | Status | Notes |
|---|---|---|
| Zenvio Assistant | Implemented, unverified live | Anthropic; Professional plan; 10 read tools, 6 approval-gated actions. |
| Approval gate | Verified (automated) | Preview stored, re-authorized, single run, 30-minute expiry. |
| Prompt injection defence | Verified (automated) | Customer text wrapped and stripped of nested markers. |
| Metering and limits | Verified (automated) | Daily requests, monthly tokens, per-account overrides. |
| HQ directors | Implemented, unverified live | Exactly five, fixed by schema. |
| HQ durable execution | Implemented, unverified live | Leases, retries, pause, emergency stop. |
| HQ free AI gateway | Verified (guards) | Spend ceiling $0; Gemini/Groq only; no paid fallback. Groq default is `openai/gpt-oss-120b`. |
| HQ provider models | Implemented | Admins add, activate and test models per provider (migration 117). One test button per model. |
| HQ legal monitor | Implemented, unverified live | Nine sources, hash change detection, human review. |
| Embedded video (Daily) | Implemented, gated | No embedded player; join URL only. |
| Video usage ingestion | Implemented, gated | `DAILY_WEBHOOK_HMAC`; estimates, not invoices. |

### 10.9 Administration, legal and platform

| Feature | Status | Notes |
|---|---|---|
| Master admin console | Verified (earlier revision) | Accounts, sessions, audit, providers, entitlements. |
| Delegated staff permissions | Implemented | Per-section grants; team management excluded. |
| Integration vault | Verified | AES-256-GCM; key rotation invalidates stored values. |
| Activation checklist | Implemented | 12 items; Unknown never counts as pass. |
| Plan changes and overrides | Verified (automated) | Audited; expiring overrides. |
| User session revocation | Implemented | Master admin action. |
| Account export and deletion | Verified | Deletion blocked by named retention conditions. |
| Analytics Center | Implemented | Partial instrumentation; no scheduled retention purge. |
| Legal pages and consent | Implemented | `/legal`, terms, privacy, cookies, SMS terms, DPA, subprocessors. |
| Privacy request intake | Implemented | Master admin queue. |
| Accessibility statement | Implemented | WCAG 2.2 AA target; no certification claimed. |
| Seasonal branding | Implemented | `/admin/branding/seasonal`; themes, icons, share card. |
| Error monitoring | Not started | No Sentry/OTel. |
| Backup and restore drill | Not started | No recorded evidence. |

---

## 11. Route map

129 page routes, counted from `page.tsx` files. Grouped by audience. Redirect-only routes are listed in section 11.5.

### 11.1 Public

```
/                     /features              /about                /pricing
/help                 /help/search           /help/[category]      /help/[category]/[slug]
/help/request         /contact               /demo                 /support
/legal                /terms                 /privacy              /cookies
/sms-terms            /dpa                   /subprocessors        /privacy-choices
/privacy-request      /accessibility         /review               /sign
/reset-password       /sign-in               /sign-up              /maintenance
/book/[host]          /book/[host]/[event]   /team/[organization]/[event]
/p/[slug]             /c/inactive            /cancel                /reschedule
/waitlist-offer       /class-cancel          /classes/[id]          /shop/[host]
/gift-card            /purchase/complete     /marketplace           /marketplace/orders
/marketplace/p/[id]   /marketplace/studio/[id]   /marketplace/order   /request/[host]
/portal/[token]       /sign/envelope         /team/accept
```

### 11.2 Customer workspace (`/app`)

```
/app                  /app/calendar          /app/clients          /app/inbox
/app/documents        /app/automation        /app/billing          /app/payments
/app/team             /app/templates         /app/connections      /app/notifications
/app/business-profile /app/feedback          /app/assistant        /app/support
/app/marketing        /app/growth            /app/growth/overview  /app/referrals
/app/jobs             /app/identity          /app/identity/analytics
/app/identity/cards   /app/identity/contacts /app/identity/design
/app/identity/qr       /app/smart-cards
/app/smart-cards/nfc-studio
```

### 11.3 Admin (`/admin`, master admin or delegated staff)

```
/admin                /admin/analytics       /admin/assistant      /admin/billing
/admin/branding/seasonal                     /admin/compliance
/admin/email-preview   /admin/entitlements   /admin/feedback
/admin/financial-intelligence                /admin/launch
/admin/marketplace-tools                     /admin/nfc            /admin/operations
/admin/preview        /admin/privacy         /admin/setup          /admin/smarty
/admin/suppliers      /admin/support         /admin/support-ops    /admin/support-ops/popout
/admin/team
```

### 11.4 HQ (`/hq`, master admin only)

```
/hq                   /hq/approvals          /hq/audit             /hq/briefing
/hq/communications    /hq/decisions          /hq/departments       /hq/departments/[slug]
/hq/finance           /hq/health             /hq/knowledge         /hq/legal
/hq/objectives        /hq/office             /hq/performance       /hq/permissions
/hq/product           /hq/projects           /hq/providers         /hq/risks
/hq/sales             /hq/settings           /hq/support           /hq/tasks
```

### 11.5 Redirect-only routes

These routes send the visitor elsewhere. They are not standalone pages.

| Route | File | Purpose |
|---|---|---|
| `/c/[token]` | `route.ts` | Stable physical-card redirect to the live digital profile. |
| `/l/[slug]` | `route.ts` | Tracked marketing link redirect with recorded click. |
| `/early-access` | `page.tsx` | Retired interest list. Permanent redirect to `/sign-up`. |
| `/admin/economics` | `page.tsx` | Redirect to `/admin/financial-intelligence?tab=provider-costs`. |
| `/app/identity/nfc` | `page.tsx` | Redirect to `/app/smart-cards/nfc-studio`. |

---

## 12. API surface

186 route files under `src/app/api`. Grouped:

| Group | Selected routes |
|---|---|
| Auth | `/api/auth`, `/api/auth/[...all]`, `/api/config`, `/api/account` |
| Booking | `/api/book`, `/api/bookings`, `/api/bookings/recurring`, `/api/bookings/waitlists`, `/api/bookings/attendance`, `/api/cancel`, `/api/reschedule`, `/api/classes`, `/api/team-book` |
| Workspace | `/api/workspace`, `/api/clients`, `/api/profile`, `/api/profile/details`, `/api/profile/images`, `/api/usage`, `/api/lifecycle` |
| Calendars | `/api/calendars`, `/api/calendars/feed`, `/api/calendars/google`, `/api/calendars/google/callback`, `/api/calendars/google/retry`, `/api/calendars/microsoft`, `/api/calendar` |
| Documents | `/api/documents`, `/api/envelopes`, `/api/envelope-sign`, `/api/envelope-overages`, `/api/sign`, `/api/pdf-templates` |
| Billing | `/api/billing`, `/api/billing/webhook`, `/api/pricing`, `/api/subscription-enroll`, `/api/appointment-payments`, `/api/growth/*` |
| Messaging | `/api/inbox`, `/api/messages`, `/api/messaging/consents`, `/api/messaging/resend`, `/api/messaging/telnyx`, `/api/messaging/twilio` |
| Support | `/api/support`, `/api/support/visitor`, `/api/help/feedback`, `/api/help/requests`, `/api/feedback` |
| AI | `/api/assistant`, `/api/assistant/chat`, `/api/assistant/actions`, `/api/hq` |
| Identity | `/api/nfc/tags`, `/api/nfc/batches`, `/api/nfc/operations`, `/api/smart-profiles`, `/api/profile-design`, `/api/profile/photo` |
| Marketplace | `/api/marketplace`, `/api/marketplace/orders`, `/api/marketplace/artwork`, `/api/marketplace/image`, `/api/marketplace/webhook` |
| Admin | `/api/admin`, `/api/admin/*` (52 route files in total), `/api/admin/launch/*` |
| Jobs | `/api/jobs` (`?hq=1` drains HQ), `/api/cron/*` |
| Files | `/api/files`, `/api/uploads`, `/api/intake`, `/api/portal/[token]`, `/api/portal/links` |
| Analytics | `/api/analytics/*` (`/l/[slug]` is a redirect route outside `/api`) |
| Video | `/api/video/*` |
| Branding | `/api/branding/*` |
| Reviews | `/api/reviews/*` |
| Address | `/api/address/*` |
| Marketing | `/api/marketing/*` |
| Other | `/api/health`, `/api/version`, `/api/owner/setup`, `/api/workflows`, `/api/work-orders`, `/api/service-requests`, `/api/teams`, `/api/subscription-preview`, `/api/classes/enroll`, `/api/bookings/edit`, `/api/bookings/waitlists/offer` |

Handler conventions:

- Signed-in read routes check the session. Public reads (`/api/health`, `/api/config`) do not. Mutations add `sameOrigin`, except the guest handlers `/api/help/requests` and `/api/support/visitor`, which use a rate limit and a honeypot.
- Master admin routes add `adminSession` plus the permission for that section.
- Guest token routes rate-limit per IP and check token scope.
- Money and capacity mutations open a transaction and lock rows.
- Every handler returns typed JSON errors with a user-safe message. Provider internals never leak.

---

## 13. Pricing, plans and entitlements

Definition: `src/lib/pricing-catalog.mjs`, catalog id `2026-11-v4`.

### 13.1 Plans

| Plan | Id | Monthly | Annual (once) | Seats |
|---|---|---:|---:|---:|
| Free | `free` | $0 | $0 | 1 |
| Starter | `starter` | $9.99 | $95.88 | 1 |
| Professional | `professional` | $19.99 | $191.88 | 1 |
| Team | `business` | $34.99 | $335.88 | 3 included |
| Enterprise | `enterprise` | Custom | Custom | Custom |
| Extra Team seat | `business_extra` | $5.00 | $48.00 | 1 |

`business` is the stored id for Team because historic rows use it. Retired ids (`individual`, `pro`, `team`, `teams`, `solo`) resolve through `PLAN_ALIASES` and keep access.

### 13.2 Capacities (concurrent)

| Plan | Types | Calendars | Envelopes | Workflows | Contacts |
|---|---:|---:|---:|---:|---:|
| Free | 2 | 1 | 0 | 0 | 100 |
| Starter | 100,000 | 5 | 5 | 3 | 1,000 |
| Professional | 100,000 | 5 | 20 | 25 | 10,000 |
| Team | 100,000 | 5 | 50 | 100 | 30,000 |
| Enterprise | 100,000 | 10 | 100,000 | 100,000 | unlimited |

### 13.3 Monthly allowances

| Plan | Emails | Marketing | Automation | AI credits | Video min | Storage |
|---|---:|---:|---:|---:|---:|---:|
| Free | 100 | 0 | 0 | 0 | 0 | 100 MB |
| Starter | 500 | 250 | 100 | 25 | 60 | 1 GB |
| Professional | 2,000 | 2,000 | 1,000 | 200 | 240 | 5 GB |
| Team | 5,000 | 5,000 | 3,000 | 500 | 600 | 15 GB |
| Enterprise | custom | custom | custom | custom | custom | custom |

Free also includes 30 appointments, 2 service types and 1 booking page. Annual billing is charged once, but allowances are still granted each month. Extra seats add members, never allowances.

Other catalog allowances, Free / Starter / Professional / Team: e-sign envelopes 0 / 5 / 20 / 50; API calls 0 / 0 / 5,000 / 20,000; booking pages 1 / 3 / unlimited / unlimited. Enterprise is negotiated for each item.

### 13.4 Feature gates

`src/lib/feature-matrix.mjs` is the authority. Enforcement types: `capacity`, `allowance`, `plan`.

| Feature | Minimum plan | Enforcement |
|---|---|---|
| Bookings, calendars, contacts, email, storage | Free | capacity / allowance |
| E-sign documents | Starter | allowance |
| Automations | Starter | capacity |
| Built-in video | Starter | allowance |
| Text-message reminders | Starter | allowance |
| AI Assistant | Professional | plan |
| Verified reviews | Professional | plan |
| Advanced client portal | Professional | plan |
| Growth tools and balances | Professional | plan |
| Campaign reporting and attribution | Professional | plan |
| Advanced identity and booking analytics | Professional | plan |
| Team workspace and roles | Team | plan |

Advertised but not separately enforced (listed in `PENDING_PLAN_GATES`): marketplace studio and authenticated API access. Do not claim these are gated.

### 13.5 Enrollment gates

Checkout opens only when **all** hold:

1. Stripe key exists and matches the deployment environment.
2. Webhook signing secret exists.
3. All sellable items are mapped monthly and annual in `private.subscription_prices`.
4. `BILLING_VALIDATED=true`.
5. The launch checkout switch is on.
6. Stripe sandbox acceptance is recorded.
7. Billing lifecycle acceptance is recorded (each record within 30 days).
8. The billing settings row has the persisted enrollment switch on.
9. The Stripe webhook endpoint exists, is enabled and covers all 16 required events (`webhookCoverageProblem` in `src/lib/billing-readiness.ts`).

Add-ons add a further gate: `ADDON_BILLING_VALIDATED=true`.

### 13.6 Add-ons (all currently unavailable)

AI credits (100 for $2.99, 500 for $9.99), 10 e-sign envelopes ($9.99), 1 envelope ($1), 1,000 video minutes ($9.99), 10 GB storage ($2.99/month), extra Team member ($5/month).

The catalog also defines SMS Starter (300 segments, $14.99/month) and extra SMS segments ($0.03). The live `/api/pricing` response and `/pricing` page do not list them, because SMS is not offered while carrier registration is blocked.

Do not advertise an add-on as purchasable while `available` is false.

---

## 14. Environment variables and integration vault

### 14.1 Required for a real deployment

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection (pooled). |
| `DATABASE_URL_UNPOOLED` | Direct (unpooled) connection, read by the billing catalog script. Migrations use `DATABASE_URL`. |
| `BETTER_AUTH_SECRET` | Session signing. |
| `BETTER_AUTH_URL` | Auth base URL. |
| `NEXT_PUBLIC_APP_URL` | Absolute links in email and redirects. |
| `MASTER_ADMIN_EMAIL` | The one master admin identity. |
| `MASTER_ADMIN_SETUP_TOKEN` | One-time owner setup. |
| `INTEGRATION_ENCRYPTION_KEY` | Stable AES-256-GCM key for the vault. Losing it makes stored secrets unreadable. |

### 14.2 Optional provider variables

Email: `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `AUTH_EMAIL_FROM`, `BOOKING_EMAIL_FROM`, `RESEND_INBOUND_DOMAIN`, `RESEND_INBOUND_DOMAIN_VERIFIED`.
Stripe: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_SANDBOX_SECRET_KEY`, `STRIPE_SANDBOX_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`, `STRIPE_MARKETPLACE_WEBHOOK_SECRET`, `STRIPE_GROWTH_WEBHOOK_SECRET`.
Google: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
Microsoft: `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`.
SMS: `TELNYX_API_KEY`, `TELNYX_PUBLIC_KEY`, `TWILIO_*`.
Video: `DAILY_API_KEY`, `DAILY_WEBHOOK_HMAC`, `DAILY_PARTICIPANT_MINUTE_MICROS`, `DAILY_WORKSPACE_CAP_MICROS`, `DAILY_MONTHLY_CAP_MICROS`.
AI: `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `CLOUDFLARE_AI_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `HQ_QUOTA_COOLDOWN_SECONDS`, `HQ_SKIP_MODEL_DISCOVERY`.
Suppliers: `GELATO_API_KEY`, `PRINTFUL_API_KEY`, `PRINTFUL_CATALOG_ENABLED`.
Files: `R2_*`, `R2_PRIVATE_BUCKET_VERIFIED`, `UPLOAD_SCANNER_URL`, `UPLOAD_SCANNER_KEY`.
Addresses: `SMARTY_AUTH_ID`, `SMARTY_AUTH_TOKEN`, `SMARTY_EMBEDDED_KEY`, `SMARTY_ALLOW_LIVE`.
Scheduling: `CRON_SECRET`, `JOB_SCHEDULER_PROVIDER`, `JOB_SCHEDULER_CONFIGURED`.
Bot protection: `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`.
Push: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
Money tuning: `BILLING_PAST_DUE_GRACE_DAYS`, `CONNECT_FEE_BPS`.
Wallet: `SMART_CARDS_APPLE_WALLET_ENABLED`, `SMART_CARDS_GOOGLE_WALLET_ENABLED`.
Platform: `VERCEL_ENV`, `VERCEL_GIT_COMMIT_SHA`, `VERCEL_DEPLOYMENT_ID`, `NEXT_BUILD_ID`.

### 14.3 Vault

`src/lib/platform-settings.ts` holds the field list. Values are encrypted with AES-256-GCM and written to `private.integration_secrets` with an audit row. The API never returns a value, only whether it is set. Vault values take precedence over environment variables. Database and auth secrets are deliberately excluded from the editable vault.

---

## 15. Feature flags and activation gates

| Flag | Default | Source | Controls |
|---|---|---|---|
| `BILLING_CHECKOUT_ENABLED` | `false` | Environment | Holds paid actions in `/api/billing` and reports in billing readiness. Subscription checkout also needs the `launch_controls.checkoutEnabled` setting. |
| `BILLING_VALIDATED` | `false` | Environment | Stripe test-mode acceptance for the catalog. |
| `ADDON_BILLING_VALIDATED` | `false` | Environment | Add-on purchase and fulfillment. |
| `APPOINTMENT_PAYMENTS_ENABLED` | off | Environment | Connect deposits and final payments. |
| `GROWTH_CHECKOUT_ENABLED` | off | Environment | Packages, memberships, gift cards. |
| `GROWTH_RELEASE_VALIDATED` | off | Environment | Growth commerce release. |
| `GROWTH_LIVE_ENABLED` | off | Environment | Growth commerce with live keys. |
| `TWILIO_MESSAGING_ENABLED` | `false` | Environment | Legacy Twilio SMS. |
| `TELNYX_MESSAGING_ENABLED` | off | Environment | Telnyx SMS dispatch. |
| `SMS_APPOINTMENT_REMINDERS_ENABLED` | off | Environment | Automatic SMS reminders. |
| `WAITLIST_OFFERS_ENABLED` | off | Environment | Durable waitlist offer delivery. |
| `DAILY_VIDEO_ENABLED` | off | Environment | Video rooms. |
| `R2_STORAGE_ENABLED` | off | Environment | R2 private storage. |
| `RESEND_INBOUND_ENABLED` | off | Environment | Inbound email replies. |
| `ZENVIO_ISOLATED_FIXTURES` | off | Environment | Test-only signup fixtures; loopback guard. |
| `R2_PRIVATE_BUCKET_VERIFIED` | off | Environment | Proves the private R2 bucket was checked. `R2_STORAGE_ENABLED` alone is not enough. |
| `RESEND_INBOUND_DOMAIN_VERIFIED` | off | Environment | Proves the inbound email domain was checked. |
| `PRINTFUL_CATALOG_ENABLED` | off | Environment | Printful read-only catalog. |
| `SMARTY_ALLOW_LIVE` | off | Environment | Live US address validation. |
| `SMART_CARDS_APPLE_WALLET_ENABLED` | off | Environment | Apple Wallet passes. |
| `SMART_CARDS_GOOGLE_WALLET_ENABLED` | off | Environment | Google Wallet passes. |
| `JOB_SCHEDULER_CONFIGURED` | off | Environment | Records that a scheduler drains jobs. |
| `HQ_SKIP_MODEL_DISCOVERY` | off | Environment | Skips provider model discovery when it is `1`. |
| `GOOGLE_EXTERNAL_EDITING_ENABLED` + `GOOGLE_EXTERNAL_EDITING_VALIDATED` | off | Environment | Google Calendar external edits. Both must be `true`. |
| `MICROSOFT_EXTERNAL_EDITING_ENABLED` + `MICROSOFT_EXTERNAL_EDITING_VALIDATED` | off | Environment | Microsoft Calendar external edits. Both must be `true`. |

Every flag in this table is read from `process.env` by name. A change needs a new deployment.

`HQ_PAID_AI_ENABLED` is not a switch. If it exists with any value, the HQ gateway refuses to call any AI provider.

Tuning variables, not gates: `HQ_QUOTA_COOLDOWN_SECONDS` (900), `BILLING_PAST_DUE_GRACE_DAYS` (7, clamp 1–90), `CONNECT_FEE_BPS` (0), `DAILY_PARTICIPANT_MINUTE_MICROS`, `DAILY_WORKSPACE_CAP_MICROS`, `DAILY_MONTHLY_CAP_MICROS` (all 0).

These admin-editable switches live in `private.platform_settings`. They change without a deployment:

| Settings key | Fields | Controls |
|---|---|---|
| `billing` | `enrollmentEnabled` | Paid enrollment. It also needs `BILLING_VALIDATED=true`. |
| `launch_controls` | `signupEnabled`, `waitlistEnabled`, `invitationOnly`, `checkoutEnabled`, `maintenance`, `bannerEnabled`, `banner`, `launchDate`, `features.smartCards`, `features.growth`, `features.assistant` | Signup, waitlist page, maintenance mode, launch banner, subscription checkout (`checkoutEnabled`), module visibility. |
| `integration_features` | `sms`, `microsoft_calendar`, `supplier_sync`, `ai_actions` | Platform suspend switches. Each one is off until an admin turns it on. |
| `marketplace` | `visible`, `checkoutEnabled` | Public marketplace visibility and marketplace checkout. |
| `ai_assistant` | `enabled`, `dailyRequests` (60), `monthlyTokens` (3,000,000) | Assistant switch and limits. |
| `nfc_studio` | `enabled` (on by default) | NFC Studio. |
| `web_push_vapid` | `publicKey`, `privateKeySealed`, `subject` | Web push keys. |
| `platform_social_links` | list, maximum 8 | Social links in the public footer. |

Environment-scoped keys in the same table: `smarty:<environment>`, `launch_ai:<environment>`, `provider_budget:<environment>:<provider>`.

A settings switch never replaces a provider key or a validation flag. A flag being present is not acceptance evidence. Each gate names the test that must be recorded before it opens.

---

## 16. Design system and UX rules

### 16.1 Tokens

- Type: 12, 13, 14, 16, 20, 26 px. Page title 26/650. Panel title 16/650. Body 14. Meta 12–13.
- Spacing on a 4 px grid. Panel padding 20 (16 on phones). Grid gap 12–16.
- Radius: 8 control, 12 card, 14 panel, 999 pill.
- Elevation: two levels only.
- Content width: 1280 px.
- Brand colors: cobalt (primary) and midnight. Defined in `theme.css`. Never redefine them.
- Status color is never the only signal. Every badge has text.

### 16.2 Components

`PageHeader`, `Kpi`, `Panel`, `Badge`, `Notice`, `SearchField`, `Segmented`, `Pagination`, `BarChart`, `Distribution`, `Timeline`, `EmptyState`, `Skeleton`, `.ds-drawer`, `.ds-btn`, `.ds-field`, `.ds-dl`, `Field`, `CurrencyField`, `FormActions`, `MeterBar`.

Rules:

1. One primary action per view. Destructive actions sit in a detail view and need confirmation.
2. Show real data or say it is not there.
3. Separate current records from retired ones.
4. Every async surface has loading, empty and error states.
5. Focus is always visible. Interactive rows work with Enter and Space.
6. No horizontal page scroll at 390 px. Tables scroll inside their wrapper.
7. New screens wrap in `.ds-root` to opt out of legacy element styles.

### 16.3 Mobile and accessibility

- Fixed surfaces sit above the bottom navigation. Their offsets are literal CSS values; `--shell-bottom-nav` is the only shell nav variable.
- Inputs render at 16 px minimum to stop iOS Safari zoom.
- Safe-area insets are respected in the installed PWA.
- Target WCAG 2.2 AA. No automated engine or screen-reader run is recorded; do not claim conformance.
- Reduced motion is respected for skeletons and animation.

---

## 17. Testing and evidence

### 17.1 What exists

| Layer | Where | Runs in `npm test` |
|---|---|---|
| Unit and source contracts | `tests/*.test.mjs` | Yes |
| Integration (real Postgres) | `tests/*.integration.mjs` | No |
| Browser (Playwright) | `tests/*.browser.mjs` | No |
| Fixtures and helpers | `tests/support/*` | n/a |
| Accessibility scan data | `docs/qa/accessibility-scan.json` | n/a |

The unit suite is large: 107 `*.test.mjs` files. Use the count printed by your own run; do not copy an old number.

### 17.2 What a check must prove

- `npm run typecheck` — types compile.
- `npm test` — unit and source contracts pass.
- `npm run build` — production build succeeds and routes compile.
- Integration suite on disposable Postgres — database behaviour.
- Browser suite — layout and interaction at named widths.
- Live check — provider acceptance with an authorized account.

Report the smallest evidence that covers the change, with the exit status. A build does not prove auth, delivery, migration state or provider behaviour.

### 17.3 Fixtures

`tests/support/fixtures.mjs` → `grantFixturePlan()` writes a real active subscription row, so usage meters stay enforced. Isolated signup needs `ZENVIO_ISOLATED_FIXTURES=true` with loopback URLs. Never point integration tests at production.

---

## 18. Known gaps and open work

Ordered by risk. These are the items a new model should not assume are done.

### 18.1 Launch and money

1. No completed paid sale is recorded. Run the eight-step production smoke test in `ZENVIO_PAID_PLATFORM_ACTIVATION_REPORT.md`.
2. Add-ons stay unavailable until `ADDON_BILLING_VALIDATED` and acceptance.
3. Sandbox and lifecycle acceptance exist only as production operation-log rows. No committed artifact.
4. A verified Resend sender is unconfirmed. Public signup is the first test after any sender change.
5. Production migration state was not inspected directly.

### 18.2 Reliability

6. No application error monitoring or alerting.
7. No backup/PITR restore drill.
8. No uptime, Neon or deployment monitor. `/hq/health` shows application state; `/api/admin/alerts` shows platform alerts.
9. Analytics needs wider server instrumentation and a scheduled retention purge. Product and communications views can read zero.

### 18.3 Legal and compliance

10. Legal pages need a stated legal entity, address, governing law, EU/UK representative and counsel review.
11. Unsubscribe exists for marketing mail; a one-click standard decision is still open.
12. Consent choice is recorded best-effort after account creation.
13. HQ legal records are a starting register, not legal advice. Nothing is certified.

### 18.4 Product scope

14. Multi-location, travel buffers and service areas.
15. Exclusive waitlist holds, paid recurring appointments, automatic no-show fees.
16. Two-way external calendar editing. Microsoft parity with Google.
17. Contact import, merge and full editing.
18. Public developer API and API credentials.
19. Widgets/mini-sites beyond the floating button.
20. Supplier automation: ordering, returns, refunds, verified margins.
21. Loyalty rewards, referrals, journeys and conversion automation.
22. Revenue Center: not implemented. Do not present it as a switch.
23. Independent identity verification for signing.
24. Native store release and device acceptance for NFC.
25. Signed-in wide-viewport visual acceptance for customer and admin layouts.

---

## 19. Change log

Newest first. Add one row per merged change that alters behaviour, routes, schema, flags or prices. Put evidence in the last column and keep it literal.

| Date | Area | Change | Evidence | Status |
|---|---|---|---|---|
| 2026-12-12 | Document | Full audit against `ad9d442`: every table, route, flag, allowance and command re-checked; all 277 tables named | Scripts over `postgres/migrations`, `src/app`, `src/lib` | Verified (static) |
| 2026-12-12 | Tests | Disposable integration fixtures so pull requests can pass | PR #116, author report | Implemented |
| 2026-12-12 | HQ | Admin-managed provider models (migration 117); on-demand director reply (migration 118) | Build, mocked provider tests | Implemented, unverified live |
| 2026-12-12 | Navigation | Collapsible sidebar groups; choice kept in a cookie (`src/lib/nav-preferences.ts`) | Build, source | Implemented |
| 2026-12-12 | Marketing | Public landing page rebuilt; early access retired, `/early-access` redirects to `/sign-up`; waitlist backend and `/admin/early-access` removed | Source, tests | Implemented |
| 2026-12-11 | Marketing | Repeatable screenshot system; compressed copies stored in the repo | Build, scripts | Implemented |
| 2026-12-10 | Marketing | Screenshot pipeline and capture scripts | Build | Implemented |
| 2026-12-06 | Analytics | Fixed Analytics Center crash on render | Build, browser | Fixed |
| 2026-12-06 | Branding | Seasonal theme drives PWA cache, tab icon and share card; versioned metadata URLs | Build, tests | Implemented |
| 2026-12-06 | Platform | Shared section navigation, brand colors and business phone single home (migration 116) | Build, tests | Implemented |
| 2026-12-06 | Help | Help Center 2.0: search, categories, tickets, knowledge admin, support analytics (migrations 112–113) | Build; DB flows not run | Implemented, DB unverified |
| 2026-12-06 | Mobile | Mobile UX fixes: chat header, fixed surfaces, iOS Safari zoom, responsive audit | Build, measured layout | Implemented |
| 2026-12-06 | Accessibility | Mobile accessibility pass; WCAG 2.2 AA target; no engine run | Source + DOM measurement | Partial |
| 2026-12-06 | Legal | Legal hub and seven public policy routes live; consent and privacy intake (migration 109) | Production HTTP 200 | Verified (routes) |
| 2026-12-06 | Billing | Paid enrollment opened in production; add-ons remain unavailable | `/api/pricing` in production | Verified (open state) |
| 2026-12-01 | Billing | Customer billing recovery, activation checklist, feature-matrix enforcement, isolated fixtures | Build, automated | Implemented |
| 2026-11-30 | Auth | Email verification hardening; signup fails closed without a sender | Build, tests | Implemented |
| 2026-11-25 | Navigation | One customer nav model; new `/features` and `/about`; settings consolidated | 643 tests, typecheck, build | Verified (build) |
| 2026-11-24 | Pricing | Single catalog `2026-11-v4`; legacy modules and gates removed | Production pages, API | Verified |
| 2026-11-21 | Identity | Digital Identity as the single identity layer; `/p/{slug}` and `/c/{token}` (migrations 104–105) | Build, tests | Implemented |
| 2026-11-05 | Platform | Credit pack history, checkout diagnostics, provider anomaly indicators | CI | Implemented |

Historic detail and older windows are in `ROADMAP.md`, `docs/qa/ZENVIO_2_0_FULL_QA_AUDIT.md` and `ZENVIO_FINAL_LAUNCH_QA_REPORT.md`.

---

## 20. Working protocol for AI models

This section is the back-and-forth contract. Follow it exactly so work can pass between models without loss.

### 20.1 Task packet

Every request should state these six fields. If a field is missing, ask once, then choose a reasonable default and say so.

```
GOAL:        one sentence, outcome not method
SCOPE:       files or areas that may change
NON-GOALS:   what must not change
ACCEPTANCE:  the exact check that proves it
EVIDENCE:    where the result must be recorded
DEADLINE:    optional
```

### 20.2 Work loop

1. **Orient.** Read this file, the area document, and the files you will touch. Do not guess content.
2. **Plan.** One sentence: what changes and which check proves it.
3. **Change.** Edit existing files first. Add a migration for schema. Do not refactor unrelated code.
4. **Check.** Run the smallest check that covers the change. Keep the exit status.
5. **Report.** Changed, checked, failed, not checked. No verdict without evidence.
6. **Handoff.** Update the change log row and any status row this change affects.

### 20.3 Definition of done

- The exact requirement is met: paths, names, formats, copy.
- Typecheck passes.
- The covering test passes, or the reason it cannot run is stated.
- No secret, key or personal data is in the diff.
- Schema changes are a new additive migration.
- Prices and limits come from the catalog, not a literal in a component.
- This document is updated if behaviour, flags, routes or status changed.
- The final message says what was checked and what was not.

### 20.4 Handoff note template

```
FROM:        model name and date
TO:          next model
COMMIT:      short SHA (or "uncommitted workspace")
DONE:        bullet list of changes with file paths
CHECKED:     command → exit status → result
NOT CHECKED: what remains, and why
BLOCKERS:    key, account, approval or decision needed
NEXT:        the smallest next action
RISK:        what could break because of this change
```

### 20.5 Rules that prevent regressions

1. One source of truth. Never add a second price, limit, nav or flag table.
2. Never edit an applied migration. Add the next number. Duplicate prefixes exist; do not renumber.
3. Never run integration or browser suites against production.
4. Never claim a provider works because the code compiles.
5. Never mark a checklist item Unknown as pass.
6. Never remove a retention blocker to make deletion easier.
7. Never weaken an assertion to make a check green.
8. Do not enable a paid feature flag. Enabling is an owner action with acceptance evidence.
9. Do not change legal copy without counsel review.
10. Keep customer-facing copy honest. If a feature is unavailable, say so in the UI.

### 20.6 Decision log

Append decisions here so the next model does not reopen them.

| Date | Decision | Reason | Owner |
|---|---|---|---|
| 2026-11-24 | One pricing catalog; no versioned pricing surfaces | Prices had drifted across pages | Owner |
| 2026-11-24 | Free plan keeps access; paid surfaces gate with upgrade prompts | Avoid trapping existing users | Owner |
| 2026-12-06 | Paid enrollment open; add-ons closed | Separate acceptance for add-ons | Owner |
| 2026-12-06 | HQ uses free AI only, spend ceiling $0 | Cost control | Owner |
| 2026-12-12 | `PLATFORM.md` is the master handoff document | One entry point for AI work | Platform |

### 20.7 Starter message to a new model

Paste this with the file when you open a new session:

```
Read PLATFORM.md completely. Treat its status words as literal.
You are working on Zenvio at the commit shown in the file.

GOAL: <one outcome>
SCOPE: <files or areas you may change>
NON-GOALS: <what must not change>
ACCEPTANCE: <the exact command or live check that proves it>

First reply with: your plan in one sentence, the files you will read,
and any blocker you cannot solve. Then do the work.
End with the handoff note from section 20.4.
Do not change a status to Verified without evidence.
```

### 20.8 Open questions for the owner

These need a human decision, not a code guess.

1. Legal entity, address, governing law, EU/UK representative.
2. Final decision on one-click unsubscribe and link measurement before consent.
3. Whether to adopt a paid error-monitoring service.
4. Backup and restore plan and drill date.
5. Which supplier gets the first live fulfillment acceptance.
6. Whether to build a public developer API.

---

## 21. Glossary

| Term | Meaning |
|---|---|
| **Booking** | A confirmed appointment between a host and a guest. |
| **Event type** | A bookable service with duration, location, color and buffer. |
| **Envelope** | One e-sign package sent to one or more recipients. |
| **Entitlement** | The resolved right to use a feature, from plan, team, override or grant. |
| **Allowance** | A monthly consumable (emails, credits, minutes, storage). |
| **Capacity** | A concurrent ceiling (types, calendars, contacts, workflows). |
| **Gate** | A server check that blocks an action until conditions hold. |
| **Vault** | Encrypted store for provider credentials. |
| **HQ** | Private executive layer with five AI directors at `/hq`. |
| **Master admin** | The single verified owner identity with full access. |
| **Guest token** | A random private link token for a booking, portal, signing or review. |
| **Durable queue** | Work stored in Postgres and drained by a scheduler with retries. |
| **Isolated fixtures** | Test-only mode that allows signup without a mail provider on loopback. |
| **PMF** | Product-market fit; not tracked in code. |
| **MRR / ARR** | Monthly / annual recurring revenue, from reconciled Stripe snapshots only. |

---

*End of document. Update the version, date and change log when you change behaviour. Keep the status words literal: a build is not a live test.*
