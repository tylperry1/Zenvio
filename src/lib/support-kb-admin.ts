import type { NextRequest } from "next/server";
import { adminSession } from "./admin";
import { getPool } from "./db";
import { helpAnalytics } from "./help/service";
import { ApiError, sameOrigin, string, uuid } from "./server";
import { agentCapabilities, requireCap } from "./support-ops";
import type { SupportCapability } from "./support-options";

/**
 * Help Center knowledge-base administration.
 *
 * Everything here is additive over the existing support knowledge base:
 * articles gain an editorial lifecycle (draft → in review → published →
 * archived), revisions are append-only, and archiving replaces deletion.
 * `published` is derived from `status` by a database trigger, so only `status`
 * is ever written.
 */

type Q = { query: (sql: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }> };
type DB = Q & { release?: () => void };

export const KB_ICONS = [
  "arrow",
  "calendar",
  "grid",
  "clock",
  "users",
  "settings",
  "plus",
  "check",
  "link",
  "chevron",
  "video",
  "globe",
  "search",
  "logout",
  "mail",
  "more",
  "leaf",
  "shield",
  "close",
  "download",
  "menu",
  "spark",
  "home",
  "file",
  "layers",
  "bell",
  "card",
  "bag",
  "team",
  "contact",
  "plug",
  "external",
  "message",
  "send",
  "share",
  "nfc",
  "qr",
  "sparkles",
  "briefcase",
  "paperclip",
  "feedback",
  "image",
  "upload",
  "edit",
  "eye",
  "alert",
  "truck",
  "refresh",
  "sun",
  "moon",
  "monitor",
] as const;

const STATUSES = ["draft", "in_review", "published", "archived"] as const;
const KINDS = ["article", "faq", "announcement"] as const;
const AUDIENCES = ["internal", "customer", "both"] as const;
const CATEGORY_AUDIENCES = ["customer", "internal", "both"] as const;
const MAX_FEATURED = 6;

type Status = (typeof STATUSES)[number];
type Kind = (typeof KINDS)[number];
type Audience = (typeof AUDIENCES)[number];

/**
 * The shared `body()` helper caps JSON at 16 KB; a reviewed article body may be
 * up to 50,000 characters, so this route reads its own bounded JSON body.
 */
async function readJson(request: NextRequest, maxBytes = 1_000_000): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new ApiError("This request couldn’t be understood. Please refresh and try again.", 415);
  }
  if (Number(request.headers.get("content-length")) > maxBytes) {
    throw new ApiError("This request is too large.", 413);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError("Invalid request.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new ApiError("This request is too large.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error("not an object");
    return parsed as Record<string, unknown>;
  } catch {
    throw new ApiError("Invalid request.");
  }
}

function optionalText(value: unknown, name: string, max: number): string {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw new ApiError(`Please enter a valid ${name}.`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new ApiError(`Please enter a ${name} under ${max} characters.`);
  return trimmed;
}

function requiredText(value: unknown, name: string, max: number, min = 1): string {
  return string(value, name, max, min);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], name: string, fallback?: T): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
  if (fallback !== undefined) return fallback;
  throw new ApiError(`Choose a valid ${name}.`);
}

function integerInRange(value: unknown, name: string, min: number, max: number, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new ApiError(`Enter a ${name} between ${min} and ${max}.`);
  }
  return parsed;
}

function keywordList(value: unknown): string[] {
  let words: unknown[] = [];
  if (value === undefined || value === null || value === "") words = [];
  else if (Array.isArray(value)) words = value;
  else if (typeof value === "string") words = value.split(",");
  else throw new ApiError("Keywords must be a list of short words.");
  const cleaned: string[] = [];
  for (const word of words) {
    if (typeof word !== "string") throw new ApiError("Keywords must be a list of short words.");
    const normalized = word.trim().toLowerCase().replace(/\s+/g, " ");
    if (!normalized) continue;
    if (normalized.length > 40) throw new ApiError("Each keyword must be under 40 characters.");
    if (!cleaned.includes(normalized)) cleaned.push(normalized);
  }
  if (cleaned.length > 12) throw new ApiError("Use at most 12 keywords.");
  return cleaned;
}

