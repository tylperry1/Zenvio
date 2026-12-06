import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { allowRequest, clientIp } from "../booking-protection";
import { getPool } from "../db";
import { queueStaffAlert } from "../support-notify";
import { applySlaDeadlines } from "../support-sla";
import { isSupportCategory } from "../support-options";
import { deliverWebPushToUser } from "../web-push";
import { ApiError, body, sameOrigin, session, string, uuid } from "../server";
import { helpArticles, helpCategories } from "./content.mjs";

/** Article shape used by the public Help Center and the search engine. */
export type HelpArticle = {
  id: string;
  slug: string;
  title: string;
  description: string;
  keywords: string[];
  body: string;
  categorySlug: string;
  categoryName: string;
  categoryIcon: string;
  kind: "article" | "faq" | "announcement";
  featured: boolean;
  updatedAt: string;
  videoUrl: string;
  helpfulCount: number;
  unhelpfulCount: number;
};

export type HelpCategory = {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string;
  sortOrder: number;
  articleCount: number;
};

export type HelpCatalog = {
  articles: HelpArticle[];
  categories: HelpCategory[];
  /** "seed" means the database had no published rows and bundled content is shown. */
  source: "database" | "seed";
};

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : String(value ?? ""));

function seedCatalog(): HelpCatalog {
  const categories: HelpCategory[] = helpCategories.map((category) => ({
    id: `seed-${category.slug}`,
    slug: category.slug,
    name: category.name,
    description: category.description,
    icon: category.icon,
    sortOrder: category.sortOrder,
    articleCount: helpArticles.filter((article) => article.category === category.slug).length,
  }));
  const bySlug = new Map(categories.map((category) => [category.slug, category]));
  const articles: HelpArticle[] = helpArticles.map((article) => {
    const category = bySlug.get(article.category);
    return {
      id: `seed-${article.slug}`,
      slug: article.slug,
      title: article.title,
      description: article.description,
      keywords: [...(article.keywords || [])],
      body: article.body,
      categorySlug: article.category,
      categoryName: category?.name || "Help Center",
      categoryIcon: category?.icon || "file",
      kind: (article.kind || "article") as HelpArticle["kind"],
      featured: article.featured === true,
      updatedAt: `${article.updatedAt || "2026-12-01"}T12:00:00.000Z`,
      videoUrl: "",
      helpfulCount: 0,
      unhelpfulCount: 0,
    };
  });
  return { articles, categories, source: "seed" };
}

/**
 * Published customer-facing catalog. A read failure or an unseeded database
 * falls back to the bundled content so the Help Center is never a blank page;
 * the fallback is read-only and the UI labels nothing as live analytics.
 */
export async function helpCatalog(options: { includeBody?: boolean } = {}): Promise<HelpCatalog> {
  const includeBody = options.includeBody !== false;
  try {
    const db = getPool();
    const [articles, categories, existing] = await Promise.all([
      db.query(
        `SELECT a.id::text, a.slug, a.title, a.description, coalesce(a.keywords,'{}') keywords,
                a.kind, a.featured, a.updated_at, a.published_at, a.video_url,
                a.helpful_count, a.unhelpful_count,
                c.slug category_slug, c.name category_name, coalesce(c.icon,'file') category_icon,
                ${includeBody ? "a.body," : "''::text body,"}
                a.sort_order
           FROM private.support_kb_articles a
           LEFT JOIN private.support_kb_categories c ON c.id = a.category_id
          WHERE a.status = 'published'
            AND a.published
            AND a.audience IN ('customer','both')
          ORDER BY a.kind, a.sort_order, a.title`,
      ),
      db.query(`SELECT count(*)::int total FROM private.support_kb_articles`),
      // A shelf is public when the shelf itself is customer-facing, or when it
      // already holds published customer articles. Categories that predate the
      // editorial workflow were seeded for the internal board and can still carry
      // the legacy `internal` audience, which would otherwise hide every public
      // article behind a 404 category page.
      db.query(
        `SELECT c.id::text, c.slug, c.name, coalesce(c.description,'') description,
                coalesce(c.icon,'file') icon, c.sort_order,
                count(a.id) FILTER (
                  WHERE a.status = 'published' AND a.audience IN ('customer','both')
                )::int article_count
           FROM private.support_kb_categories c
           LEFT JOIN private.support_kb_articles a ON a.category_id = c.id
          WHERE c.audience IN ('customer','both')
             OR EXISTS (
                  SELECT 1 FROM private.support_kb_articles pub
                   WHERE pub.category_id = c.id
                     AND pub.status = 'published'
                     AND pub.audience IN ('customer','both')
                )
          GROUP BY c.id
          ORDER BY c.sort_order, c.name`,
      ),
    ]);

    // Fall back only when the table has never been seeded. A workspace that has
    // unpublished everything must show an empty Help Center, not seed content the
    // admins cannot see or edit.
    if (!articles.rows.length && Number(existing.rows[0]?.total || 0) === 0) {
      return seedCatalog();
    }

    return {
      source: "database",
      articles: articles.rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        description: row.description || "",
        keywords: Array.isArray(row.keywords) ? row.keywords : [],
        body: row.body || "",
        categorySlug: row.category_slug || "",
        categoryName: row.category_name || "Help Center",
        categoryIcon: row.category_icon || "file",
        kind: (row.kind || "article") as HelpArticle["kind"],
        featured: row.featured === true,
        updatedAt: iso(row.updated_at),
        videoUrl: row.video_url || "",
        helpfulCount: Number(row.helpful_count) || 0,
        unhelpfulCount: Number(row.unhelpful_count) || 0,
      })),
      categories: categories.rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        description: row.description || "",
        icon: row.icon || "file",
        sortOrder: Number(row.sort_order) || 0,
        articleCount: Number(row.article_count) || 0,
      })),
    };
  } catch {
    return seedCatalog();
  }
}

