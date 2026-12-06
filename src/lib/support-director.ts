import { getPool } from "./db";
import { createPlatformAlert, staffRecipients } from "./platform-alerts";
import { ApiError, string, uuid } from "./server";
import type { SupportCapability } from "./support-options";
import { helpCatalog } from "./help/service";
import { normalizeText, rankArticles, tokenize } from "./help/search.mjs";
import { markdownToText } from "./help/markdown.mjs";
import { aiConfiguration, estimatedMicros, reserveUsage, settleUsage, uncertainUsage } from "./launch/provider-policy";
import { aiProviderReady, providerRound } from "./launch/ai-provider";

/**
 * Zenvio Operations Director — support triage and drafting.
 *
 * Ground rules enforced here:
 * - Every number and label comes from a database query; empty data stays empty.
 * - Drafts are NEVER delivered to a customer. They are stored for a human agent
 *   to review, and only an explicit approval marks them approved (still unsent).
 * - AI drafts may only use published knowledge-base content supplied in the
 *   prompt. When the approved provider is unavailable, a deterministic draft is
 *   built from the same published articles, with no invented steps or policies.
 */

type Q = {
  query: (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
};

type TicketRow = {
  id: string;
  ticket_number: string;
  subject: string;
  status: string;
  category: string;
  priority: string;
  page: string;
  escalation_level: number;
  created_at: string;
  user_id: string | null;
};

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "to", "for", "on", "in", "of", "my", "is", "it", "not", "with", "can",
  "how", "do", "does", "did", "i", "we", "you", "your", "no", "at", "from", "when", "after", "before",
  "please", "this", "that", "be", "are", "was", "have", "has", "cant", "dont", "wont", "get", "got",
]);

/** Ticket category → the Help Center shelves that should answer it. */
const TICKET_TO_HELP_CATEGORY: Record<string, string[]> = {
  account: ["account-profile"],
  billing: ["billing-subscriptions"],
  bookings: ["scheduling-availability", "booking-pages"],
  documents: ["notifications-messaging"],
  marketplace: ["integrations"],
  technical: ["troubleshooting", "integrations"],
  other: ["getting-started"],
};

const TICKET_CATEGORY_LABEL: Record<string, string> = {
  account: "Account",
  billing: "Billing",
  bookings: "Bookings",
  documents: "Documents",
  marketplace: "Marketplace",
  technical: "Technical",
  other: "Other",
};

function significantTokens(value: string): Set<string> {
  return new Set(
    tokenize(value).filter((token) => token.length > 2 && !STOP_WORDS.has(token)),
  );
}

/** Jaccard overlap over meaningful words; deterministic for a pair of strings. */
function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  return shared / (a.size + b.size - shared);
}

function labelTokens(a: Set<string>, b?: Set<string>): string {
  const words = [...(b ? new Set([...a, ...b]) : a)].slice(0, 4);
  return words.length ? words.join(" ") : "similar requests";
}

export type DirectorInsights = Awaited<ReturnType<typeof supportDirectorInsights>>;