function safeMediaUrl(value: unknown): string {
  const raw = optionalText(value, "video URL", 300);
  if (!raw) return "";
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  throw new ApiError("Use an https address or a path that starts with /.");
}

function reviewDate(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value)) {
    throw new ApiError("Choose a valid review date.");
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new ApiError("Choose a valid review date.");
  if (date.getTime() > Date.now() + 5 * 365 * 864e5) throw new ApiError("Choose a review date within five years.");
  return date.toISOString();
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 140);
}

async function authorize(permission: "kb_manage" | "analytics") {
  const current = await adminSession("support");
  const db = getPool();
  const caps = await agentCapabilities(db, current.token, current.access);
  if (permission === "analytics") {
    // Analytics can be reviewed by a knowledge-base editor or an analyst.
    if (!caps.includes("kb_manage") && !caps.includes("analytics")) {
      throw new ApiError("Support analytics is limited to authorized administrators.", 403);
    }
  } else {
    requireCap(caps, "kb_manage");
  }
  return { current, caps: caps as SupportCapability[], db };
}

async function audit(db: Q, actor: string, action: string, details: Record<string, unknown>) {
  await db.query("INSERT INTO private.operation_log(actor_id,action,details) VALUES($1,$2,$3::jsonb)", [
    actor,
    action,
    JSON.stringify(details),
  ]);
}

async function categoriesWithCounts(db: Q) {
  const { rows } = await db.query(
    `SELECT c.id::text, c.name, c.slug, coalesce(c.description,'') description, coalesce(c.icon,'file') icon,
            c.audience, c.sort_order, c.updated_at,
            count(a.id)::int articles,
            count(a.id) FILTER (WHERE a.status='published')::int published,
            count(a.id) FILTER (WHERE a.status='draft')::int drafts,
            count(a.id) FILTER (WHERE a.status='in_review')::int in_review
       FROM private.support_kb_categories c
       LEFT JOIN private.support_kb_articles a ON a.category_id=c.id
      GROUP BY c.id
      ORDER BY c.sort_order, c.name`,
  );
  return rows;
}

const ARTICLE_COLUMNS = `a.id::text, a.title, a.slug, coalesce(a.description,'') description,
  coalesce(a.keywords,'{}') keywords, a.audience, a.status, a.kind, a.featured, a.sort_order, a.version,
  a.updated_at, a.published_at, a.created_at, a.helpful_count, a.unhelpful_count, a.review_due_at,
  coalesce(a.video_url,'') video_url, c.id::text category_id, c.name category_name, c.slug category_slug`;