export async function helpArticle(slug: string): Promise<{ article: HelpArticle; category: HelpCategory | null } | null> {
  const catalog = await helpCatalog();
  const article = catalog.articles.find((entry) => entry.slug === slug);
  if (!article) return null;
  const category = catalog.categories.find((entry) => entry.slug === article.categorySlug) || null;
  return { article, category };
}

/** Same category first, then shared keywords, then recently updated. */
export function relatedArticles(article: HelpArticle, catalog: HelpCatalog, limit = 4): HelpArticle[] {
  const keywords = new Set(article.keywords.map((word) => word.toLowerCase()));
  return catalog.articles
    .filter((entry) => entry.id !== article.id && entry.slug !== article.slug)
    .map((entry) => {
      let score = entry.categorySlug === article.categorySlug ? 5 : 0;
      for (const word of entry.keywords) if (keywords.has(word.toLowerCase())) score += 1;
      return { entry, score };
    })
    .filter((row) => row.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        String(b.entry.updatedAt).localeCompare(String(a.entry.updatedAt)) ||
        a.entry.title.localeCompare(b.entry.title),
    )
    .slice(0, limit)
    .map((row) => row.entry);
}

const BOT_PATTERN = /bot|crawler|spider|preview|headless|slurp|bing|googlebot|ahrefs|semrush/i;

/** One aggregate view per article per day. Bots are not counted. */
export async function recordArticleView(articleId: string, options: { source?: string; userAgent?: string } = {}) {
  if (!articleId || articleId.startsWith("seed-")) return;
  if (BOT_PATTERN.test(options.userAgent || "")) return;
  const source = ["help_center", "search", "contextual", "direct"].includes(options.source || "")
    ? options.source
    : "help_center";
  await getPool()
    .query(
      `INSERT INTO private.support_kb_view_daily(article_id, day, source, views)
       VALUES($1, current_date, $2, 1)
       ON CONFLICT (article_id, day, source) DO UPDATE SET views = private.support_kb_view_daily.views + 1`,
      [articleId, source],
    )
    .catch(() => null);
}

export async function recordSearch(input: {
  query: string;
  results: number;
  categorySlug?: string;
  userId?: string | null;
  clickedArticle?: string | null;
}) {
  const query = input.query.trim().slice(0, 120);
  if (query.length < 2) return;
  await getPool()
    .query(
      `INSERT INTO private.support_kb_searches(query, normalized, results, category_slug, clicked_article, user_id)
       VALUES($1, lower($1), $2, $3, $4, $5)`,
      [
        query,
        Math.max(0, Math.min(Number(input.results) || 0, 10000)),
        (input.categorySlug || "").slice(0, 80),
        input.clickedArticle && !String(input.clickedArticle).startsWith("seed-") ? input.clickedArticle : null,
        input.userId || null,
      ],
    )
    .catch(() => null);
}

function voterKey(request: NextRequest) {
  // Rotate daily and salt with the request origin so the key cannot be reversed
  // into an address across a longer history.
  const stamp = new Date().toISOString().slice(0, 10);
  return createHash("sha256")
    .update(`${clientIp(request)}|${request.headers.get("user-agent") || ""}|${stamp}`)
    .digest("hex");
}

