# Zenvio Help Center 2.0 — QA and Delivery Report

Date: 2026-12-06
Scope: upgrade of the existing Zenvio Help Center into a searchable knowledge base with real support ticketing, internal knowledge administration, Operations Director triage, contextual help and analytics.
Status: implementation complete, repository checks green. Database-backed flows were reviewed and type-checked but **not executed against PostgreSQL** in this environment (see Limitations).

---

## 1. Audit of the previous Help Center

Before changing anything I read the shipped surfaces and their schema:

| Area | What existed | Verdict |
| --- | --- | --- |
| `/help` | A single server page with 7 hard-coded articles, a `?q=` substring filter, and a live pricing sentence assembled from the billing catalog | Content and interaction were too thin for a support platform; search only matched literal substrings across two fields |
| `/support` | Public visitor chat (token cookie, captcha, rate limits, noindex) | Kept as-is; now linked from the Help Center |
| `/app/support` | Signed-in ticket list and conversation, attachments, ratings | Kept; extended with Help Center entry points and ticket numbers |
| `/admin/support-ops` | Ticket queue, SLA, escalation, merge, analytics, minimal KB list | Kept; the KB list became a full editorial workspace plus two new tabs |
| `/admin/support` | Classic inbox | Kept unchanged |
| Schema | `private.support_tickets/messages/attachments/agents/replies/notifications/events`, `support_teams`, `support_sla_policies`, `support_kb_categories/articles/versions`, `support_templates`, `support_mentions` | Reused. No parallel ticketing or KB tables were created |
| Auth | `adminSession(permission)`, `agentCapabilities`, `requireCap`, `canAccess`, `session()` | Reused everywhere; no new auth mechanism |
| AI | `src/lib/launch/ai-provider.ts` + `provider-policy.ts` with explicit approval flags, private-data approval, spend caps and per-round reservation | Reused for the Operations Director only; no new provider or key handling |
| Ops roles | No "Operations Director" or "Technology Director" module existed | Added as an internal agent surface, not a customer persona |

Content was written against routes, components and migrations that exist in this repository (bookings, availability, booking links, Smart Cards, clients, notifications, documents, billing, teams, integrations, privacy, troubleshooting). No feature, price, policy or screenshot was invented.

---

## 2. Delivered surfaces

### Customer Help Center

- `/help` — hero search, welcome copy, twelve category cards with distinct icons, popular articles, recently updated, three-step Getting Started, product announcements, FAQs with accessible disclosure, live "Plans at a glance" read from the canonical pricing surface, and a contact band.
- `/help/search?q=` — server-rendered results with highlighted terms, category/updated metadata, fuzzy-match notice, documented empty state, suggested articles, contact CTA and popular terms. Result pages are `noindex, follow` so they do not compete with articles in search engines.
- `/help/[category]` — category intro, scoped search, guides, FAQs, announcements and cross-links to other categories.
- `/help/[category]/[slug]` — lead description, category/updated/read-time meta, responsive table of contents (rail on desktop, disclosure on mobile), safe Markdown body, feedback, related articles, copy-link, canonical redirect, JSON-LD `TechArticle`.
- `/help/request` — support request form for signed-in customers: subject, topic, priority, description, optional screenshot, page context, success state with the ticket number and a link into the conversation. Signed-out visitors get a clear sign-in path plus the anonymous chat.

Knowledge content ships with **12 categories, 58 published items** (48 guides, 7 FAQs, 3 announcements), seeded by migration.

### Search

`src/lib/help/search.mjs` is a pure, unit-tested engine:

- indexes titles, descriptions, keywords, category names and body text (Markdown stripped);
- ranks title > keywords > category > description > body, with phrase bonuses;
- expands curated synonyms (`cancel` ↔ `reschedule`, `refund` ↔ `invoice/charge`, `card` ↔ `smart card/NFC/QR`, …);
- tolerates typos by bounded Levenshtein distance (1 edit from 5 letters, 2 from 9), deterministically resolved;
- requires most query words to contribute so a single common term does not flood results;
- returns plain-text excerpts and highlight segments (no HTML);
- has an explicit empty state and empty-query behaviour.

The public API (`/api/help/search`) only reads published, customer-audience articles, is rate limited per IP, records searches for analytics after the response, and serves the bundled catalog if the database is unavailable or unseeded. **AI-assisted public search was deliberately not enabled**: the deterministic engine meets the requirement and keeps search useful when no AI provider is approved. The conditional "if AI search is implemented" clause is therefore satisfied by not implementing it for customers.

