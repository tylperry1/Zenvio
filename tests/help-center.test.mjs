import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { helpArticles, helpCategories, publishedContent, popularSearches } from "../src/lib/help/content.mjs";
import { rankArticles, suggestArticles, highlightSegments, tableOfContents, normalizeText } from "../src/lib/help/search.mjs";
import { parseMarkdown, inlineSegments, safeHref, safeVideoSrc, markdownToText } from "../src/lib/help/markdown.mjs";

const read = (file) => fs.readFileSync(file, "utf8");

// ── Content integrity ────────────────────────────────────────────────────────
test("Help Center ships the twelve required categories with unique slugs", () => {
  assert.equal(helpCategories.length, 12);
  const slugs = helpCategories.map((category) => category.slug);
  assert.deepEqual([...new Set(slugs)].sort(), [...slugs].sort());
  assert.deepEqual(slugs.sort(), [
    "account-profile",
    "billing-subscriptions",
    "booking-pages",
    "contacts-crm",
    "getting-started",
    "integrations",
    "notifications-messaging",
    "privacy-security",
    "scheduling-availability",
    "smart-cards",
    "teams-collaboration",
    "troubleshooting",
  ]);
  for (const category of helpCategories) {
    assert.ok(category.name && category.description && category.icon, category.slug);
    assert.ok(category.sortOrder > 0, category.slug);
  }
});

test("every article is complete, categorized and honest about scope", () => {
  const slugs = new Set();
  const categories = new Set(helpCategories.map((category) => category.slug));
  for (const article of helpArticles) {
    assert.ok(!slugs.has(article.slug), `duplicate slug ${article.slug}`);
    slugs.add(article.slug);
    assert.ok(categories.has(article.category), `${article.slug} has unknown category`);
    assert.ok(article.title.length >= 5 && article.title.length <= 160, article.slug);
    assert.ok(article.description.length >= 20 && article.description.length <= 320, article.slug);
    assert.ok(Array.isArray(article.keywords) && article.keywords.length >= 3, article.slug);
    assert.ok(article.body.length > 80, article.slug);
    assert.match(article.updatedAt, /^\d{4}-\d{2}-\d{2}$/, article.slug);
    assert.ok(["article", "faq", "announcement"].includes(article.kind || "article"), article.slug);
    // Only shipped behaviour is documented: no invented prices or screenshots.
    assert.doesNotMatch(article.body, /\$\s?\d/, `${article.slug} states a price`);
    assert.doesNotMatch(article.body, /!\[[^\]]*\]\([^)]*screenshot[^)]*\)/i, `${article.slug} claims a screenshot`);
  }
  assert.ok(publishedContent.length === helpArticles.length);
  assert.ok(helpArticles.filter((article) => article.kind === "faq").length >= 5);
  assert.ok(helpArticles.filter((article) => article.kind === "announcement").length >= 2);
  const featured = helpArticles.filter((article) => article.featured).length;
  assert.ok(featured >= 4);
  // Matches MAX_FEATURED in support-kb-admin: seeding more would make every
  // seeded featured article un-editable until an editor unfeatures the excess.
  assert.ok(featured <= 6, `seed may feature at most 6 articles, found ${featured}`);
  // Seeded timestamps are inserted into a timestamptz column; a bare text
  // literal makes the whole migration fail on PostgreSQL.
  const seedSql = read("scripts/help-content-sql.mjs");
  assert.match(seedSql, /::timestamptz/);
  assert.match(read("postgres/migrations/112_help_center.sql"), /::timestamptz/);
});

test("every contextual help target and in-body link resolves to a published article", () => {
  const known = new Set(helpArticles.map((article) => `/help/${article.category}/${article.slug}`));
  const links = read("src/lib/help/links.ts");
  const hrefs = [...links.matchAll(/href: "(\/help\/[^"]+)"/g)].map((match) => match[1]);
  assert.ok(hrefs.length >= 8, "contextual help topics are defined");
  for (const href of hrefs) assert.ok(known.has(href), `dead contextual help link ${href}`);
  for (const article of helpArticles) {
    for (const match of article.body.matchAll(/\]\((\/help\/[^)\s]+)\)/g)) {
      const href = match[1].split("?")[0];
      assert.ok(known.has(href), `${article.slug} links to missing ${href}`);
    }
  }
});

