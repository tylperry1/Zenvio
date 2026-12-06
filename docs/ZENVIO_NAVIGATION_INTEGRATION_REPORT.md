# Zenvio navigation integration report

**Date:** December 6, 2026
**Scope:** how the five new capabilities were placed in the existing navigation without creating a second architecture.

## 1. Original hierarchy (before this expansion)

The Master Admin sidebar was reorganised earlier in Zenvio 2.0 into grouped areas, with one entry per destination:

| Group | Entries |
| --- | --- |
| Overview | Command Center |
| Customers | Accounts & workspaces, Users & activity, Privacy requests, Early access, Team & access |
| Analytics | Analytics Center (added with the first Analytics build) |
| Revenue | Billing & catalog, Financial Intelligence, Subscriptions, Plans & entitlements |
| Commerce | Marketplace, Suppliers & fulfillment, Personalization, NFC Studio |
| Support | Support desk, Suggestions |
| Platform | Connections, Address & location, Email templates, Launch & flags, AI assistant, System health, Activity & audit |

Group order, permission model (`accounts`, `integrations`, `health`, `assistant`, `audit`, or master-only `team`), icons, notes and the search index all come from `src/lib/admin-console-nav.ts`. Deep links resolve through `resolveAdminNavId`.

The customer workspace keeps its own navigation (`src/app/app/layout.tsx`, identity navigation, settings surfaces). Nothing in this project adds a customer-facing top-level item.

## 2. Updated hierarchy

| Group | Change |
| --- | --- |
| Overview | none |
| Customers | none (Privacy requests stays here, as its queue is about people) |
| Analytics | **unchanged entry** — all ten analytics views live inside it |
| Revenue | none |
| Commerce | none |
| Support | none |
| Platform | **+ Compliance** (`/admin/compliance`), **+ Seasonal branding** (`/admin/branding/seasonal`) |

Final counts: 7 groups, 26 entries (was 24). No entry was renamed, moved or re-scoped, and no existing permission changed.

## 3. Placement of each capability

| Capability | Where it lives | Why |
| --- | --- | --- |
| Analytics Center (10 views) | Existing Analytics entry, `?tab=` views | One destination, bookmarkable views, one data system |
| Website / acquisition / funnels / product / customer / revenue / live / health | Inside Analytics Center | They share the same range picker, report layer and tables |
| Link Analytics | Analytics Center, `?tab=links` | Same link records as the admin API; avoids a second analytics destination |
| Link creation | Analytics Center → Links (master admin) | There is no existing marketing/campaign management surface to extend; inventing one would have created a second system |
| Compliance Center (12 views) | Platform → Compliance | Governance area already holds Launch & flags, audit and system health |
| Legal documents | Compliance → Legal documents, rendered from the same canonical modules as `/terms` etc. | One source, no duplicate copies |
| Privacy & consent | Compliance → Privacy, Consent, Data requests | Same tables as `/privacy-request` and `admin_acceptances` |
| Accessibility | Compliance → Accessibility | Findings are compliance evidence |
| Seasonal branding | Platform → Seasonal branding | Platform-wide PWA icon, owner-only — **documented deviation** from "Settings → Branding": the customer-facing Design & Branding area (`/app/identity/design`) edits a business's own card design, so putting a platform-wide icon setting there would let customers change every user's app icon |

## 4. What deliberately did not happen

- No new sidebar group for "Analytics 2.0", "Links", "Legal" or "Branding".
- No per-report entries (ten analytics pages, twelve compliance pages) — they are tabs inside two destinations.
- No duplicate link system: `/l/{slug}` redirect, QR endpoint and both entry points read `private.tracked_links`.
- No rename of `Analytics Center`, `System health` or `Activity & audit`.
- No customer-workspace navigation changes; `/accessibility`, `/cookies`, `/legal` and `/privacy-choices` are public pages linked from the footer, not app menu items.

## 5. Verification

- `tests/admin-console-nav.test.mjs` — group order is exactly `Overview, Customers, Analytics, Revenue, Commerce, Support, Platform`; every destination appears once; active-item resolution works.
- `tests/compliance.test.mjs` and `tests/seasonal-branding.test.mjs` — the new destinations and their guards.
- `resolveAdminNavId` maps `/admin/compliance*` → `compliance` and `/admin/branding/*` → `seasonal-branding`, so the sidebar highlights correctly on nested routes.
- Mobile: the sidebar is the same component at every breakpoint, so the two new entries inherit the existing collapse/search behaviour. This was not visually checked on a phone (no authenticated session in this workspace).