### Support requests

Request creation reuses the existing ticket system (`support_tickets`, `support_messages`, `support_ticket_events`, SLA policies, staff alerts, web push):

- account-bound: identity comes from the session, never the form;
- subject 5–150 chars, description 10–4000, validated topic, priority limited to low/normal/high (urgent is staff-assessed), source `help_center`, page recorded;
- row-locked open-ticket limit of 10 and five requests per hour per account;
- unique human ticket numbers `ZV-100001+` via a sequence, unique index and format check; shown at creation and in both customer and staff conversation headers;
- optional screenshot uses the existing attachment endpoint (JPEG/PNG/WebP, re-encoded, ≤2 MB, 10-file/20 MB per-ticket quota).

Statuses remain New / Open / In Progress / Waiting on Customer / Waiting for Internal / Escalated / Resolved / Closed. Customers can view their own tickets and reply; internal notes are excluded at the SQL level for every customer query, and a customer can only resolve or reopen their own conversation.

### Operations Director

`src/lib/support-director.ts` (new) provides:

- **Insights** from recorded data only: 7/30-day volume, backlog, unassigned, escalated, awaiting first reply, average resolution/first response (null when no sample), category distribution and week-over-week trend, recurring-problem clusters (token similarity over recent subjects), likely duplicate pairs among open tickets (Jaccard ≥ 0.7, max 200 scanned), documentation coverage per ticket category vs published articles, top and no-result searches, stale articles, and recommendations each tied to a number.
- **Per-ticket triage**: suggested published articles, suggested Help Center category derived from the matched articles, and a workspace view (ticket, drafts, suggestions).
- **Drafting** for human review only. If the approved AI provider is ready, it calls `providerRound` with a strict system prompt that permits only supplied published KB content and forbids invented features, policies, prices, steps and timelines; spend is metered with the existing `reserveUsage`/`settleUsage`/`uncertainUsage` path. Otherwise a deterministic draft is composed from 1–2 matched articles plus a request for the missing detail. Drafts persist with `ai` and `sources` and status `draft`.
- **Review**: approve marks a draft approved and audited; it is still never sent. There is no delivery path in the module (no `queueDelivery`, no message insert, no customer email).
- **Technology escalation**: a ticket can be escalated to the Technology Director with a factual summary; it opens `support_tech_escalations` (one open per ticket), flips the ticket to escalated, records a ticket event, alerts support/integration staff and writes the audit log.

The Support Operations Center gained an **Operations Director** tab and per-ticket "Ops Director" action. Capability gates: `inbox` to read, `reply` to draft/approve, `escalate` to hand off.

### Knowledge administration

`src/lib/support-kb-admin.ts` + `/api/admin/support-ops/kb` + `HelpKbAdmin` cover:

- create/edit with title, description, Markdown body, category, keywords, audience, kind (article/FAQ/announcement), status (draft/in review/published/archived), featured, sort order, video URL, review due date;
- publish/unpublish, archive/restore, feature (max 6), reorder (articles and categories);
- revision history written on every save and a restore that creates a **new draft** rather than rewriting history;
- preview before publication using the same safe renderer customers see;
- image upload stored in Zenvio (`support_kb_media`) and served from `/api/help/media/[id]`, only while the id appears in a published customer article; re-encoded JPEG, 2 MB cap, immutable cache, `nosniff`;
- categories with name, description, icon (validated against real icon names), order and audience;
- feedback review, review scheduling, outdated-document reporting;
- capability gate `kb_manage`, same-origin on writes, row locks, transactional multi-row work and `help_kb_*` audit entries.

The published flag is derived from `status` by a database trigger, so visibility cannot diverge from the workflow.

### Analytics

All from recorded activity:

- article views (daily per article and source; bots excluded);
- search volume, top terms and no-result searches;
- most viewed and least helpful articles (helpful vs unhelpful count and rate);
- published/draft/in-review counts, outdated documentation;
- ticket volume, categories, reopened, escalated, SLA compliance only when targets and timestamps exist, CSAT only with ratings, resolution and first-response averages with null when there is no sample.

Surfaced in the KB **Insights** tab and the existing Support Operations Analytics tab.

### Contextual help and SEO