export async function kbAdminGet(request: NextRequest) {
  const requestedView = request.nextUrl.searchParams.get("view") || "list";
  const { current, db } = await authorize(
    requestedView === "analytics" ? "analytics" : "kb_manage",
  );

  if (requestedView === "article") {
    const id = uuid(request.nextUrl.searchParams.get("id"));
    const article = (
      await db.query(
        `SELECT ${ARTICLE_COLUMNS}, a.body
           FROM private.support_kb_articles a
           LEFT JOIN private.support_kb_categories c ON c.id=a.category_id
          WHERE a.id=$1`,
        [id],
      )
    ).rows[0];
    if (!article) throw new ApiError("Article not found.", 404);
    const [versions, feedback, views] = await Promise.all([
      db.query(
        `SELECT v.version, v.title, v.created_at, coalesce(u.name, u.email, 'Zenvio team') editor
           FROM private.support_kb_versions v
           LEFT JOIN public."user" u ON u.id=v.editor_id
          WHERE v.article_id=$1 ORDER BY v.version DESC LIMIT 10`,
        [id],
      ),
      db.query(
        `SELECT f.id::text, f.helpful, coalesce(f.reason,'') reason, coalesce(f.comment,'') comment,
                f.created_at, f.updated_at
           FROM private.support_kb_feedback f
          WHERE f.article_id=$1 ORDER BY f.updated_at DESC LIMIT 20`,
        [id],
      ),
      db.query(
        `SELECT day, sum(views)::int views
           FROM private.support_kb_view_daily
          WHERE article_id=$1 AND day >= current_date - 30
          GROUP BY day ORDER BY day`,
        [id],
      ),
    ]);
    return {
      article,
      versions: versions.rows,
      feedback: feedback.rows,
      views: views.rows,
      categories: await categoriesWithCounts(db),
      icons: KB_ICONS,
      me: current.token,
    };
  }

  if (requestedView === "categories") {
    return { categories: await categoriesWithCounts(db), icons: KB_ICONS };
  }

  if (requestedView === "analytics") {
    const days = integerInRange(request.nextUrl.searchParams.get("days"), "window", 1, 365, 30);
    const [analytics, recentFeedback, lowRated] = await Promise.all([
      helpAnalytics(days),
      db.query(
        `SELECT f.id::text, f.helpful, coalesce(f.reason,'') reason, coalesce(f.comment,'') comment,
                f.created_at, a.slug, a.title
           FROM private.support_kb_feedback f
           JOIN private.support_kb_articles a ON a.id=f.article_id
          ORDER BY f.updated_at DESC LIMIT 25`,
      ),
      db.query(
        `SELECT a.slug, a.title, a.helpful_count, a.unhelpful_count,
                round(100.0 * a.helpful_count / greatest(a.helpful_count + a.unhelpful_count, 1))::int helpful_rate
           FROM private.support_kb_articles a
          WHERE (a.helpful_count + a.unhelpful_count) > 0 AND a.status <> 'archived'
          ORDER BY helpful_rate ASC, a.unhelpful_count DESC LIMIT 10`,
      ),
    ]);
    return {
      ...analytics,
      recent_feedback: recentFeedback.rows,
      low_rated: lowRated.rows,
      categories: await categoriesWithCounts(db),
    };
  }

  if (requestedView === "outdated") {
    const [stale, lowRated] = await Promise.all([
      db.query(
        `SELECT a.id::text, a.slug, a.title, a.status, a.updated_at, a.review_due_at,
                case when a.review_due_at is not null and a.review_due_at < now()
                     then 'review overdue' else 'no review in 180 days' end reason
           FROM private.support_kb_articles a
          WHERE a.status IN ('published','in_review')
            AND (a.review_due_at IS NOT NULL AND a.review_due_at < now()
                 OR a.review_due_at IS NULL AND a.updated_at < now() - interval '180 days')
          ORDER BY coalesce(a.review_due_at, a.updated_at) ASC LIMIT 25`,
      ),
      db.query(
        `SELECT a.id::text, a.slug, a.title, a.helpful_count, a.unhelpful_count, 'readers found it unhelpful' reason
           FROM private.support_kb_articles a
          WHERE a.status='published' AND (a.helpful_count + a.unhelpful_count) >= 3
            AND (a.helpful_count::numeric / (a.helpful_count + a.unhelpful_count)) < 0.6
          ORDER BY a.unhelpful_count DESC LIMIT 15`,
      ),
    ]);
    return { stale: stale.rows, low_rated: lowRated.rows };
  }

  // Default: the article list.
  const q = optionalText(request.nextUrl.searchParams.get("q"), "search", 100);
  const status = request.nextUrl.searchParams.get("status") || "";
  const kind = request.nextUrl.searchParams.get("kind") || "";
  const category = request.nextUrl.searchParams.get("category") || "";
  if (status && !(STATUSES as readonly string[]).includes(status)) throw new ApiError("Invalid status filter.");
  if (kind && !(KINDS as readonly string[]).includes(kind)) throw new ApiError("Invalid kind filter.");
  if (category && !/^[a-z0-9-]{1,80}$/.test(category)) throw new ApiError("Invalid category filter.");
  const { rows } = await db.query(
    `SELECT ${ARTICLE_COLUMNS},
            coalesce((SELECT sum(v.views)::int FROM private.support_kb_view_daily v WHERE v.article_id=a.id),0) views
       FROM private.support_kb_articles a
       LEFT JOIN private.support_kb_categories c ON c.id=a.category_id
      WHERE ($1='' OR a.status=$1)
        AND ($2='' OR a.kind=$2)
        AND ($3='' OR c.slug=$3)
        AND ($4='' OR a.title ILIKE '%'||$4||'%' OR a.body ILIKE '%'||$4||'%'
             OR coalesce(a.description,'') ILIKE '%'||$4||'%'
             OR EXISTS (SELECT 1 FROM unnest(a.keywords) k WHERE k ILIKE '%'||$4||'%'))
      ORDER BY CASE a.status WHEN 'in_review' THEN 0 WHEN 'draft' THEN 1 WHEN 'published' THEN 2 ELSE 3 END,
               coalesce(c.sort_order, 999), a.sort_order, a.updated_at DESC`,
    [status, kind, category, q],
  );
  return {
    articles: rows,
    categories: await categoriesWithCounts(db),
    icons: KB_ICONS,
    filters: { q, status, kind, category },
    me: current.token,
  };
}