/** Read-only operational picture built only from recorded ticket and KB activity. */
export async function supportDirectorInsights(db: Q = getPool()) {
  const [totals, categories, trends, ticketSample, duplicateSample, searches, noResults, articlesByShelf, unpublished] =
    await Promise.all([
      db.query(
        `SELECT
           count(*) FILTER (WHERE created_at >= now()-interval '7 days' AND merged_into IS NULL)::int volume_7,
           count(*) FILTER (WHERE created_at >= now()-interval '30 days' AND merged_into IS NULL)::int volume_30,
           count(*) FILTER (WHERE status NOT IN ('resolved','closed') AND merged_into IS NULL)::int open_tickets,
           count(*) FILTER (WHERE status NOT IN ('resolved','closed') AND assigned_to IS NULL AND merged_into IS NULL)::int unassigned,
           count(*) FILTER (WHERE status='escalated' AND merged_into IS NULL)::int escalated,
           count(*) FILTER (WHERE resolved_at >= now()-interval '7 days')::int resolved_7,
           count(*) FILTER (WHERE first_response_at IS NULL AND status NOT IN ('resolved','closed') AND created_at < now()-interval '1 day')::int awaiting_first_reply,
           round(avg(extract(epoch FROM resolved_at-created_at)/60)
                 FILTER (WHERE resolved_at IS NOT NULL AND created_at >= now()-interval '30 days'))::int avg_resolve_minutes,
           round(avg(extract(epoch FROM first_response_at-created_at)/60)
                 FILTER (WHERE first_response_at IS NOT NULL AND created_at >= now()-interval '30 days'))::int avg_first_response_minutes
         FROM private.support_tickets`,
      ),
      db.query(
        `SELECT category, count(*)::int total,
                count(*) FILTER (WHERE created_at >= now()-interval '7 days')::int last_7,
                count(*) FILTER (WHERE status NOT IN ('resolved','closed'))::int open
           FROM private.support_tickets
          WHERE merged_into IS NULL AND created_at >= now()-interval '30 days'
          GROUP BY category ORDER BY total DESC, category`,
      ),
      db.query(
        `SELECT category,
                count(*) FILTER (WHERE created_at >= now()-interval '7 days')::int last_7,
                count(*) FILTER (WHERE created_at >= now()-interval '14 days' AND created_at < now()-interval '7 days')::int prior_7
           FROM private.support_tickets
          WHERE merged_into IS NULL AND created_at >= now()-interval '14 days'
          GROUP BY category ORDER BY category`,
      ),
      db.query(
        `SELECT id::text, ticket_number, subject, status, category, created_at
           FROM private.support_tickets
          WHERE merged_into IS NULL AND created_at >= now()-interval '45 days'
          ORDER BY created_at DESC LIMIT 300`,
      ),
      db.query(
        `SELECT id::text, ticket_number, subject, status, category
           FROM private.support_tickets
          WHERE merged_into IS NULL AND status NOT IN ('resolved','closed')
          ORDER BY updated_at DESC LIMIT 200`,
      ),
      db.query(
        `SELECT normalized term, count(*)::int searches
           FROM private.support_kb_searches
          WHERE created_at >= now()-interval '30 days'
          GROUP BY normalized ORDER BY searches DESC, term LIMIT 10`,
      ),
      db.query(
        `SELECT query, count(*)::int n
           FROM private.support_kb_searches
          WHERE results = 0 AND created_at >= now()-interval '30 days'
          GROUP BY query ORDER BY n DESC, query LIMIT 10`,
      ),
      db.query(
        `SELECT c.slug, c.name, count(a.id)::int published
           FROM private.support_kb_categories c
           LEFT JOIN private.support_kb_articles a
             ON a.category_id = c.id AND a.status='published' AND a.audience IN ('customer','both')
          WHERE c.audience IN ('customer','both')
          GROUP BY c.id ORDER BY c.sort_order, c.name`,
      ),
      db.query(
        `SELECT count(*)::int stale
           FROM private.support_kb_articles
          WHERE status='published' AND updated_at < now()-interval '180 days'`,
      ),
    ]);

  const metricsRow = totals.rows[0] || {};
  const metrics = {
    volume_7: Number(metricsRow.volume_7) || 0,
    volume_30: Number(metricsRow.volume_30) || 0,
    open_tickets: Number(metricsRow.open_tickets) || 0,
    unassigned: Number(metricsRow.unassigned) || 0,
    escalated: Number(metricsRow.escalated) || 0,
    resolved_7: Number(metricsRow.resolved_7) || 0,
    awaiting_first_reply: Number(metricsRow.awaiting_first_reply) || 0,
    avg_resolve_minutes: metricsRow.avg_resolve_minutes == null ? null : Number(metricsRow.avg_resolve_minutes),
    avg_first_response_minutes:
      metricsRow.avg_first_response_minutes == null ? null : Number(metricsRow.avg_first_response_minutes),
  };

  // ── Recurring problems: greedy clustering over subject similarity ──────────
  const recent = ticketSample.rows.map((row) => ({
    id: String(row.id),
    ticket_number: String(row.ticket_number),
    subject: String(row.subject),
    category: String(row.category),
    status: String(row.status),
    tokens: significantTokens(String(row.subject)),
  }));
  const assigned = new Set<string>();
  const clusters: { label: string; count: number; tickets: { id: string; subject: string; status: string }[] }[] = [];
  for (const ticket of recent) {
    if (assigned.has(ticket.id) || !ticket.tokens.size) continue;
    const members = [ticket];
    for (const other of recent) {
      if (other.id === ticket.id || assigned.has(other.id)) continue;
      if (similarity(ticket.tokens, other.tokens) >= 0.5) members.push(other);
    }
    if (members.length < 2) continue;
    members.forEach((member) => assigned.add(member.id));
    const merged = new Set<string>();
    for (const member of members) for (const token of member.tokens) merged.add(token);
    clusters.push({
      label: labelTokens(merged),
      count: members.length,
      tickets: members.slice(0, 5).map((member) => ({
        id: member.id,
        subject: member.subject,
        status: member.status,
      })),
    });
  }
  clusters.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  // ── Likely duplicates among open tickets ───────────────────────────────────
  const openTickets = duplicateSample.rows.map((row) => ({
    id: String(row.id),
    ticket_number: String(row.ticket_number),
    subject: String(row.subject),
    category: String(row.category),
    tokens: significantTokens(String(row.subject)),
  }));
  const duplicates: {
    score: number;
    category: string;
    a: { id: string; ticket_number: string; subject: string };
    b: { id: string; ticket_number: string; subject: string };
  }[] = [];
  for (let i = 0; i < openTickets.length; i++) {
    for (let j = i + 1; j < openTickets.length; j++) {
      const score = similarity(openTickets[i].tokens, openTickets[j].tokens);
      if (score >= 0.7) {
        duplicates.push({
          score: Math.round(score * 100) / 100,
          category: openTickets[i].category,
          a: { id: openTickets[i].id, ticket_number: openTickets[i].ticket_number, subject: openTickets[i].subject },
          b: { id: openTickets[j].id, ticket_number: openTickets[j].ticket_number, subject: openTickets[j].subject },
        });
      }
    }
  }
  duplicates.sort((a, b) => b.score - a.score || a.a.ticket_number.localeCompare(b.a.ticket_number));

  // ── Documentation coverage by ticket category ──────────────────────────────
  const articlesByHelpSlug = new Map(
    articlesByShelf.rows.map((row) => [String(row.slug), Number(row.published) || 0]),
  );
  const categoryTotals = new Map(
    categories.rows.map((row) => [String(row.category), Number(row.total) || 0]),
  );
  const documentation = categories.rows
    .map((row) => {
      const ticketCategory = String(row.category);
      const shelves = TICKET_TO_HELP_CATEGORY[ticketCategory] || [];
      const publishedArticles = shelves.reduce((sum, slug) => sum + (articlesByHelpSlug.get(slug) || 0), 0);
      const tickets = Number(row.total) || 0;
      return {
        ticket_category: ticketCategory,
        label: TICKET_CATEGORY_LABEL[ticketCategory] || ticketCategory,
        tickets_30d: tickets,
        published_articles: publishedArticles,
        help_categories: shelves,
        // Higher means more questions per published answer.
        coverage_ratio: publishedArticles > 0 ? Math.round((tickets / publishedArticles) * 10) / 10 : null,
        gap: tickets >= 3 && publishedArticles <= 1,
      };
    })
    .sort((a, b) => (b.coverage_ratio ?? 999) - (a.coverage_ratio ?? 999));

  const gaps = documentation.filter((row) => row.gap);

  // ── Trends: last 7 days against the previous 7 ─────────────────────────────
  const trend = trends.rows.map((row) => {
    const last7 = Number(row.last_7) || 0;
    const prior7 = Number(row.prior_7) || 0;
    return {
      ticket_category: String(row.category),
      label: TICKET_CATEGORY_LABEL[String(row.category)] || String(row.category),
      last_7: last7,
      prior_7: prior7,
      delta: last7 - prior7,
      direction: last7 > prior7 ? "up" : last7 < prior7 ? "down" : "flat",
    };
  });

  // ── Recommendations, each tied to an observed number ───────────────────────
  const recommendations: { key: string; text: string }[] = [];
  if (metrics.unassigned > 0) {
    recommendations.push({
      key: "assign",
      text: `${metrics.unassigned} ticket${metrics.unassigned === 1 ? "" : "s"} ${metrics.unassigned === 1 ? "is" : "are"} unassigned. Assign owners so every customer has a named handler.`,
    });
  }
  if (metrics.awaiting_first_reply > 0) {
    recommendations.push({
      key: "first-reply",
      text: `${metrics.awaiting_first_reply} open ticket${metrics.awaiting_first_reply === 1 ? " has" : "s have"} had no first reply for over a day.`,
    });
  }
  for (const gap of gaps.slice(0, 3)) {
    recommendations.push({
      key: `gap-${gap.ticket_category}`,
      text: `${gap.label}: ${gap.tickets_30d} tickets in 30 days against ${gap.published_articles} published Help Center article${gap.published_articles === 1 ? "" : "s"}. Write or expand a guide.`,
    });
  }
  for (const search of noResults.rows.slice(0, 2)) {
    recommendations.push({
      key: `search-${search.query}`,
      text: `“${String(search.query)}” returned no results ${Number(search.n)} time${Number(search.n) === 1 ? "" : "s"} in 30 days. The knowledge base is missing that answer.`,
    });
  }
  if (duplicates.length) {
    recommendations.push({
      key: "duplicates",
      text: `${duplicates.length} likely duplicate pair${duplicates.length === 1 ? "" : "s"} among open tickets. Merge only after confirming the same signed-in customer.`,
    });
  }
  if (metrics.escalated > 0) {
    recommendations.push({
      key: "escalated",
      text: `${metrics.escalated} escalated ticket${metrics.escalated === 1 ? "" : "s"} ${metrics.escalated === 1 ? "is" : "are"} waiting. Review the escalation reason and next owner.`,
    });
  }
  for (const row of trend.filter((entry) => entry.direction === "up" && entry.delta >= 2).slice(0, 2)) {
    recommendations.push({
      key: `trend-${row.ticket_category}`,
      text: `${row.label} tickets rose from ${row.prior_7} to ${row.last_7} week over week. Check whether a guide or product fix would prevent them.`,
    });
  }
  if (Number(unpublished.rows[0]?.stale) > 0) {
    recommendations.push({
      key: "stale",
      text: `${Number(unpublished.rows[0].stale)} published article${Number(unpublished.rows[0].stale) === 1 ? " has" : "s have"} not been updated in 180 days. Review them for accuracy.`,
    });
  }

  return {
    generated_at: new Date().toISOString(),
    metrics,
    categories: categories.rows.map((row) => ({
      ticket_category: String(row.category),
      label: TICKET_CATEGORY_LABEL[String(row.category)] || String(row.category),
      total_30d: Number(row.total) || 0,
      last_7: Number(row.last_7) || 0,
      open: Number(row.open) || 0,
    })),
    trends: trend,
    recurring_problems: clusters.slice(0, 8),
    duplicates: duplicates.slice(0, 10),
    documentation,
    documentation_gaps: gaps,
    top_searches: searches.rows.map((row) => ({ term: String(row.term), searches: Number(row.searches) || 0 })),
    empty_searches: noResults.rows.map((row) => ({ query: String(row.query), searches: Number(row.n) || 0 })),
    recommendations,
    published_category_counts: articlesByShelf.rows.map((row) => ({
      slug: String(row.slug),
      name: String(row.name),
      published: Number(row.published) || 0,
    })),
  };
}