test("popular search terms are answerable by at least one published article", () => {
  for (const term of popularSearches) {
    const { results } = rankArticles(helpArticles, term);
    assert.ok(results.length > 0, `popular search “${term}” returns nothing`);
  }
});

// ── Search behaviour ─────────────────────────────────────────────────────────
test("title matches outrank body matches and ranking is deterministic", () => {
  const query = "reschedule or cancel an appointment";
  const first = rankArticles(helpArticles, query);
  const second = rankArticles(helpArticles, query);
  assert.equal(first.results[0].slug, "reschedule-or-cancel-an-appointment");
  assert.deepEqual(
    first.results.map((result) => [result.slug, result.score]),
    second.results.map((result) => [result.slug, result.score]),
  );
  for (let index = 1; index < first.results.length; index += 1) {
    assert.ok(first.results[index - 1].score >= first.results[index].score, "results are sorted by score");
  }
});

test("search covers content, categories, synonyms and misspellings", () => {
  const daylight = rankArticles(helpArticles, "daylight saving clock change");
  assert.equal(daylight.results[0].slug, "time-zone-behaviour");

  const cancelSynonym = rankArticles(helpArticles, "call off my booking");
  assert.ok(cancelSynonym.results.some((result) => result.slug === "reschedule-or-cancel-an-appointment"));

  const refund = rankArticles(helpArticles, "money back");
  assert.ok(
    refund.results.some(
      (result) => result.categorySlug === "billing-subscriptions" || result.slug === "payment-or-billing-problem",
    ),
  );

  const categorySearch = rankArticles(helpArticles, "billing");
  assert.ok(categorySearch.results.some((result) => result.categorySlug === "billing-subscriptions"));

  const typo = rankArticles(helpArticles, "reschedual an apointment");
  assert.ok(typo.fuzzy, "typo tolerance engaged");
  assert.ok(typo.results.some((result) => result.slug === "reschedule-or-cancel-an-appointment"));

  const shortTypo = rankArticles(helpArticles, "refnd");
  assert.ok(
    shortTypo.results.some(
      (result) => result.categorySlug === "billing-subscriptions" || result.slug === "payment-or-billing-problem",
    ),
  );
});

test("search handles empty, unmatched and category-filtered queries", () => {
  assert.deepEqual(rankArticles(helpArticles, "").results, []);
  assert.deepEqual(rankArticles(helpArticles, "quantum flux capacitor").results, []);
  assert.equal(normalizeText("  Refunds & Charges!  "), "refunds charges");
  const filtered = rankArticles(helpArticles, "smart card", { categorySlug: "billing-subscriptions" });
  assert.ok(filtered.results.length > 0, "category filter narrows rather than empties");
  assert.ok(filtered.results.every((result) => result.categorySlug === "billing-subscriptions"));
  const suggestions = suggestArticles(helpArticles, "", { limit: 4 });
  assert.ok(suggestions.length > 0 && suggestions.every((entry) => entry.slug && entry.title));
});

test("search excerpts and highlight segments are plain text, never HTML", () => {
  const { results, terms } = rankArticles(helpArticles, "time zone");
  const withExcerpt = results.find((result) => result.excerpt.length > 0);
  assert.ok(withExcerpt, "at least one result carries an excerpt");
  const segments = highlightSegments("Time zone rules and time zone display", terms.slice(0, 4));
  assert.ok(segments.some((segment) => segment.match));
  assert.equal(segments.map((segment) => segment.text).join(""), "Time zone rules and time zone display");
  assert.doesNotMatch(JSON.stringify(segments), /<[a-z]/i);
  const toc = tableOfContents("## First step\n\nText\n\n### Detail\n");
  assert.deepEqual(
    toc.map((item) => [item.level, item.text, item.id]),
    [
      [2, "First step", "first-step"],
      [3, "Detail", "detail"],
    ],
  );
});