async function uniqueSlug(db: Q, base: string) {
  const seed = base || "article";
  for (let index = 1; index <= 50; index++) {
    const candidate = index === 1 ? seed : `${seed}-${index}`.slice(0, 160);
    const taken = await db.query("SELECT 1 FROM private.support_kb_articles WHERE slug=$1", [candidate]);
    if (!taken.rowCount) return candidate;
  }
  throw new ApiError("Could not create a unique article URL. Change the title.", 409);
}

async function categoryIdFor(db: Q, slug: string) {
  const row = (
    await db.query("SELECT id::text FROM private.support_kb_categories WHERE slug=$1", [slug])
  ).rows[0];
  if (!row) throw new ApiError("Choose an existing category.", 400);
  return row.id as string;
}

/** Only published articles count toward the featured limit; drafts may set the flag. */
async function assertFeaturedCapacity(db: Q, id: string | null, status: Status, featured: boolean) {
  if (!featured || status !== "published") return;
  const { rows } = await db.query(
    `SELECT count(*)::int n FROM private.support_kb_articles
      WHERE featured AND status='published' AND ($1::uuid IS NULL OR id<>$1::uuid)`,
    [id],
  );
  if ((rows[0]?.n || 0) >= MAX_FEATURED) {
    throw new ApiError(`The Help Center shows at most ${MAX_FEATURED} featured articles. Unfeature one first.`, 409);
  }
}