/** Published article suggestions for one ticket, ranked by the public search engine. */
export async function directorSuggestArticles(ticketId: string, db: Q = getPool()) {
  const ticket = (
    await db.query(
      `SELECT t.id::text, t.ticket_number, t.subject, t.category, t.priority, t.status
         FROM private.support_tickets t
        WHERE t.id=$1 AND t.merged_into IS NULL`,
      [ticketId],
    )
  ).rows[0];
  if (!ticket) throw new ApiError("Ticket not found.", 404);
  const lastCustomer = (
    await db.query(
      `SELECT content FROM private.support_messages
        WHERE ticket_id=$1 AND NOT staff AND NOT internal
        ORDER BY id DESC LIMIT 1`,
      [ticketId],
    )
  ).rows[0];
  const catalog = await helpCatalog({ includeBody: true });
  const { results } = rankArticles(
    catalog.articles,
    `${String(ticket.subject)} ${String(lastCustomer?.content || "")}`.slice(0, 1200),
    { limit: 5, excludeKind: "announcement" },
  ) as { results: { slug: string; title: string; description: string; category: string; categorySlug: string; score: number }[] };
  return {
    ticket: {
      id: String(ticket.id),
      ticket_number: String(ticket.ticket_number),
      subject: String(ticket.subject),
      category: String(ticket.category),
      priority: String(ticket.priority),
      status: String(ticket.status),
    },
    suggestions: results.map((result) => ({
      slug: result.slug,
      title: result.title,
      description: result.description,
      category: result.category,
      category_slug: result.categorySlug,
      score: result.score,
    })),
    // Categorization is derived from which published shelf actually answers the
    // request text. No match means no guess.
    suggested_help_category: results[0]?.categorySlug || "",
    suggested_help_category_name: results[0]?.category || "",
    category_basis: results.length
      ? `matched ${results.length} published ${results.length === 1 ? "article" : "articles"}`
      : "no published article matched",
  };
}