// ── Markdown safety and structure ────────────────────────────────────────────
test("article Markdown renders headings, lists, callouts, tables and images as data", () => {
  const blocks = parseMarkdown(
    "## Heading\n\nText **bold** and [a link](/help).\n\n- one\n- two\n\n:::warning\nCareful\n:::\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![Alt text](/api/help/media/abc)",
  );
  const types = blocks.map((block) => block.type);
  assert.deepEqual(types, ["heading", "paragraph", "list", "callout", "table", "image"]);
  assert.equal(blocks[0].id, "heading");
  assert.equal(blocks[2].items.length, 2);
  assert.equal(blocks[3].tone, "warning");
  assert.equal(blocks[3].blocks[0].text, "Careful");
  assert.deepEqual(blocks[4].head, ["A", "B"]);
  assert.deepEqual(blocks[4].rows, [["1", "2"]]);
  assert.equal(blocks[5].alt, "Alt text");
  assert.equal(markdownToText("## Title\n\nBody"), "Title\nBody");
});

test("unsafe links and video sources are rejected", () => {
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("data:text/html,<script>"), null);
  assert.equal(safeHref("//evil.example"), null);
  assert.equal(safeHref("/help/billing-subscriptions"), "/help/billing-subscriptions");
  assert.equal(safeHref("https://gozenvio.com/help"), "https://gozenvio.com/help");
  assert.equal(safeVideoSrc("javascript:alert(1)"), null);
  assert.equal(safeVideoSrc("/media/demo.mp4"), "/media/demo.mp4");
  const segments = inlineSegments("hi <script>alert(1)</script> [x](javascript:alert(1))");
  assert.doesNotMatch(JSON.stringify(segments), /"href":"javascript/);
});

// ── Schema and access control ────────────────────────────────────────────────
test("Help Center migration is additive, private and derives publication state", () => {
  const sql = read("postgres/migrations/112_help_center.sql");
  assert.doesNotMatch(sql, /drop table/i);
  assert.doesNotMatch(sql, /drop column/i);
  for (const table of [
    "support_kb_view_daily",
    "support_kb_feedback",
    "support_kb_searches",
    "support_kb_media",
    "support_director_drafts",
    "support_tech_escalations",
  ]) {
    assert.match(sql, new RegExp(`revoke all on[^;]*${table}`), table);
  }
  assert.match(sql, /support_kb_sync_published/);
  assert.match(sql, /new\.published := \(new\.status = 'published'\)/);
  assert.match(sql, /status in \('draft','in_review','published','archived'\)/);
  assert.match(sql, /unique index if not exists support_tickets_number/);
  assert.match(sql, /ticket_number ~ '\^ZV-\[0-9\]\{6,\}\$'/);
  assert.match(sql, /unique index if not exists support_tech_escalations_open/);
  assert.match(sql, /where status <> 'resolved'/);
});