export async function recordArticleFeedback(
  request: NextRequest,
  input: { slug: string; helpful: boolean; reason?: string; comment?: string; userId?: string | null },
) {
  const db = getPool();
  const found = (
    await db.query(
      `SELECT id FROM private.support_kb_articles
        WHERE slug=$1 AND status='published' AND audience IN ('customer','both')`,
      [input.slug],
    )
  ).rows[0];
  if (!found) throw new ApiError("That article is not available.", 404);
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 80) : "";
  const comment = typeof input.comment === "string" ? input.comment.trim().slice(0, 1000) : "";
  await db.query(
    `INSERT INTO private.support_kb_feedback(article_id, helpful, reason, comment, user_id, voter_key)
     VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT (article_id, voter_key)
     DO UPDATE SET helpful=excluded.helpful, reason=excluded.reason, comment=excluded.comment,
                   user_id=coalesce(excluded.user_id, private.support_kb_feedback.user_id), updated_at=now()`,
    [found.id, input.helpful, reason, comment, input.userId || null, voterKey(request)],
  );
  const counts = (
    await db.query(
      `UPDATE private.support_kb_articles a
          SET helpful_count = stats.helpful, unhelpful_count = stats.unhelpful
         FROM (
           SELECT count(*) FILTER (WHERE helpful)::int helpful,
                  count(*) FILTER (WHERE NOT helpful)::int unhelpful
             FROM private.support_kb_feedback WHERE article_id=$1
         ) stats
        WHERE a.id=$1
        RETURNING a.helpful_count, a.unhelpful_count`,
      [found.id],
    )
  ).rows[0];
  return { ok: true, helpful: Number(counts?.helpful_count) || 0, unhelpful: Number(counts?.unhelpful_count) || 0 };
}

/**
 * Creates a support request from the Help Center.
 *
 * Signed-in customers only: contact details come from the authenticated account
 * (never from the request body), which is what keeps tickets bound to their
 * owner. Visitors without an account use the existing public support chat.
 */