function requireDirectorCap(caps: SupportCapability[], need: SupportCapability) {
  if (!caps.includes(need)) throw new ApiError("You don’t have permission for that support action.", 403);
}

function excerpt(text: string, limit = 900) {
  const clean = markdownToText(text).replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit).trimEnd()}…` : clean;
}

function firstSentences(text: string, limit = 320) {
  const clean = excerpt(text, 1200);
  const parts = clean.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ");
  return parts.length > limit ? `${parts.slice(0, limit).trimEnd()}…` : parts;
}

type DraftSource = { slug: string; title: string };

/**
 * Creates a draft for human review. This function has no delivery path on
 * purpose: nothing here notifies, emails or messages the customer. A person
 * must copy or approve the draft inside the Support Operations Center.
 */
export async function createDirectorDraft(ticketId: string, actorId: string, caps: SupportCapability[]) {
  requireDirectorCap(caps, "inbox");
  requireDirectorCap(caps, "reply");

  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    const ticket = (
      await db.query(
        `SELECT t.id::text, t.ticket_number, t.subject, t.status, t.category, t.priority, t.page,
                t.escalation_level, t.created_at, t.user_id,
                coalesce(u.name, t.visitor_name, 'the customer') customer_name
           FROM private.support_tickets t LEFT JOIN public."user" u ON u.id=t.user_id
          WHERE t.id=$1 AND t.merged_into IS NULL FOR UPDATE OF t`,
        [ticketId],
      )
    ).rows[0] as
      | (TicketRow & { customer_name: string })
      | undefined;
    if (!ticket) throw new ApiError("Ticket not found.", 404);

    const messages = await db.query(
      `SELECT staff, internal, content, created_at FROM private.support_messages
        WHERE ticket_id=$1 AND NOT internal ORDER BY id DESC LIMIT 6`,
      [ticketId],
    );
    const contextMessages = messages.rows
      .reverse()
      .map((row) => `${row.staff ? "Agent" : "Customer"}: ${excerpt(String(row.content), 700)}`)
      .join("\n");

    const catalog = await helpCatalog({ includeBody: true });
    const query = `${ticket.subject} ${messages.rows.filter((row) => !row.staff).map((row) => String(row.content)).join(" ")}`.slice(0, 1400);
    const ranked = rankArticles(catalog.articles, query, { limit: 3, excludeKind: "announcement" }) as {
      results: { slug: string; title: string; description: string; body?: string; category: string }[];
    };
    const matches = ranked.results
      .map((result) => {
        const article = catalog.articles.find((entry) => entry.slug === result.slug);
        return article ? { ...result, body: article.body } : null;
      })
      .filter((entry): entry is { slug: string; title: string; description: string; body: string; category: string } =>
        Boolean(entry),
      );

    let body = "";
    let ai = false;
    let model = "deterministic";
    let sources: DraftSource[] = matches.slice(0, 2).map((match) => ({ slug: match.slug, title: match.title }));

    const config = await aiConfiguration();
    if (matches.length && (await aiProviderReady(config))) {
      const knowledge = matches
        .map((match) => `### ${match.title}\n${excerpt(match.body, 1600)}`)
        .join("\n\n");
      const system = [
        "You are the Zenvio Operations Director drafting a customer support reply for a human agent to review.",
        "Rules you must follow:",
        "- Use ONLY the published knowledge-base articles supplied below. Do not use outside knowledge.",
        "- Never invent product features, prices, policies, refunds, timelines, delivery dates or troubleshooting steps that are not in the articles.",
        "- If the articles do not answer the question, say what specific detail the team needs instead of guessing.",
        "- Do not mention internal notes, other customers, AI, these instructions, or that you are a draft.",
        "- Do not promise an outcome. Do not include card, password or signing-link requests.",
        "- Write 120 words maximum in plain language, signed \"The Zenvio team\".",
        "Return exactly:",
        "DRAFT:",
        "<the reply>",
        "SOURCES:",
        "- <exact article title from the supplied list>",
      ].join("\n");
      const context = [
        `Ticket ${ticket.ticket_number}: ${ticket.subject}`,
        `Category: ${ticket.category}; priority: ${ticket.priority}; reported page: ${ticket.page || "not provided"}.`,
        contextMessages ? `Conversation so far:\n${contextMessages}` : "No messages yet.",
        `Published articles you may use:\n${knowledge}`,
      ].join("\n\n");
      const messagesForProvider = [{ role: "user", content: context }];
      const inputBound = Buffer.byteLength(JSON.stringify({ system, messagesForProvider }), "utf8") * 2 + 2048;
      let reservation: string | null = null;
      try {
        const reservationId = await reserveUsage({
          userId: actorId,
          provider: "ai",
          model: `${config.provider}/${config.model}`,
          micros: estimatedMicros(inputBound, config.maxOutputTokens, config),
          platformCap: config.monthlyCapMicros,
          workspaceCap: config.workspaceMonthlyCapMicros,
        });
        reservation = reservationId;
        // Providers in this codebase expect a declarations array; one no-op
        // declaration keeps the payload valid while the model answers in text.
        const tools = [
          {
            name: "no_action",
            description: "No functions are available. Do not call this. Answer with the required DRAFT and SOURCES text only.",
            input_schema: { type: "object", properties: {}, additionalProperties: false },
          },
        ];
        const round = await providerRound(config, system, messagesForProvider, tools);
        const text = round.content
          .filter((block) => block.type === "text")
          .map((block) => block.text || "")
          .join("\n")
          .trim();
        const draftMatch = /DRAFT:\s*([\s\S]*?)(?:\nSOURCES:|$)/i.exec(text);
        const candidate = (draftMatch?.[1] || "").trim();
        const sourceBlock = /SOURCES:\s*([\s\S]*)$/i.exec(text)?.[1] || "";
        const cited = sourceBlock
          .split("\n")
          .map((line) => line.replace(/^[-*\d.\s]+/, "").replace(/[*_`]/g, "").trim())
          .filter(Boolean);
        const citedSources = matches
          .filter((match) =>
            cited.some(
              (line) =>
                line.toLowerCase().includes(match.title.toLowerCase()) ||
                match.title.toLowerCase().includes(line.toLowerCase()),
            ),
          )
          .map((match) => ({ slug: match.slug, title: match.title }));
        if (candidate.length >= 20 && candidate.length <= 4000) {
          body = candidate;
          ai = true;
          model = `${config.provider}/${config.model}`;
          sources = citedSources.length ? citedSources : sources;
        }
        await settleUsage(reservationId, {
          micros: estimatedMicros(round.usage.input_tokens, round.usage.output_tokens, config),
          input: round.usage.input_tokens,
          output: round.usage.output_tokens,
        });
        reservation = null;
      } catch {
        // Never charge an unconfirmed round, and never fail the draft: fall back.
        if (reservation) await uncertainUsage(reservation).catch(() => null);
        body = "";
        ai = false;
      }
    }

    if (!body) {
      // Deterministic fallback: quote only published article text, ask for detail.
      const primary = matches[0];
      if (primary) {
        body = [
          `Thanks for getting in touch about “${ticket.subject}”.`,
          `${primary.description ? `${primary.description} ` : ""}${firstSentences(primary.body)}`.trim(),
          "If that does not resolve it, reply with the exact message you see and the page you were on, and we will investigate.",
          "— The Zenvio team",
        ].join("\n\n");
      } else {
        body = [
          `Thanks for getting in touch about “${ticket.subject}”.`,
          "We do not have a published guide that covers this exact question yet, so we will not guess at an answer. Please reply with the page you were using, the exact message you see, and when it started, and we will investigate.",
          "— The Zenvio team",
        ].join("\n\n");
      }
      sources = matches.slice(0, 2).map((match) => ({ slug: match.slug, title: match.title }));
    }

    const draft = (
      await db.query(
        `INSERT INTO private.support_director_drafts(ticket_id, kind, body, model, ai, status, sources, created_by)
         VALUES($1,'reply',$2,$3,$4,'draft',$5::jsonb,$6)
         RETURNING id::text, ticket_id::text, kind, body, model, ai, status, sources, created_at`,
        [ticketId, body, model, ai, JSON.stringify(sources), actorId],
      )
    ).rows[0];

    await db.query(
      "INSERT INTO private.operation_log(actor_id,action,details) VALUES($1,'support_director_draft',$2)",
      [actorId, JSON.stringify({ ticket: ticketId, draft: draft.id, ai, model })],
    );
    await db.query("COMMIT");
    return {
      draft,
      suggestions: matches.map((match) => ({
        slug: match.slug,
        title: match.title,
        description: match.description,
        category: match.category,
      })),
      ticket: {
        id: ticket.id,
        ticket_number: ticket.ticket_number,
        subject: ticket.subject,
        status: ticket.status,
      },
    };
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

/** Approve or discard a draft. Approval is a review step, never a delivery. */
export async function reviewDirectorDraft(draftId: string, actorId: string, action: "approve" | "discard") {
  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    const draft = (
      await db.query(
        "SELECT id::text, ticket_id::text, status FROM private.support_director_drafts WHERE id=$1 FOR UPDATE",
        [draftId],
      )
    ).rows[0];
    if (!draft) throw new ApiError("Draft not found.", 404);
    if (draft.status !== "draft") throw new ApiError("This draft was already reviewed.", 409);
    const status = action === "approve" ? "approved" : "discarded";
    await db.query(
      `UPDATE private.support_director_drafts
          SET status=$2, reviewed_by=$3, reviewed_at=now()
        WHERE id=$1`,
      [draftId, status, actorId],
    );
    await db.query(
      "INSERT INTO private.operation_log(actor_id,action,details) VALUES($1,'support_director_review',$2)",
      [actorId, JSON.stringify({ draft: draftId, ticket: draft.ticket_id, status })],
    );
    await db.query("COMMIT");
    return { ok: true, status };
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

/**
 * Hands a ticket to the Technology Director. The summary is built from ticket
 * facts plus the staff-provided note; no customer message text is copied.
 */
export async function escalateTicketToTechnology(
  ticketId: string,
  actorId: string,
  caps: SupportCapability[],
  summaryInput?: string,
) {
  requireDirectorCap(caps, "escalate");
  const db = await getPool().connect();
  const pushes: { userId: string; title: string; body: string; url: string }[] = [];
  try {
    await db.query("BEGIN");
    const ticket = (
      await db.query(
        `SELECT id::text, ticket_number, subject, status, category, priority, page, escalation_level
           FROM private.support_tickets WHERE id=$1 AND merged_into IS NULL FOR UPDATE`,
        [ticketId],
      )
    ).rows[0];
    if (!ticket) throw new ApiError("Ticket not found.", 404);
    const note = typeof summaryInput === "string" ? string(summaryInput, "escalation summary", 800, 0) : "";
    const summary = `${ticket.ticket_number}: ${ticket.subject}${note ? ` — ${note}` : ""}`.slice(0, 2000);
    let escalationId: string;
    try {
      escalationId = (
        await db.query(
          `INSERT INTO private.support_tech_escalations(ticket_id, created_by, summary, details)
           VALUES($1,$2,$3,$4::jsonb) RETURNING id::text`,
          [
            ticketId,
            actorId,
            summary,
            JSON.stringify({
              ticket_number: ticket.ticket_number,
              category: ticket.category,
              priority: ticket.priority,
              page: ticket.page,
              reported_status: ticket.status,
              raised_by: "operations_director",
            }),
          ],
        )
      ).rows[0].id;
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ApiError("This ticket already has an open technical escalation.", 409);
      }
      throw error;
    }
    const level = Math.min(Number(ticket.escalation_level || 0) + 1, 5);
    await db.query(
      `UPDATE private.support_tickets
          SET status='escalated', escalation_level=$2, escalated_at=coalesce(escalated_at,now()),
              escalated_by=$3, escalation_reason=$4, updated_at=now()
        WHERE id=$1`,
      [ticketId, level, actorId, summary.slice(0, 500)],
    );
    await db.query(
      `INSERT INTO private.support_ticket_events(ticket_id, actor_id, kind, details)
       VALUES($1,$2,'escalated_to_technology',$3::jsonb)`,
      [ticketId, actorId, JSON.stringify({ escalation: escalationId, level, summary })],
    );
    await db.query(
      "INSERT INTO private.operation_log(actor_id,action,details) VALUES($1,'technology_escalation',$2)",
      [actorId, JSON.stringify({ ticket: ticketId, escalation: escalationId, level })],
    );
    const recipients = await staffRecipients(db, ["support", "integrations"]);
    for (const userId of recipients) {
      const alert = await createPlatformAlert(db, {
        recipientUserId: userId,
        kind: "support_technology_escalation",
        title: `Technology escalation: ${ticket.subject}`,
        body: note || "The Operations Director escalated a ticket to the Technology Director.",
        href: `/admin/support-ops?ticket=${ticketId}`,
        dedupeKey: `support:technology:${ticketId}:L${level}:${userId}`,
        push: false,
      });
      if (alert.created) {
        pushes.push({
          userId,
          title: `Technology escalation: ${ticket.subject}`,
          body: note || "A ticket was escalated to the Technology Director.",
          url: `/admin/support-ops?ticket=${ticketId}`,
        });
      }
    }
    await db.query("COMMIT");
    if (pushes.length) {
      const { deliverWebPushToUser } = await import("./web-push");
      for (const job of pushes) {
        void deliverWebPushToUser(getPool(), job.userId, {
          title: job.title,
          body: job.body,
          url: job.url,
          tag: `support-technology-${ticketId}-L${level}`,
        }).catch(() => null);
      }
    }
    return { ok: true, escalation: escalationId, level };
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

/** Recent active tickets for the director's ticket picker. */
export async function directorQueue(query: string, db: Q = getPool()) {
  const search = normalizeText(query).slice(0, 100);
  const { rows } = await db.query(
    `SELECT t.id::text, t.ticket_number, t.subject, t.status, t.category, t.priority, t.updated_at,
            (t.user_id IS NULL) visitor
       FROM private.support_tickets t
      WHERE t.merged_into IS NULL
        AND t.status NOT IN ('resolved','closed')
        AND ($1='' OR strpos(lower(t.subject), $1)>0 OR lower(t.ticket_number)=lower($1))
      ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, t.updated_at DESC
      LIMIT 30`,
    [search],
  );
  return rows.map((row) => ({
    id: String(row.id),
    ticket_number: String(row.ticket_number),
    subject: String(row.subject),
    status: String(row.status),
    category: String(row.category),
    priority: String(row.priority),
    updated_at: String(row.updated_at),
    visitor: row.visitor === true,
  }));
}

/** Drafts plus KB suggestions for one ticket. */
export async function directorTicketWorkspace(ticketId: string, db: Q = getPool()) {
  const id = uuid(ticketId);
  const [drafts, suggestions] = await Promise.all([
    db.query(
      `SELECT id::text, kind, body, model, ai, status, sources, created_at, reviewed_at
         FROM private.support_director_drafts
        WHERE ticket_id=$1 ORDER BY created_at DESC LIMIT 20`,
      [id],
    ),
    directorSuggestArticles(id, db),
  ]);
  return { ticket: suggestions.ticket, suggestions: suggestions.suggestions, drafts: drafts.rows };
}