- `<HelpLink>` added to availability booking rules, booking design, Smart Cards, Plan & billing and Your data.
- `/help`, categories and articles added to the sitemap (71 Help Center URLs) with `lastModified`.
- `/support` added to `robots.txt` disallow and to the `X-Robots-Tag: noindex` header rule alongside `/app`, `/admin`, `/api` and the other private areas. Customer ticket pages stay noindex; public help pages are indexable with canonicals, Open Graph/Twitter metadata and JSON-LD.

---

## 3. Data model (migration `112_help_center.sql`)

Additive only. No table, column or constraint was dropped; existing rows are preserved.

- `support_kb_categories`: `description`, `icon`, `updated_at`.
- `support_kb_articles`: `description`, `keywords`, `status`, `featured`, `kind`, `sort_order`, `video_url`, `review_due_at`, `helpful_count`, `unhelpful_count`; trigger derives `published`/`published_at` from `status`; public listing and full-text indexes.
- New: `support_kb_view_daily`, `support_kb_feedback`, `support_kb_searches`, `support_kb_media`, `support_director_drafts`, `support_tech_escalations`.
- Tickets: `ticket_number` (sequence + unique + format check) and `source`.
- Seed content inserted with `ON CONFLICT DO NOTHING`, so re-running or deploying after admins edit articles never overwrites their work.
- Every new table is RLS-enabled and revoked from `public, anon, authenticated`; the ticket-number sequence is revoked too.

`postgres/migrations/112_help_center.sql` was generated in two parts: hand-written DDL plus deterministic seed SQL from `scripts/help-content-sql.mjs` (re-run it to regenerate the seed section if `src/lib/help/content.mjs` changes before the migration is first applied).

---

## 4. Acceptance test matrix

Legend: **Automated** = covered by `tests/help-center.test.mjs` and the repository suite; **HTTP** = exercised against a running production build; **Not run** = requires PostgreSQL/auth/AI that this environment does not have.

| # | Test | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Public Help Center access | Pass (HTTP) | `/help` returns 200 and renders hero, search, categories, FAQs, pricing block |
| 2 | Article navigation | Pass (HTTP + automated) | Article 200, canonical redirect, TOC, related, feedback, breadcrumb asserted |
| 3 | Article search | Pass (HTTP + automated) | `/api/help/search?q=refund` returns ranked results; 20 unit tests cover ranking, synonyms, typos |
| 4 | Search with no results | Pass (automated) | Empty result set and empty-state copy asserted; API returns 0 results |
| 5 | Category browsing | Pass (HTTP + automated) | `/help/[category]` renders lists, FAQs, cross-links, `notFound` for unknown |
| 6 | Article feedback | Implemented, not exercised | Endpoint gates (same-origin, rate limit, published only, voter hash) asserted; POST needs a database |
| 7 | Support request creation | Implemented, not exercised | Session-bound creation, limits, ticket number, SLA, alerts, attachment path asserted; needs DB |
| 8 | Customer ticket access | Preserved, not exercised | Owner predicate `user_id=$` asserted; `/app/support` gated by `requirePageSession` |
| 9 | Ticket responses | Preserved | Existing composer/inbox untouched apart from ticket-number display |
| 10 | Internal notes privacy | Pass (automated) | Customer queries add `AND NOT internal`; attachments and previews filtered |
| 11 | Administrative article editing | Implemented, not exercised | Capability gate, validation, versioning, audit asserted; needs DB |
| 12 | Publishing workflow | Implemented | statuses + trigger + publish/unpublish + preview + revisions asserted |
| 13 | Operations Director integration | Implemented, not exercised | Insights/draft/review/escalate API and "draft only" guarantee asserted; AI path needs an approved provider |
| 14 | Technology escalation | Implemented | One open escalation per ticket, event, staff alert, audit asserted |
| 15 | Mobile responsiveness | Pass (browser at 390 px) | Article leads with its title, one TOC disclosure, no horizontal overflow, stacked search and forms; desktop duplicate TOC removed |
| 16 | Accessibility | Partial (manual keyboard check, no axe) | Skip link verified with Tab/Enter, 2 px focus ring visible on header links and search, combobox roles and live regions asserted; automated axe audit still pending |
| 17 | Search-engine indexing | Pass (HTTP + automated) | robots.txt, 71 help URLs in sitemap, `X-Robots-Tag` on `/support`, noindex on app/admin/api |
| 18 | Authorization and isolation | Static assertions pass, not exercised | `adminSession`, `requireCap`, same-origin writes, owner predicates, capability list, profile-derived identity |

Repository checks actually run:

- `npx tsc --noEmit` → exit 0.
- `npm test` → **804 tests, 804 pass, 0 fail** on the final tree after merging the upstream `main` work (includes the new 20-test Help Center suite and the pre-existing pricing, navigation, support, compliance and branding contracts).
- `npm run build` → exit 0 (Next.js 15.5.28 production build).
- `npx next start` on port 3001 → `/help`, `/help/search?q=refund`, `/help/[category]/[slug]`, `/help/request`, `/support` all 200; `/api/help/search` returns expected JSON; `/robots.txt`, `/sitemap.xml`, `/support` headers verified.

---

## 5. Limitations and what was not verified

1. **No PostgreSQL in this sandbox.** Migration 112 was reviewed and type-checked but not applied; ticket creation, feedback, analytics recording, KB CRUD and Director queries were not executed. `npm run db:migrate` on a staging database is the first deployment step.
2. **No authenticated session was exercised.** Admin gates, customer isolation, internal-note filtering and the ticket conversation were verified in code (predicates and capability checks), not by two-account testing.
3. **No AI provider is configured.** The Director's AI path metering and prompt were reviewed; the deterministic fallback is the verified path. AI drafting needs the existing Launch → AI configuration (enabled, model probed, private data approved, spend caps set).
4. **Visual review covered light mode only.** Home, search, empty search, category, article and the request page were reviewed at 1440 px and 390 px in a real browser and the layout problems found were fixed (§9). Dark mode, tablet widths, 200% zoom and reduced-motion rendering were not reviewed.
5. **No screenshots were added.** Article bodies support images and admins can upload them, but inventing product screenshots would misrepresent the product. See the capture checklist.
6. **No performance claims.** No load or Lighthouse measurement was run.
7. **Public AI search is intentionally absent** (see §2 Search). Only the internal Director uses the approved provider.

---

## 6. Screenshot capture checklist (required before announcing)

Capture from a configured staging account, at 1440 px and 390 px, light and dark, with real (non-customer) data:

1. Help home — hero, search with open suggestions, category grid.
2. Search results with highlighted terms; and the no-results state with contact CTA.
3. Category page (Billing & Subscriptions).
4. A long article — table of contents rail, callout, table, feedback card, related articles.
5. Article feedback after a vote (thank-you state).
6. Support request form — empty, validation error, and success with ticket number.
7. `/app/support` — list with ticket numbers and the Help Center links.
8. Support Operations → Operations Director — insights, selected ticket, draft preview labelled "Draft — not sent", Technology escalation.
9. Support Operations → Knowledge base — article list, editor with preview open, revision history, Insights tab.
10. Contextual help link on Availability (Booking rules), Booking design, Smart Cards, Plan & billing, Your data.
11. Mobile home and mobile article at 390 px.
12. Keyboard focus ring on search and feedback controls.

Add the final images to the relevant articles with descriptive alt text; never label a mock or fabricated image as product UI.

---

## 7. Deployment and activation

1. Apply migrations: `npm run db:migrate` (adds schema and seeds the 58 published items; safe to re-run, never overwrites edits).
2. Build and deploy as usual: `npm run build` then the existing release process.
3. Confirm `/help` renders from the database (not the bundled fallback) and `/sitemap.xml` lists the help URLs.
4. Operations Director AI (optional): keep the existing AI provider approvals unchanged; the Director uses them as-is. Without approval it drafts deterministically.
5. Verify support request creation end-to-end with a test account, then reply from the inbox and confirm the customer sees the ticket number and the reply.
6. Schedule review dates for seeded articles (KB editor → Review due) so outdated documentation appears in Insights.

Rollback: revert the application commit. Migration 112 is additive; leaving it in place is harmless to the previous code. Do not delete `support_kb_media` or feedback tables to "roll back" — they contain customer activity and article media.

---

## 8. Follow-ups worth scheduling

- Automated two-account authorization and internal-note tests once a database fixture exists in CI.
- Axe/Playwright accessibility pass and a visual regression baseline for `/help`.
- Image alt-text prompt in the KB editor (currently derived from the filename).
- Consider an "attach KB article to reply" shortcut in the classic inbox.
- Revisit AI-assisted customer search only after the Director's AI path is approved and evaluated, with the same published-content-only constraint.

---

## 9. Browser QA pass (2026-12-06)

Reviewed against a running build at 1440×900 and 390×844 in light mode: Help home, search results, zero-result search, category, long article, and the signed-out support request page.

Fixed as a result:

- The typeahead popup opened on load from the prefilled query and covered the search results and the empty state. It now stays closed until the reader types; suggestions still open while typing, with `aria-expanded` updated.
- The article rendered two tables of contents on desktop (rail plus mobile disclosure). The disclosure is now mobile-only, and the rail is desktop-only.
- On mobile the article sidebar rendered above the title. The rail is hidden below 980 px and the article leads, with the TOC disclosure inside it.
- A category header said "7 articles" while listing five guides. It now reads "5 guides · 2 answers" (plus updates where relevant).
- Added a skip link to every Help Center page with a focusable main target. Verified: first Tab reveals it at the top-left, Enter moves focus to the main region.
- Focus rings verified as a visible 2 px brand outline on header links and the search field; no horizontal overflow at 390 px.
- Removed the "See all articles" link that ran a keyword search for "zenvio" instead of listing articles.

Still unverified visually: dark mode, tablet widths (701–979 px), 200% zoom, reduced-motion rendering, and an automated axe pass (Chromium system libraries were unavailable in the audit sandbox).

## 10. Corrections from the fresh-eyes review

The review reproduced the schema in an in-memory PostgreSQL and found real defects, now fixed:

- **Migration could not apply.** Seed timestamps were text inserted into `timestamptz`. The generator and migration now cast `::timestamptz`; a test guards it.
- **Seed featured 14 articles while the admin cap is 6**, so editing any seeded featured article returned 409. The seed now features exactly 6, matching `MAX_FEATURED`; the content test asserts the cap.
- **Sitemap was built from bundled seed content**, so admin-published articles never appeared and unpublished ones stayed indexed. It now reads `helpCatalog` with hourly revalidation, and the build crash on full ISO timestamps is fixed.
- **Typeahead polluted search analytics** with prefixes like `ref`, `refu`. Suggestion requests send `suggest=1` and are not recorded; submitted result pages still are.
- **Catalog fell back to seed whenever zero articles were published**, hiding an intentionally empty Help Center. It now falls back only when the table has never been seeded.
- **A fabricated article documented a CSV import that does not exist.** It is replaced by "Export your clients" (`/help/contacts-crm/export-contacts`) describing the real Client Center export, with a note that importing is not available yet.
- "Approve for sending" became "Approve draft", and the confirmation now says nothing is sent from that screen.
- Closing the suggestion popup now clears `aria-activedescendant`.

Known gaps left as follow-ups (not fixed in this pass):

- The legacy `kb-save` action in `src/lib/support-ops.ts` is still reachable and bypasses the new status trigger, validation and audit.
- `support_tech_escalations` is written but has no Technology Director read/acknowledge surface yet.
- "Least helpful articles" labels a window but orders on lifetime counters.
- The catalog rebuilds its token index on every request; acceptable at 58 articles, needs caching or a DB FTS prefilter at scale.
- Backend behavior is still protected mostly by source assertions; there is no database integration test.

## 11. Required before shipping (database-backed)

1. Apply `066 → 112` on staging PostgreSQL and confirm the seed inserts 12 categories, 58 articles (58 published, 58 versions, 6 featured). Re-run the migration to prove it is idempotent.
2. Create a request from a signed-in account: `ZV-` number, `source='help_center'`, SLA deadlines, staff alert, attachment quota, and a retry that does not duplicate.
3. Two-account isolation: B cannot list, open or reply to A's ticket; internal notes never appear in customer list, thread or attachment responses; signed-out POST is 401; foreign Origin is 403.
4. KB: create, preview, publish, unpublish, archive, restore a revision; edit a seeded featured article (cap no longer blocks it); reorder articles that share `sort_order`; upload an image and confirm it 404s once no published article references it.
5. Trigger and audit: `published` follows `status` on insert/update; every admin action writes `help_kb_*` to `private.operation_log`; the legacy `kb-save` path is removed or redirected.
6. Feedback and analytics: one visitor/day flips without double counting, counters match the feedback table, two views aggregate to 2, bots excluded, no-result and top-term lists contain submitted queries only.
7. Operations Director: insights on empty and populated data, deterministic draft with AI off, AI path only with private-data approval, approval never inserts a customer message, escalation dedupe and a read/acknowledge path.
8. RLS/grants under the runtime role: `anon`/`authenticated` cannot read the new tables or the sequence.
9. SEO on a populated deployment: `/sitemap.xml` includes admin-published articles, excludes unpublished ones, and stays consistent with `robots.txt`.
10. Scale and accessibility: seed 500+ articles and measure typeahead latency; run axe on the six reviewed pages at both widths.