export async function createHelpRequest(request: NextRequest) {
  sameOrigin(request);
  const current = await session();
  if (!(await allowRequest("help-request", current.token, 5, 3600))) {
    throw new ApiError("You have sent several requests in the last hour. Please add to an existing conversation.", 429);
  }
  const input = await body(request);
  const subject = string(input.subject, "subject", 150, 5);
  const description = string(input.description, "description", 4000, 10);
  const category = isSupportCategory(input.category) ? input.category : "other";
  const requested = String(input.priority ?? "normal");
  // Urgent is an internal assessment; customers can flag high.
  if (!["low", "normal", "high"].includes(requested)) {
    throw new ApiError("Choose a priority of low, normal or high. Our team sets urgent after review.");
  }
  const page = typeof input.page === "string" ? input.page.slice(0, 300) : "";
  const reference = uuid(input.reference);
  const db = await getPool().connect();
  const pendingPushes: Awaited<ReturnType<typeof queueStaffAlert>>["pushes"] = [];
  try {
    await db.query("BEGIN");
    // Serialize a customer's requests so the open-ticket limit cannot be raced.
    await db.query('SELECT id FROM public."user" WHERE id=$1 FOR UPDATE', [current.token]);
    const prior = await db.query(
      "SELECT ticket_id FROM private.support_messages WHERE reference=$1 AND sender_id=$2",
      [reference, current.token],
    );
    if (prior.rowCount) {
      const existing = await db.query(
        "SELECT id, ticket_number FROM private.support_tickets WHERE id=$1",
        [prior.rows[0].ticket_id],
      );
      await db.query("COMMIT");
      return { ok: true, id: existing.rows[0].id, ticketNumber: existing.rows[0].ticket_number };
    }
    const open = (
      await db.query(
        `SELECT count(*)::int n FROM private.support_tickets
          WHERE user_id=$1 AND status NOT IN ('resolved','closed') AND merged_into IS NULL`,
        [current.token],
      )
    ).rows[0].n as number;
    if (open >= 10) {
      throw new ApiError("You have 10 active requests. Reply to an existing conversation instead.", 409);
    }
    const ticket = (
      await db.query(
        `INSERT INTO private.support_tickets(user_id, subject, category, priority, page, status, source, last_customer_at)
         VALUES($1,$2,$3,$4,$5,'new','help_center',now())
         RETURNING id, ticket_number`,
        [current.token, subject, category, requested, page],
      )
    ).rows[0];
    await db.query(
      `INSERT INTO private.support_messages(ticket_id, sender_id, staff, internal, content, reference)
       VALUES($1,$2,false,false,$3,$4)`,
      [ticket.id, current.token, description, reference],
    );
    await db.query(
      `INSERT INTO private.support_ticket_events(ticket_id, actor_id, kind, details)
       VALUES($1,$2,'created',$3::jsonb)`,
      [ticket.id, current.token, JSON.stringify({ subject, category, priority: requested, source: "help_center", page })],
    );
    await applySlaDeadlines(db, ticket.id, requested);
    const alert = await queueStaffAlert(db, ticket.id, "staff_new_ticket");
    pendingPushes.push(...alert.pushes);
    await db.query("COMMIT");
    for (const job of pendingPushes) {
      void deliverWebPushToUser(getPool(), job.userId, {
        title: job.title,
        body: job.body,
        url: job.url,
        tag: job.tag,
      }).catch(() => null);
    }
    return { ok: true, id: ticket.id, ticketNumber: ticket.ticket_number };
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

/** Knowledge-base performance over a window, from recorded activity only. */
export async function helpAnalytics(days = 30) {
  const window = Math.min(Math.max(Number(days) || 30, 1), 365);
  const db = getPool();
  const [totals, topArticles, searches, noResults, feedback, outdated] = await Promise.all([
    db.query(
      `SELECT
         (SELECT coalesce(sum(views),0)::int FROM private.support_kb_view_daily WHERE day >= current_date - $1::int) article_views,
         (SELECT count(*)::int FROM private.support_kb_searches WHERE created_at >= now() - make_interval(days => $1::int)) searches,
         (SELECT count(*)::int FROM private.support_kb_searches WHERE results = 0 AND created_at >= now() - make_interval(days => $1::int)) no_result_searches,
         (SELECT count(*)::int FROM private.support_kb_feedback WHERE updated_at >= now() - make_interval(days => $1::int)) feedback_total,
         (SELECT count(*)::int FROM private.support_kb_feedback WHERE helpful AND updated_at >= now() - make_interval(days => $1::int)) feedback_helpful,
         (SELECT count(*)::int FROM private.support_kb_articles WHERE status='published') published_articles,
         (SELECT count(*)::int FROM private.support_kb_articles WHERE status='draft') draft_articles,
         (SELECT count(*)::int FROM private.support_kb_articles WHERE status='in_review') in_review_articles`,
      [window],
    ),
    db.query(
      `SELECT a.id::text, a.slug, a.title, coalesce(sum(v.views),0)::int views,
              a.helpful_count, a.unhelpful_count
         FROM private.support_kb_articles a
         LEFT JOIN private.support_kb_view_daily v ON v.article_id=a.id AND v.day >= current_date - $1::int
        WHERE a.status='published'
        GROUP BY a.id ORDER BY views DESC, a.title LIMIT 10`,
      [window],
    ),
    db.query(
      `SELECT normalized term, count(*)::int searches,
              count(*) FILTER (WHERE results = 0)::int empty
         FROM private.support_kb_searches
        WHERE created_at >= now() - make_interval(days => $1::int)
        GROUP BY normalized ORDER BY searches DESC, term LIMIT 12`,
      [window],
    ),
    db.query(
      `SELECT query, count(*)::int n, max(created_at) last_seen
         FROM private.support_kb_searches
        WHERE results = 0 AND created_at >= now() - make_interval(days => $1::int)
        GROUP BY query ORDER BY n DESC, last_seen DESC LIMIT 12`,
      [window],
    ),
    db.query(
      `SELECT a.slug, a.title, a.helpful_count, a.unhelpful_count,
              round(100.0 * a.helpful_count / greatest(a.helpful_count + a.unhelpful_count, 1))::int helpful_rate
         FROM private.support_kb_articles a
        WHERE a.status='published' AND (a.helpful_count + a.unhelpful_count) > 0
        ORDER BY helpful_rate ASC, a.unhelpful_count DESC LIMIT 8`,
      [],
    ),
    db.query(
      `SELECT a.slug, a.title, a.updated_at, a.review_due_at, a.status
         FROM private.support_kb_articles a
        WHERE a.status IN ('published','in_review')
          AND (a.review_due_at IS NOT NULL AND a.review_due_at < now()
               OR a.review_due_at IS NULL AND a.updated_at < now() - interval '180 days')
        ORDER BY coalesce(a.review_due_at, a.updated_at) ASC LIMIT 10`,
      [],
    ),
  ]);
  const t = totals.rows[0] || {};
  return {
    window_days: window,
    metrics: {
      article_views: Number(t.article_views) || 0,
      searches: Number(t.searches) || 0,
      no_result_searches: Number(t.no_result_searches) || 0,
      feedback_total: Number(t.feedback_total) || 0,
      feedback_helpful: Number(t.feedback_helpful) || 0,
      feedback_helpful_rate:
        Number(t.feedback_total) > 0 ? Math.round((Number(t.feedback_helpful) / Number(t.feedback_total)) * 100) : null,
      published_articles: Number(t.published_articles) || 0,
      draft_articles: Number(t.draft_articles) || 0,
      in_review_articles: Number(t.in_review_articles) || 0,
    },
    top_articles: topArticles.rows,
    top_searches: searches.rows,
    empty_searches: noResults.rows,
    least_helpful: feedback.rows,
    outdated: outdated.rows,
  };
}