export async function kbAdminPost(request: NextRequest) {
  sameOrigin(request);
  const { current, db } = await authorize("kb_manage");
  const input = await readJson(request);
  const action = String(input.action || "");
  const client = await getPool().connect();

  try {
    await client.query("BEGIN");

    if (action === "save-article") {
      const title = requiredText(input.title, "title", 160);
      const description = optionalText(input.description, "description", 320);
      const bodyText = requiredText(input.body, "article body", 50000, 1);
      const categorySlug = requiredText(input.category, "category", 80);
      const categoryId = await categoryIdFor(client, categorySlug);
      const audience = oneOf<Audience>(input.audience, AUDIENCES, "audience", "customer");
      const kind = oneOf<Kind>(input.kind, KINDS, "article type", "article");
      const status = oneOf<Status>(input.status, STATUSES, "status", "draft");
      if (input.featured !== undefined && typeof input.featured !== "boolean") {
        throw new ApiError("Featured must be true or false.");
      }
      const featured = input.featured === true;
      const sortOrder = integerInRange(input.sort_order, "sort order", 0, 10000, 0);
      const keywords = keywordList(input.keywords);
      const videoUrl = safeMediaUrl(input.video_url);
      const reviewDueAt = reviewDate(input.review_due_at);
      if (status === "published" && !description) {
        throw new ApiError("Add a short description before publishing — it appears in search results.", 400);
      }
      await assertFeaturedCapacity(client, input.id ? uuid(input.id) : null, status, featured);
      const id = input.id ? uuid(input.id) : null;

      if (id) {
        const prior = (
          await client.query(
            "SELECT id, slug, version, status, title FROM private.support_kb_articles WHERE id=$1 FOR UPDATE",
            [id],
          )
        ).rows[0];
        if (!prior) throw new ApiError("Article not found.", 404);
        const version = Number(prior.version) + 1;
        await client.query(
          `UPDATE private.support_kb_articles
              SET title=$2, description=$3, body=$4, category_id=$5, audience=$6, kind=$7, status=$8,
                  featured=$9, sort_order=$10, keywords=$11::text[], video_url=$12, review_due_at=$13,
                  version=$14, updated_by=$15, updated_at=now(),
                  published_at=CASE WHEN $8='published' THEN coalesce(published_at, now()) ELSE published_at END
            WHERE id=$1`,
          [
            id,
            title,
            description,
            bodyText,
            categoryId,
            audience,
            kind,
            status,
            featured,
            sortOrder,
            keywords,
            videoUrl,
            reviewDueAt,
            version,
            current.token,
          ],
        );
        await client.query(
          "INSERT INTO private.support_kb_versions(article_id,version,title,body,editor_id) VALUES($1,$2,$3,$4,$5)",
          [id, version, title, bodyText, current.token],
        );
        await audit(client, current.token, "help_kb_article_saved", {
          article: id,
          slug: prior.slug,
          title,
          status,
          version,
          previous_status: prior.status,
        });
        await client.query("COMMIT");
        return { ok: true, id, version, slug: prior.slug };
      }

      // Serialize slug creation so two editors cannot race to the same URL.
      const base = slugify(title) || "article";
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["help-kb-slug:" + base]);
      const slug = await uniqueSlug(client, base);
      let created;
      try {
        created = await client.query(
          `INSERT INTO private.support_kb_articles
             (title, slug, description, body, category_id, audience, kind, status, featured, sort_order,
              keywords, video_url, review_due_at, author_id, updated_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::text[],$12,$13,$14,$14)
           RETURNING id, version`,
          [
            title,
            slug,
            description,
            bodyText,
            categoryId,
            audience,
            kind,
            status,
            featured,
            sortOrder,
            keywords,
            videoUrl,
            reviewDueAt,
            current.token,
          ],
        );
      } catch (insertError) {
        if ((insertError as { code?: string }).code === "23505") {
          throw new ApiError("That article URL is already in use. Change the title and save again.", 409);
        }
        throw insertError;
      }
      const newId = created.rows[0].id as string;
      const version = Number(created.rows[0].version) || 1;
      await client.query(
        "INSERT INTO private.support_kb_versions(article_id,version,title,body,editor_id) VALUES($1,$2,$3,$4,$5)",
        [newId, version, title, bodyText, current.token],
      );
      await audit(client, current.token, "help_kb_article_created", {
        article: newId,
        slug,
        title,
        status,
      });
      await client.query("COMMIT");
      return { ok: true, id: newId, version, slug };
    }

    if (action === "set-article-status") {
      // Row-level publish/unpublish without resubmitting the body.
      const id = uuid(input.id);
      const status = oneOf<Status>(input.status, STATUSES, "status");
      const prior = (
        await client.query(
          `SELECT slug, title, description, category_id, featured FROM private.support_kb_articles
            WHERE id=$1 FOR UPDATE`,
          [id],
        )
      ).rows[0];
      if (!prior) throw new ApiError("Article not found.", 404);
      if (status === "published" && (!prior.category_id || !String(prior.description || "").trim())) {
        throw new ApiError("Add a category and a short description before publishing.", 400);
      }
      await assertFeaturedCapacity(client, id, status, prior.featured === true);
      await client.query(
        `UPDATE private.support_kb_articles
            SET status=$2, updated_by=$3, updated_at=now(),
                published_at=CASE WHEN $2='published' THEN coalesce(published_at, now()) ELSE published_at END
          WHERE id=$1`,
        [id, status, current.token],
      );
      await audit(client, current.token, "help_kb_article_status", {
        article: id,
        slug: prior.slug,
        title: prior.title,
        status,
      });
      await client.query("COMMIT");
      return { ok: true, status };
    }

    if (action === "archive-article" || action === "restore-article") {
      const id = uuid(input.id);
      const nextStatus: Status = action === "archive-article" ? "archived" : "draft";
      const updated = await client.query(
        `UPDATE private.support_kb_articles
            SET status=$2, featured=CASE WHEN $2='archived' THEN false ELSE featured END,
                review_due_at=CASE WHEN $2='draft' THEN NULL ELSE review_due_at END,
                updated_at=now(), updated_by=$3
          WHERE id=$1
          RETURNING slug, title`,
        [id, nextStatus, current.token],
      );
      if (!updated.rowCount) throw new ApiError("Article not found.", 404);
      await audit(client, current.token, action === "archive-article" ? "help_kb_article_archived" : "help_kb_article_restored", {
        article: id,
        slug: updated.rows[0].slug,
        title: updated.rows[0].title,
        status: nextStatus,
      });
      await client.query("COMMIT");
      return { ok: true, status: nextStatus };
    }

    if (action === "feature-article") {
      const id = uuid(input.id);
      const prior = (
        await client.query("SELECT featured, status, slug, title FROM private.support_kb_articles WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      if (!prior) throw new ApiError("Article not found.", 404);
      if (input.featured !== undefined && typeof input.featured !== "boolean") {
        throw new ApiError("Featured must be true or false.");
      }
      const next = input.featured === undefined ? !prior.featured : input.featured === true;
      await assertFeaturedCapacity(client, id, prior.status as Status, next);
      await client.query("UPDATE private.support_kb_articles SET featured=$2, updated_at=now(), updated_by=$3 WHERE id=$1", [
        id,
        next,
        current.token,
      ]);
      await audit(client, current.token, "help_kb_article_featured", {
        article: id,
        slug: prior.slug,
        title: prior.title,
        featured: next,
      });
      await client.query("COMMIT");
      return { ok: true, featured: next };
    }

    if (action === "reorder") {
      if (Array.isArray(input.order)) {
        if (input.order.length > 200) throw new ApiError("Too many rows to reorder at once.");
        for (const entry of input.order) {
          if (!entry || typeof entry !== "object") throw new ApiError("Invalid reorder request.");
          const row = entry as Record<string, unknown>;
          const id = uuid(row.id);
          const sortOrder = integerInRange(row.sort_order, "sort order", 0, 10000, 0);
          await client.query("UPDATE private.support_kb_articles SET sort_order=$2, updated_at=now() WHERE id=$1", [
            id,
            sortOrder,
          ]);
        }
        await audit(client, current.token, "help_kb_articles_reordered", { rows: input.order.length });
        await client.query("COMMIT");
        return { ok: true };
      }
      const id = uuid(input.id);
      const direction = oneOf(input.direction, ["up", "down"] as const, "direction");
      const row = (
        await client.query(
          "SELECT id, sort_order, category_id::text, title FROM private.support_kb_articles WHERE id=$1 FOR UPDATE",
          [id],
        )
      ).rows[0];
      if (!row) throw new ApiError("Article not found.", 404);
      const neighbor = (
        await client.query(
          `SELECT id, sort_order FROM private.support_kb_articles
            WHERE coalesce(category_id::text,'')=coalesce($1,'')
              AND (($2='up'
                    AND (sort_order < $3 OR (sort_order=$3 AND title < $4)))
                   OR ($2='down'
                    AND (sort_order > $3 OR (sort_order=$3 AND title > $4))))
            ORDER BY CASE WHEN $2='up' THEN sort_order END DESC,
                     CASE WHEN $2='down' THEN sort_order END ASC,
                     CASE WHEN $2='up' THEN title END DESC,
                     CASE WHEN $2='down' THEN title END ASC
            LIMIT 1`,
          [row.category_id, direction, row.sort_order, row.title],
        )
      ).rows[0];
      if (!neighbor) {
        await client.query("COMMIT");
        return { ok: true, moved: false };
      }
      const targetSort = Number(neighbor.sort_order);
      const ownSort = Number(row.sort_order);
      const nextOwn = targetSort === ownSort ? targetSort + (direction === "up" ? -1 : 1) : targetSort;
      const nextNeighbor = targetSort === ownSort ? ownSort : ownSort;
      await client.query("UPDATE private.support_kb_articles SET sort_order=$2, updated_at=now() WHERE id=$1", [
        neighbor.id,
        Math.max(0, nextNeighbor),
      ]);
      await client.query("UPDATE private.support_kb_articles SET sort_order=$2, updated_at=now() WHERE id=$1", [
        id,
        Math.max(0, nextOwn),
      ]);
      await audit(client, current.token, "help_kb_articles_reordered", { article: id, direction });
      await client.query("COMMIT");
      return { ok: true, moved: true };
    }

    if (action === "save-category") {
      const name = requiredText(input.name, "category name", 80);
      const description = optionalText(input.description, "description", 400);
      const icon = oneOf(input.icon, KB_ICONS, "icon", "file");
      const audience = oneOf(input.audience, CATEGORY_AUDIENCES, "audience", "customer");
      const sortOrder = integerInRange(input.sort_order, "sort order", 0, 10000, 0);
      if (input.id) {
        const id = uuid(input.id);
        const updated = await client.query(
          `UPDATE private.support_kb_categories
              SET name=$2, description=$3, icon=$4, audience=$5, sort_order=$6, updated_at=now()
            WHERE id=$1 RETURNING slug`,
          [id, name, description, icon, audience, sortOrder],
        );
        if (!updated.rowCount) throw new ApiError("Category not found.", 404);
        await audit(client, current.token, "help_kb_category_saved", {
          category: id,
          slug: updated.rows[0].slug,
          name,
        });
        await client.query("COMMIT");
        return { ok: true, id, slug: updated.rows[0].slug };
      }
      const base = slugify(name) || "category";
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["help-kb-category:" + base]);
      let slug = base;
      for (let index = 1; index <= 50; index++) {
        const candidate = index === 1 ? base : `${base}-${index}`;
        const taken = await client.query("SELECT 1 FROM private.support_kb_categories WHERE slug=$1", [candidate]);
        if (!taken.rowCount) {
          slug = candidate;
          break;
        }
        if (index === 50) throw new ApiError("A category with that name already exists.", 409);
      }
      const created = await client.query(
        `INSERT INTO private.support_kb_categories(name, slug, description, icon, audience, sort_order)
         VALUES($1,$2,$3,$4,$5,$6) RETURNING id::text`,
        [name, slug, description, icon, audience, sortOrder],
      );
      await audit(client, current.token, "help_kb_category_created", {
        category: created.rows[0].id,
        slug,
        name,
      });
      await client.query("COMMIT");
      return { ok: true, id: created.rows[0].id, slug };
    }

    if (action === "reorder-category") {
      const id = uuid(input.id);
      const direction = oneOf(input.direction, ["up", "down"] as const, "direction");
      const row = (
        await client.query("SELECT id, sort_order, name FROM private.support_kb_categories WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      if (!row) throw new ApiError("Category not found.", 404);
      const neighbor = (
        await client.query(
          `SELECT id, sort_order FROM private.support_kb_categories
            WHERE (($2='up' AND (sort_order < $3 OR (sort_order=$3 AND name < $4)))
                OR ($2='down' AND (sort_order > $3 OR (sort_order=$3 AND name > $4))))
            ORDER BY CASE WHEN $2='up' THEN sort_order END DESC,
                     CASE WHEN $2='down' THEN sort_order END ASC,
                     CASE WHEN $2='up' THEN name END DESC,
                     CASE WHEN $2='down' THEN name END ASC
            LIMIT 1`,
          [row.id, direction, row.sort_order, row.name],
        )
      ).rows[0];
      if (!neighbor) {
        await client.query("COMMIT");
        return { ok: true, moved: false };
      }
      const targetSort = Number(neighbor.sort_order);
      const ownSort = Number(row.sort_order);
      const nextOwn = targetSort === ownSort ? Math.max(0, targetSort + (direction === "up" ? -1 : 1)) : targetSort;
      await client.query("UPDATE private.support_kb_categories SET sort_order=$2, updated_at=now() WHERE id=$1", [
        neighbor.id,
        ownSort,
      ]);
      await client.query("UPDATE private.support_kb_categories SET sort_order=$2, updated_at=now() WHERE id=$1", [
        id,
        nextOwn,
      ]);
      await audit(client, current.token, "help_kb_category_reordered", { category: id, direction });
      await client.query("COMMIT");
      return { ok: true, moved: true };
    }

    if (action === "restore-version") {
      const id = uuid(input.id);
      const version = integerInRange(input.version, "version", 1, 100000, 1);
      const article = (
        await client.query("SELECT id, version, slug, title FROM private.support_kb_articles WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      if (!article) throw new ApiError("Article not found.", 404);
      const prior = (
        await client.query("SELECT title, body FROM private.support_kb_versions WHERE article_id=$1 AND version=$2", [
          id,
          version,
        ])
      ).rows[0];
      if (!prior) throw new ApiError("That revision does not exist for this article.", 404);
      const nextVersion = Number(article.version) + 1;
      // A restore is a new revision and always returns to draft for review.
      await client.query(
        `UPDATE private.support_kb_articles
            SET title=$2, body=$3, version=$4, status='draft', updated_by=$5, updated_at=now()
          WHERE id=$1`,
        [id, prior.title, prior.body, nextVersion, current.token],
      );
      await client.query(
        "INSERT INTO private.support_kb_versions(article_id,version,title,body,editor_id) VALUES($1,$2,$3,$4,$5)",
        [id, nextVersion, prior.title, prior.body, current.token],
      );
      await audit(client, current.token, "help_kb_version_restored", {
        article: id,
        slug: article.slug,
        restored_version: version,
        version: nextVersion,
      });
      await client.query("COMMIT");
      return { ok: true, id, version: nextVersion, status: "draft" };
    }

    if (action === "schedule-review") {
      const id = uuid(input.id);
      const days = integerInRange(input.days, "review interval", 30, 730, 90);
      const updated = await client.query(
        `UPDATE private.support_kb_articles
            SET review_due_at = now() + make_interval(days => $2), updated_at=now(), updated_by=$3
          WHERE id=$1 RETURNING slug`,
        [id, days, current.token],
      );
      if (!updated.rowCount) throw new ApiError("Article not found.", 404);
      await audit(client, current.token, "help_kb_review_scheduled", { article: id, days });
      await client.query("COMMIT");
      return { ok: true, days };
    }

    if (action === "acknowledge-feedback") {
      const id = uuid(input.id);
      const note = optionalText(input.note, "note", 500);
      // There is no column for feedback workflow state; the acknowledgement is
      // recorded in the audit log so reviewers have a trail.
      const exists = await client.query("SELECT 1 FROM private.support_kb_feedback WHERE id=$1", [id]);
      if (!exists.rowCount) throw new ApiError("Feedback not found.", 404);
      await audit(client, current.token, "help_kb_feedback_acknowledged", { feedback: id, note });
      await client.query("COMMIT");
      return { ok: true };
    }

    throw new ApiError("Unknown knowledge-base action.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