test("public APIs only read published articles and are rate limited", () => {
  const search = read("src/app/api/help/search/route.ts");
  assert.match(search, /helpCatalog/);
  assert.match(search, /rankArticles/);
  assert.match(search, /allowRequest\("help-search"/);
  assert.match(search, /after\(/);
  assert.doesNotMatch(search, /support_kb_articles[\s\S]*status\s*=\s*'draft'/);
  const service = read("src/lib/help/service.ts");
  assert.match(service, /WHERE a\.status = 'published'/);
  assert.match(service, /a\.audience IN \('customer','both'\)/);
  assert.match(service, /WHERE slug=\$1 AND status='published' AND audience IN \('customer','both'\)/);
  assert.match(service, /BOT_PATTERN/);

  const feedback = read("src/app/api/help/feedback/route.ts");
  assert.match(feedback, /sameOrigin\(request\)/);
  assert.match(feedback, /allowRequest\("help-feedback"/);
  assert.match(feedback, /typeof input\.helpful !== "boolean"/);

  const requests = read("src/lib/help/service.ts");
  assert.match(requests, /sameOrigin\(request\)/);
  assert.match(requests, /const current = await session\(\)/);
  assert.match(requests, /allowRequest\("help-request", current\.token, 5, 3600\)/);
  assert.match(requests, /source, last_customer_at\)/);
  assert.match(requests, /'help_center'/);
  assert.match(requests, /Our team sets urgent after review/);
  // Customer identity comes from the session, never the body.
  assert.doesNotMatch(requests, /input\.email|input\.name/);
});

test("a shelf with published customer articles stays public despite a legacy audience", () => {
  // Production categories predate the editorial workflow and can still carry the
  // internal audience while their articles are published to customers. Filtering
  // on the category audience alone hid all twelve shelves and 404'd every
  // category page, so the catalog must also keep shelves with public articles.
  const service = read("src/lib/help/service.ts");
  // The catalog destructured the count row into `categories` and the category
  // rows into `existing`, which left every shelf with no slug and a zero count.
  assert.match(service, /const \[articles, existing, categories\] = await Promise\.all\(\[/);
  assert.match(service, /OR EXISTS \(/);
  assert.match(service, /SELECT 1 FROM private\.support_kb_articles pub/);
  assert.match(service, /pub\.audience IN \('customer','both'\)/);
  // Applied migrations are checksum-pinned, so the data repair is its own file.
  const repair = read("postgres/migrations/113_help_center_public_categories.sql");
  assert.match(repair, /update private\.support_kb_categories/);
  assert.match(repair, /set audience = 'customer'/);
  assert.match(repair, /and audience <> 'customer'/);
});

test("shelves and their counts come from published articles, not category rows", async () => {
  const { mergeCategories } = await import("../src/lib/help/catalog.mjs");
  const article = (slug, categorySlug, categoryName) => ({
    id: `id-${slug}`,
    slug,
    title: slug,
    description: "",
    keywords: [],
    body: "",
    categorySlug,
    categoryName,
    categoryIcon: "spark",
    kind: "article",
    featured: false,
    updatedAt: "2026-12-01T00:00:00.000Z",
    videoUrl: "",
    helpfulCount: 0,
    unhelpfulCount: 0,
  });

  // Production case: the category query returned nothing for a shelf whose
  // articles are published, so the shelf has to be rebuilt from the articles.
  const orphaned = mergeCategories(
    [],
    [article("a", "getting-started", "Getting Started"), article("b", "getting-started", "Getting Started")],
  );
  assert.equal(orphaned.length, 1);
  assert.equal(orphaned[0].slug, "getting-started");
  assert.equal(orphaned[0].name, "Getting Started");
  assert.equal(orphaned[0].articleCount, 2);
  assert.ok(orphaned[0].description.length > 0, "bundled copy fills the shelf description");

  // A returned row keeps its own copy, and the count still follows the articles.
  const listed = mergeCategories(
    [{ id: "c1", slug: "getting-started", name: "Getting Started", description: "d", icon: "spark", sort_order: 10 }],
    [article("a", "getting-started", "Getting Started")],
  );
  assert.equal(listed.length, 1);
  assert.equal(listed[0].articleCount, 1);

  // A shelf with no published article carries a zero count, which is what the
  // pages use to leave internal-only categories off the site.
  assert.equal(mergeCategories([], []).length, 0);
  const empty = mergeCategories(
    [{ id: "c2", slug: "privacy-security", name: "Privacy & Security", description: "", icon: "shield", sort_order: 110 }],
    [],
  );
  assert.equal(empty[0].articleCount, 0);
});

test("customer-facing support data excludes internal notes and other customers", () => {
  const support = read("src/lib/support.ts");
  assert.match(support, /AND \(\$2::boolean OR NOT internal\)/);
  assert.match(support, /WHERE ticket_id=\$1 AND \(\$2::boolean OR NOT internal\)/);
  assert.match(support, /WHERE \(\$1::boolean OR t\.user_id=\$2\)/);
  assert.match(support, /\$2::boolean OR user_id=\$3/);
  assert.match(support, /t\.ticket_number/);
  // Internal notes never travel in the customer list preview.
  assert.match(support, /WHERE m\.ticket_id=t\.id AND NOT m\.internal ORDER BY m\.id DESC/);
});

test("Operations Director drafts for review and cannot deliver messages", () => {
  const director = read("src/lib/support-director.ts");
  assert.doesNotMatch(director, /queueDelivery|queueVisitorReply|supportPost\(/);
  assert.doesNotMatch(director, /INSERT INTO private\.support_messages/);
  assert.match(director, /Drafts are NEVER delivered|human review|explicit approval/i);
  assert.match(director, /support_tech_escalations/);
  assert.match(director, /suggested_help_category/);
  assert.match(director, /technology_escalation/);
  assert.match(director, /aiProviderReady/);
  assert.match(director, /reserveUsage/);
  assert.match(director, /settleUsage/);
  assert.match(director, /only use|never invent|published/i);
  // Internal notes are never part of the drafted context.
  assert.match(director, /NOT internal|not internal/);
  const panel = read("src/components/support-director-panel.tsx");
  assert.match(panel, /Draft — not sent/);
  assert.doesNotMatch(panel, /Send to customer/);
});

test("knowledge-base administration is capability-gated and audited", () => {
  const admin = read("src/lib/support-kb-admin.ts");
  assert.match(admin, /adminSession\("support"\)/);
  assert.match(admin, /requireCap\(caps, "kb_manage"\)/);
  assert.match(admin, /sameOrigin\(request\)/);
  assert.match(admin, /help_kb_/);
  assert.match(admin, /private\.operation_log/);
  assert.match(admin, /support_kb_versions/);
  assert.match(admin, /FOR UPDATE/);
  assert.doesNotMatch(admin, /voter_key/);
  const media = read("src/app/api/admin/support-ops/kb/media/route.ts");
  assert.match(media, /requireCap\(caps, "kb_manage"\)/);
  assert.match(media, /readUpload\(request, 2_000_000/);
  assert.match(media, /normalizeAttachment/);
  const publicMedia = read("src/app/api/help/media/[id]/route.ts");
  assert.match(publicMedia, /status='published'/);
  assert.match(publicMedia, /nosniff/);
  assert.match(publicMedia, /immutable/);
  const kbUi = read("src/components/help-kb-admin.tsx");
  assert.doesNotMatch(kbUi, /dangerouslySetInnerHTML/);
  assert.match(kbUi, /Preview before publication/);
  assert.match(kbUi, /Upload screenshot/);
});

test("ticket numbers are issued, displayed and formatted consistently", () => {
  const sql = read("postgres/migrations/112_help_center.sql");
  assert.match(sql, /support_ticket_number_seq/);
  assert.match(sql, /'ZV-' \|\| nextval/);
  const service = read("src/lib/help/service.ts");
  assert.match(service, /RETURNING id, ticket_number/);
  const ui = read("src/components/platform-support.tsx");
  assert.match(ui, /ticket_number/);
  const requestForm = read("src/components/help/help-request-form.tsx");
  assert.match(requestForm, /ticketNumber/);
});

// ── Pages, SEO and accessibility ─────────────────────────────────────────────
test("Help Center pages provide search, categories, FAQs, feedback and article structure", () => {
  const home = read("src/app/help/page.tsx");
  for (const marker of [
    "<HelpSearch",
    "Browse by category",
    "Popular help articles",
    "Recently updated",
    "Getting started",
    "Product announcements",
    "Frequently asked questions",
    "Contact support",
    "<PublicSiteHeader />",
    "<PublicSiteFooter />",
  ]) {
    assert.match(home, new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), marker);
  }
  const article = read("src/app/help/[category]/[slug]/page.tsx");
  for (const marker of ["<MarkdownView", "<ArticleFeedback", "Related articles", "On this page", "<CopyLink", "Contact support", "application/ld+json", "generateMetadata"]) {
    assert.ok(article.includes(marker), marker);
  }
  const category = read("src/app/help/[category]/page.tsx");
  assert.match(category, /notFound\(\)/);
  assert.match(read("src/app/help/page.tsx"), /id="zhc-main"/);
  const request = read("src/app/help/request/page.tsx");
  assert.match(request, /robots: \{ index: false, follow: true \}/);
  const searchPage = read("src/app/help/search/page.tsx");
  assert.match(searchPage, /No article matches that search/);
  assert.match(searchPage, /Contact support/);
});

test("Help Center search is accessible and responsive", () => {
  const search = read("src/components/help/help-search.tsx");
  assert.match(search, /role="combobox"/);
  assert.match(search, /aria-expanded/);
  assert.match(search, /aria-activedescendant/);
  assert.match(search, /role="listbox"/);
  assert.match(search, /role="option"/);
  assert.match(search, /aria-live="polite"/);
  assert.match(search, /action="\/help\/search"/);
  assert.match(search, /aria-label="Search the Zenvio Help Center"|className="zhc-sr-only"/);
  // Suggestions must not pop open over a server-rendered results page.
  assert.match(search, /if \(!typed\) return;/);
  const feedback = read("src/components/help/article-feedback.tsx");
  assert.match(feedback, /aria-pressed/);
  assert.match(feedback, /role="alert"/);
  const css = read("src/app/help/help.css");
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /@media \(max-width: 700px\)/);
  assert.match(css, /\.zhc-sr-only/);
  assert.match(css, /\.zhc-skip/);
  // One table of contents per breakpoint: rail on desktop, disclosure on mobile.
  assert.match(css, /\.zhc-toc-mobile \{\s*display: none;/);
  assert.match(css, /\.zhc-rail \{\s*display: none;/);
  assert.match(read("src/app/help/page.tsx"), /href="#zhc-main"/);
  const markdown = read("src/components/help/markdown-view.tsx");
  assert.match(markdown, /alt=\{block\.alt \|\| ""\}/);
  assert.doesNotMatch(markdown, /dangerouslySetInnerHTML/);
});

test("public pages are indexable and private support surfaces are not", () => {
  const config = read("next.config.ts");
  assert.match(config, /X-Robots-Tag", value: "noindex, nofollow, noarchive"/);
  assert.match(config, /reset-password\|sign-in\|sign-up\|team\|request\|book\|demo\|marketplace\|support\)/);
  const robots = read("src/app/robots.ts");
  for (const path of ['"/app"', '"/admin"', '"/api"', '"/support"']) assert.ok(robots.includes(path), path);
  assert.doesNotMatch(robots, /"\/help"/);
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /"\/help"/);
  assert.match(sitemap, /helpCatalog/);
  assert.doesNotMatch(sitemap, /"\/app"|"\/admin"|"\/support"/);
  const supportPage = read("src/app/support/page.tsx");
  assert.match(supportPage, /robots: \{ index: false, follow: true \}/);
  const appSupport = read("src/app/app/support/page.tsx");
  assert.match(appSupport, /requirePageSession\(\)/);
});

test("contextual help is present on the five documented product surfaces", () => {
  const surfaces = [
    ["src/components/availability-editor.tsx", "bookingRules"],
    ["src/components/booking-design.tsx", "bookingDesign"],
    ["src/components/smart-cards.tsx", "smartCard"],
    ["src/components/billing.tsx", "billing"],
    ["src/components/account-data.tsx", "profile"],
  ];
  for (const [file, topic] of surfaces) {
    const source = read(file);
    assert.match(source, /HelpLink/, `${file} imports HelpLink`);
    assert.match(source, new RegExp(`topic="${topic}"`), `${file} links ${topic}`);
  }
});
