"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  EmptyState,
  Field,
  FormActions,
  Kpi,
  Notice,
  Panel,
  Skeleton,
  formatDate,
  relativeTime,
  type Tone,
} from "@/components/ds";
import { MarkdownView } from "@/components/help/markdown-view";
import { Icon } from "@/components/icons";

/**
 * Help Center knowledge-base administration.
 *
 * Mounted inside the Support Operations Center. Article bodies are previewed
 * with the same Markdown renderer the public Help Center uses, so what an
 * editor approves is what readers see. Nothing is published without an explicit
 * Save/Publish action, and archived articles are retained for recovery.
 */

type SubTab = "articles" | "editor" | "categories" | "insights";

type Category = {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  audience: string;
  sort_order: number;
  updated_at: string;
  articles: number;
  published: number;
  drafts: number;
  in_review: number;
};

type ArticleRow = {
  id: string;
  title: string;
  slug: string;
  description: string;
  keywords: string[];
  audience: string;
  status: string;
  kind: string;
  featured: boolean;
  sort_order: number;
  version: number;
  updated_at: string;
  published_at: string | null;
  created_at: string;
  helpful_count: number;
  unhelpful_count: number;
  review_due_at: string | null;
  video_url: string;
  category_id: string | null;
  category_name: string | null;
  category_slug: string | null;
  views: number;
};

type Version = { version: number; title: string; created_at: string; editor: string };
type Feedback = {
  id: string;
  helpful: boolean;
  reason: string;
  comment: string;
  created_at: string;
  updated_at: string;
};
type ArticleDetail = {
  article: ArticleRow & { body: string };
  versions: Version[];
  feedback: Feedback[];
  views: { day: string; views: number }[];
  categories: Category[];
};

type Analytics = {
  window_days: number;
  metrics: {
    article_views: number;
    searches: number;
    no_result_searches: number;
    feedback_total: number;
    feedback_helpful_rate: number | null;
    published_articles: number;
    draft_articles: number;
    in_review_articles: number;
  };
  top_articles: { id: string; slug: string; title: string; views: number; helpful_count: number; unhelpful_count: number }[];
  top_searches: { term: string; searches: number; empty: number }[];
  empty_searches: { query: string; n: number; last_seen: string }[];
  least_helpful: { slug: string; title: string; helpful_count: number; unhelpful_count: number; helpful_rate: number }[];
  outdated: { slug: string; title: string; updated_at: string; review_due_at: string | null; status: string }[];
  recent_feedback: {
    id: string;
    helpful: boolean;
    reason: string;
    comment: string;
    created_at: string;
    slug: string;
    title: string;
  }[];
  low_rated: { slug: string; title: string; helpful_count: number; unhelpful_count: number; helpful_rate: number }[];
};

type FormState = {
  id: string;
  title: string;
  slug: string;
  description: string;
  body: string;
  category: string;
  audience: string;
  kind: string;
  status: string;
  featured: boolean;
  sort_order: string;
  keywords: string;
  video_url: string;
  review_due_at: string;
};

type CategoryForm = {
  id: string;
  name: string;
  description: string;
  icon: string;
  sort_order: string;
  audience: string;
};

/** Mirrors the server's allow-list; the API validates independently. */
const ICONS = [
  "arrow", "calendar", "grid", "clock", "users", "settings", "plus", "check", "link", "chevron",
  "video", "globe", "search", "logout", "mail", "more", "leaf", "shield", "close", "download",
  "menu", "spark", "home", "file", "layers", "bell", "card", "bag", "team", "contact", "plug",
  "external", "message", "send", "share", "nfc", "qr", "sparkles", "briefcase", "paperclip",
  "feedback", "image", "upload", "edit", "eye", "alert", "truck", "refresh", "sun", "moon", "monitor",
];

const STATUS_TONE: Record<string, Tone> = {
  draft: "neutral",
  in_review: "warning",
  published: "success",
  archived: "neutral",
};

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  in_review: "In review",
  published: "Published",
  archived: "Archived",
};

const KIND_LABEL: Record<string, string> = {
  article: "Guide",
  faq: "FAQ",
  announcement: "Announcement",
};

const emptyForm = (category = ""): FormState => ({
  id: "",
  title: "",
  slug: "",
  description: "",
  body: "",
  category,
  audience: "customer",
  kind: "article",
  status: "draft",
  featured: false,
  sort_order: "0",
  keywords: "",
  video_url: "",
  review_due_at: "",
});

const emptyCategory: CategoryForm = {
  id: "",
  name: "",
  description: "",
  icon: "file",
  sort_order: "0",
  audience: "customer",
};

async function jsonFetch(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function dateInput(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function helpfulPercent(helpful: number, unhelpful: number) {
  const total = helpful + unhelpful;
  return total ? `${Math.round((helpful / total) * 100)}%` : "—";
}

export function HelpKbAdmin({ apiBase = "/api/admin/support-ops/kb" }: { apiBase?: string }) {
  const [tab, setTab] = useState<SubTab>("articles");
  const [articles, setArticles] = useState<ArticleRow[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [filters, setFilters] = useState({ q: "", status: "", kind: "", category: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<ArticleDetail | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [preview, setPreview] = useState(false);
  const [categoryForm, setCategoryForm] = useState<CategoryForm>(emptyCategory);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [analyticsDays, setAnalyticsDays] = useState(30);
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);

  const loadList = useCallback(async () => {
    const params = new URLSearchParams({ view: "list" });
    if (filters.q) params.set("q", filters.q);
    if (filters.status) params.set("status", filters.status);
    if (filters.kind) params.set("kind", filters.kind);
    if (filters.category) params.set("category", filters.category);
    const data = await jsonFetch(`${apiBase}?${params}`);
    setArticles(Array.isArray(data.articles) ? data.articles : []);
    setCategories(Array.isArray(data.categories) ? data.categories : []);
  }, [apiBase, filters.q, filters.status, filters.kind, filters.category]);

  useEffect(() => {
    let alive = true;
    setArticles(null);
    setError("");
    const timer = window.setTimeout(
      () => {
        loadList().catch((caught: unknown) => {
          if (alive) setError(caught instanceof Error ? caught.message : "Articles could not be loaded.");
          if (alive) setArticles([]);
        });
      },
      filters.q ? 250 : 0,
    );
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [loadList, filters.q, refreshKey]);

  const loadAnalytics = useCallback(async () => {
    setAnalytics(null);
    setError("");
    try {
      const data = await jsonFetch(`${apiBase}?view=analytics&days=${analyticsDays}`);
      setAnalytics(data as Analytics);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Analytics could not be loaded.");
    }
  }, [apiBase, analyticsDays]);

  useEffect(() => {
    if (tab === "insights") void loadAnalytics();
  }, [tab, loadAnalytics]);

  async function act(payload: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await jsonFetch(apiBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      refresh();
      return data as Record<string, unknown>;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That change could not be saved.");
      throw caught;
    } finally {
      setBusy(false);
    }
  }

  async function openArticle(id: string) {
    setTab("editor");
    setDetail(null);
    setError("");
    setPreview(false);
    try {
      const data = (await jsonFetch(`${apiBase}?view=article&id=${encodeURIComponent(id)}`)) as ArticleDetail;
      setDetail(data);
      setCategories(data.categories);
      setForm({
        id: data.article.id,
        title: data.article.title,
        slug: data.article.slug,
        description: data.article.description,
        body: data.article.body,
        category: data.article.category_slug || "",
        audience: data.article.audience,
        kind: data.article.kind,
        status: data.article.status,
        featured: data.article.featured,
        sort_order: String(data.article.sort_order),
        keywords: (data.article.keywords || []).join(", "),
        video_url: data.article.video_url || "",
        review_due_at: dateInput(data.article.review_due_at),
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That article could not be opened.");
    }
  }

  function startNew() {
    setTab("editor");
    setDetail(null);
    setPreview(false);
    setError("");
    setNotice("");
    setForm(emptyForm(categories.find((category) => category.audience !== "internal")?.slug || categories[0]?.slug || ""));
  }

  async function uploadImage(file: File) {
    if (file.size > 2_000_000) {
      setError("Choose an image under 2 MB.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const params = new URLSearchParams({
        filename: file.name,
        alt: file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 200),
      });
      const response = await fetch(`${apiBase}/media?${params}`, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The image could not be uploaded.");
      const alt = String(data.alt || file.name).replace(/[[\]]/g, "");
      setForm((current) => ({
        ...current,
        body: `${current.body}${current.body.endsWith("\n") ? "" : "\n\n"}![${alt}](${data.url})\n`,
      }));
      setNotice("Screenshot uploaded and inserted at the end of the body.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The image could not be uploaded.");
    } finally {
      setBusy(false);
    }
  }

  async function saveArticle(status: string) {
    const payload = {
      action: "save-article",
      id: form.id || undefined,
      title: form.title,
      description: form.description,
      body: form.body,
      category: form.category,
      audience: form.audience,
      kind: form.kind,
      status,
      featured: form.featured,
      sort_order: Number(form.sort_order) || 0,
      keywords: form.keywords,
      video_url: form.video_url,
      review_due_at: form.review_due_at || null,
    };
    try {
      const data = await act(payload);
      const id = String(data.id || form.id);
      setNotice(
        status === "published"
          ? "Published. It is live in the Help Center now."
          : status === "in_review"
            ? "Saved for review."
            : "Draft saved.",
      );
      setForm((current) => ({ ...current, id, slug: String(data.slug || current.slug) }));
      await openArticle(id);
    } catch {
      /* act() already surfaced the error */
    }
  }

  async function restoreVersion(version: number) {
    if (!form.id) return;
    try {
      await act({ action: "restore-version", id: form.id, version });
      setNotice(`Revision ${version} restored as a new draft. Review it, then publish.`);
      await openArticle(form.id);
    } catch {
      /* surfaced */
    }
  }

  async function saveCategory() {
    try {
      const data = await act({
        action: "save-category",
        id: categoryForm.id || undefined,
        name: categoryForm.name,
        description: categoryForm.description,
        icon: categoryForm.icon,
        sort_order: Number(categoryForm.sort_order) || 0,
        audience: categoryForm.audience,
      });
      setCategoryForm(emptyCategory);
      setNotice(`Category “${categoryForm.name}” saved (${String(data.slug || "")}).`);
      await loadList().catch(() => null);
    } catch {
      /* surfaced */
    }
  }

  async function move(id: string, direction: "up" | "down") {
    try {
      await act({ action: "reorder", id, direction });
    } catch {
      /* surfaced */
    }
  }

  const previewBody = form.body.trim();
  const categoryChoices = useMemo(
    () => categories.filter((category) => category.audience !== "internal" || category.slug === form.category),
    [categories, form.category],
  );

  return (
    <div className="ds-root kb-admin">
      <style>{`
        .kb-admin .kb-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 18px}
        .kb-admin .kb-tabs button{border:1px solid var(--border);background:var(--surface-card);color:var(--text-primary);border-radius:8px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer}
        .kb-admin .kb-tabs button[aria-selected="true"]{background:var(--accent-soft);border-color:var(--action-primary,var(--brand-cobalt));color:var(--action-primary,var(--brand-cobalt))}
        .kb-admin .kb-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:14px 0;border-top:1px solid var(--border)}
        .kb-admin .kb-row:first-child{border-top:0}
        .kb-admin .kb-row-main{flex:1 1 280px;min-width:0}
        .kb-admin .kb-row-main b{display:block;font-size:14px}
        .kb-admin .kb-row-main small{display:block;color:var(--text-secondary);font-size:12px;margin-top:2px}
        .kb-admin .kb-actions{display:flex;flex-wrap:wrap;gap:6px}
        .kb-admin .kb-filters{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin-bottom:6px}
        .kb-admin .kb-filters label{display:grid;gap:4px;font-size:12px;font-weight:600;color:var(--text-secondary)}
        .kb-admin .kb-filters input,.kb-admin .kb-filters select{padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-card);color:var(--text-primary);font:inherit;font-size:13px}
        .kb-admin .kb-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:20px;align-items:start}
        .kb-admin .kb-form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:14px}
        .kb-admin textarea.kb-body{width:100%;min-height:320px;padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--surface-card);color:var(--text-primary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.6;resize:vertical}
        .kb-admin .kb-preview{border:1px solid var(--border);border-radius:12px;padding:18px;background:var(--surface-card);max-height:520px;overflow:auto}
        .kb-admin .kb-preview h2{margin:18px 0 8px;font-size:19px}
        .kb-admin .kb-preview h3{margin:16px 0 6px;font-size:16px}
        .kb-admin .kb-preview p,.kb-admin .kb-preview li{font-size:14px;line-height:1.7;color:var(--text-primary)}
        .kb-admin .kb-preview ul,.kb-admin .kb-preview ol{padding-left:20px;margin:0 0 12px}
        .kb-admin .kb-preview table{width:100%;border-collapse:collapse;margin:0 0 14px;font-size:13px}
        .kb-admin .kb-preview th,.kb-admin .kb-preview td{border:1px solid var(--border);padding:7px 9px;text-align:left}
        .kb-admin .kb-preview .zhc-callout{border:1px solid var(--border);border-left:4px solid var(--brand-cobalt);border-radius:8px;padding:10px 12px;margin:0 0 14px;background:var(--surface-subtle)}
        .kb-admin .kb-list{margin:0;padding:0;list-style:none}
        .kb-admin .kb-list li{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:9px 0;border-top:1px solid var(--border);font-size:13px}
        .kb-admin .kb-list li:first-child{border-top:0}
        .kb-admin .kb-metric{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
        .kb-admin .kb-window{font-size:12px;color:var(--text-secondary);margin:0 0 14px}
        .kb-admin .kb-version{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:8px 0;border-top:1px solid var(--border);font-size:13px}
        .kb-admin .kb-version:first-child{border-top:0}
        .kb-admin .kb-pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--text-secondary)}
      `}</style>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "space-between", alignItems: "flex-end", marginBottom: 16 }}>
        <div>
          <p className="ds-eyebrow" style={{ margin: 0 }}>Help Center</p>
          <h2 style={{ margin: "4px 0 6px", fontSize: 26, letterSpacing: "-0.02em" }}>Knowledge base</h2>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 13.5, maxWidth: "70ch" }}>
            Author the articles customers read. Draft, review, publish and archive — revisions are kept so a published
            article can always be recovered.
          </p>
        </div>
        <div className="kb-actions">
          <a className="ds-btn" href="/help" target="_blank" rel="noreferrer">
            View Help Center
          </a>
          <button className="ds-btn primary" type="button" onClick={startNew}>
            <Icon name="plus" size={14} /> New article
          </button>
        </div>
      </div>

      {error ? <Notice tone="danger">{error}</Notice> : null}
      {notice ? <Notice tone="success">{notice}</Notice> : null}

      <nav className="kb-tabs" aria-label="Knowledge base sections" role="tablist">
        {(
          [
            ["articles", "Articles"],
            ["editor", "Editor"],
            ["categories", "Categories"],
            ["insights", "Insights"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>

      {tab === "articles" ? (
        <Panel
          title="All articles"
          description="Published articles appear in the public Help Center. Archived articles stay recoverable."
          actions={
            <span className="kb-pill">
              <Icon name="file" size={13} /> {articles ? `${articles.length} shown` : "Loading"}
            </span>
          }
        >
          <div className="kb-filters">
            <label>
              Search
              <input
                type="search"
                value={filters.q}
                maxLength={100}
                placeholder="Title, body or keyword"
                onChange={(event) => setFilters((current) => ({ ...current, q: event.target.value }))}
              />
            </label>
            <label>
              Status
              <select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
                <option value="">All statuses</option>
                <option value="draft">Draft</option>
                <option value="in_review">In review</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>
            </label>
            <label>
              Type
              <select value={filters.kind} onChange={(event) => setFilters((current) => ({ ...current, kind: event.target.value }))}>
                <option value="">All types</option>
                <option value="article">Guide</option>
                <option value="faq">FAQ</option>
                <option value="announcement">Announcement</option>
              </select>
            </label>
            <label>
              Category
              <select value={filters.category} onChange={(event) => setFilters((current) => ({ ...current, category: event.target.value }))}>
                <option value="">All categories</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.slug}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {articles === null ? (
            <div style={{ display: "grid", gap: 10 }}>
              {[0, 1, 2, 3].map((row) => (
                <Skeleton key={row} height={46} />
              ))}
            </div>
          ) : !articles.length ? (
            <EmptyState icon="edit" title="No articles match">
              Change the filters, or create the first article in this category.
            </EmptyState>
          ) : (
            <div>
              {articles.map((article) => (
                <div className="kb-row" key={article.id}>
                  <div className="kb-row-main">
                    <b>{article.title}</b>
                    <small>
                      {article.category_name || "No category"} · {KIND_LABEL[article.kind] || article.kind} · v{article.version} ·
                      updated {relativeTime(article.updated_at)} · {article.views.toLocaleString()} views ·{" "}
                      {helpfulPercent(article.helpful_count, article.unhelpful_count)} helpful
                    </small>
                  </div>
                  <Badge tone={STATUS_TONE[article.status] || "neutral"}>{STATUS_LABEL[article.status] || article.status}</Badge>
                  {article.featured ? <Badge tone="info">Featured</Badge> : null}
                  <div className="kb-actions">
                    <button className="ds-btn sm" type="button" onClick={() => void openArticle(article.id)}>
                      Edit
                    </button>
                    <button
                      className="ds-btn sm"
                      type="button"
                      onClick={() => {
                        void openArticle(article.id).then(() => setPreview(true));
                      }}
                    >
                      Preview
                    </button>
                    {article.status === "published" ? (
                      <button
                        className="ds-btn sm"
                        type="button"
                        disabled={busy}
                        onClick={() => void act({ action: "set-article-status", id: article.id, status: "draft" }).catch(() => {})}
                      >
                        Unpublish
                      </button>
                    ) : article.status !== "archived" ? (
                      <button
                        className="ds-btn sm primary"
                        type="button"
                        disabled={busy}
                        onClick={() => void act({ action: "set-article-status", id: article.id, status: "published" }).catch(() => {})}
                      >
                        Publish
                      </button>
                    ) : null}
                    {article.status === "archived" ? (
                      <button
                        className="ds-btn sm"
                        type="button"
                        disabled={busy}
                        onClick={() => void act({ action: "restore-article", id: article.id }).catch(() => {})}
                      >
                        Restore
                      </button>
                    ) : (
                      <button
                        className="ds-btn sm"
                        type="button"
                        disabled={busy}
                        onClick={() => void act({ action: "archive-article", id: article.id }).catch(() => {})}
                      >
                        Archive
                      </button>
                    )}
                    <button
                      className="ds-btn sm"
                      type="button"
                      disabled={busy}
                      onClick={() => void act({ action: "feature-article", id: article.id }).catch(() => {})}
                    >
                      {article.featured ? "Unfeature" : "Feature"}
                    </button>
                    <button
                      className="ds-btn sm"
                      type="button"
                      aria-label={`Move ${article.title} up`}
                      disabled={busy}
                      onClick={() => void move(article.id, "up")}
                    >
                      ↑
                    </button>
                    <button
                      className="ds-btn sm"
                      type="button"
                      aria-label={`Move ${article.title} down`}
                      disabled={busy}
                      onClick={() => void move(article.id, "down")}
                    >
                      ↓
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      ) : null}

      {tab === "editor" ? (
        <div className="kb-cols">
          <Panel
            title={form.id ? "Edit article" : "New article"}
            description={
              form.id
                ? `Version ${detail?.article.version ?? "—"} · last saved ${detail ? relativeTime(detail.article.updated_at) : "—"}`
                : "Start with a draft. Publish only after the preview reads correctly."
            }
            actions={
              form.slug ? (
                <span className="kb-pill">
                  <Icon name="link" size={13} /> /help/{form.category}/{form.slug}
                </span>
              ) : null
            }
          >
            <div className="kb-form-grid">
              <Field label="Title" hint="1–160 characters. This is the article heading and search result title.">
                <input
                  type="text"
                  value={form.title}
                  maxLength={160}
                  required
                  onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                />
              </Field>
              <Field label="Category" hint="Only existing categories can be used.">
                <select
                  value={form.category}
                  onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                >
                  <option value="">Choose a category</option>
                  {categoryChoices.map((category) => (
                    <option key={category.id} value={category.slug}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <Field label="Short description" hint="Shown on cards and in search results. Required before publishing.">
              <input
                type="text"
                value={form.description}
                maxLength={320}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              />
            </Field>

            <div className="kb-form-grid">
              <Field label="Type">
                <select value={form.kind} onChange={(event) => setForm((current) => ({ ...current, kind: event.target.value }))}>
                  <option value="article">Guide</option>
                  <option value="faq">FAQ</option>
                  <option value="announcement">Announcement</option>
                </select>
              </Field>
              <Field label="Audience">
                <select value={form.audience} onChange={(event) => setForm((current) => ({ ...current, audience: event.target.value }))}>
                  <option value="customer">Customer (public)</option>
                  <option value="both">Both</option>
                  <option value="internal">Internal only</option>
                </select>
              </Field>
              <Field label="Keywords" hint="Comma separated, up to 12. Used by Help Center search.">
                <input
                  type="text"
                  value={form.keywords}
                  onChange={(event) => setForm((current) => ({ ...current, keywords: event.target.value }))}
                  placeholder="refund, invoice, billing"
                />
              </Field>
              <Field label="Sort order" hint="Lower numbers appear first within a category.">
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={form.sort_order}
                  onChange={(event) => setForm((current) => ({ ...current, sort_order: event.target.value }))}
                />
              </Field>
              <Field label="Review due" hint="Optional. Shows up in outdated documentation reports.">
                <input
                  type="date"
                  value={form.review_due_at}
                  onChange={(event) => setForm((current) => ({ ...current, review_due_at: event.target.value }))}
                />
              </Field>
              <Field label="Video URL" hint="Optional. A direct .mp4/.webm file or a same-origin path.">
                <input
                  type="text"
                  value={form.video_url}
                  maxLength={300}
                  onChange={(event) => setForm((current) => ({ ...current, video_url: event.target.value }))}
                />
              </Field>
            </div>

            <Field label="Body" hint="Markdown: headings, lists, tables, callouts (:::note, :::tip, :::warning), images, links.">
              <textarea
                className="kb-body"
                value={form.body}
                maxLength={50000}
                onChange={(event) => setForm((current) => ({ ...current, body: event.target.value }))}
                aria-label="Article body in Markdown"
              />
            </Field>

            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <label className="ds-btn" style={{ cursor: "pointer" }}>
                <Icon name="upload" size={14} /> Upload screenshot
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  style={{ display: "none" }}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadImage(file);
                    event.target.value = "";
                  }}
                />
              </label>
              <small style={{ color: "var(--text-secondary)", fontSize: 12 }}>
                JPEG, PNG or WebP up to 2 MB. Stored by Zenvio and inserted at the end of the body; use the alt text
                field in Markdown to describe it.
              </small>
            </div>

            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, margin: "4px 0 16px" }}>
              <input
                type="checkbox"
                checked={form.featured}
                onChange={(event) => setForm((current) => ({ ...current, featured: event.target.checked }))}
              />
              Feature on the Help Center homepage (at most 6 published articles)
            </label>

            <div className="kb-actions" style={{ marginBottom: 14 }}>
              <button className="ds-btn" type="button" onClick={() => setPreview((current) => !current)}>
                <Icon name="eye" size={14} /> {preview ? "Hide preview" : "Preview before publication"}
              </button>
            </div>

            {preview ? (
              <div className="kb-preview" aria-label="Article preview">
                {previewBody ? (
                  <MarkdownView markdown={form.body} />
                ) : (
                  <p style={{ color: "var(--text-secondary)", fontSize: 13 }}>Write the body to preview it here.</p>
                )}
              </div>
            ) : null}

            <FormActions>
              <button className="ds-btn" type="button" disabled={busy} onClick={() => void saveArticle("draft")}>
                Save draft
              </button>
              <button className="ds-btn" type="button" disabled={busy} onClick={() => void saveArticle("in_review")}>
                Save for review
              </button>
              <button className="ds-btn primary" type="button" disabled={busy} onClick={() => void saveArticle("published")}>
                {form.status === "published" ? "Save & keep published" : "Save & publish"}
              </button>
              {busy ? <span className="kb-pill">Saving…</span> : null}
            </FormActions>

            {!categories.length ? (
              <Notice tone="warning">Create a category first — an article cannot be published without one.</Notice>
            ) : null}
          </Panel>

          <div style={{ display: "grid", gap: 20 }}>
            {form.id && detail ? (
              <Panel title="Revision history" description="Restoring a revision creates a new draft — nothing is overwritten.">
                {!detail.versions.length ? (
                  <EmptyState icon="clock" title="No revisions yet">
                    The first save records revision 1.
                  </EmptyState>
                ) : (
                  <div>
                    {detail.versions.map((version) => (
                      <div className="kb-version" key={`${version.version}-${version.created_at}`}>
                        <span>
                          <b>v{version.version}</b> · {version.editor} · {formatDate(version.created_at, { dateStyle: "medium", timeStyle: "short" })}
                        </span>
                        <button className="ds-btn sm" type="button" disabled={busy} onClick={() => void restoreVersion(version.version)}>
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            ) : null}

            {form.id && detail ? (
              <Panel title="Reader feedback" description="Anonymous votes are never linked to an account here.">
                {!detail.feedback.length ? (
                  <EmptyState icon="feedback" title="No feedback yet">
                    Readers can rate an article from the Help Center.
                  </EmptyState>
                ) : (
                  <div>
                    {detail.feedback.map((entry) => (
                      <div className="kb-version" key={entry.id} style={{ alignItems: "flex-start" }}>
                        <div>
                          <Badge tone={entry.helpful ? "success" : "warning"}>{entry.helpful ? "Helpful" : "Not helpful"}</Badge>{" "}
                          <small style={{ color: "var(--text-secondary)" }}>
                            {entry.reason || "No reason given"} · {relativeTime(entry.updated_at)}
                          </small>
                          {entry.comment ? <p style={{ margin: "6px 0 0", fontSize: 13 }}>{entry.comment}</p> : null}
                        </div>
                        <button
                          className="ds-btn sm"
                          type="button"
                          disabled={busy}
                          onClick={() => void act({ action: "acknowledge-feedback", id: entry.id }).catch(() => {})}
                        >
                          Acknowledge
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            ) : null}

            {form.id ? (
              <Panel title="Review schedule" description="Set when this article should be checked again.">
                <div className="kb-actions">
                  {[30, 90, 180, 365].map((days) => (
                    <button
                      key={days}
                      className="ds-btn sm"
                      type="button"
                      disabled={busy}
                      onClick={() => void act({ action: "schedule-review", id: form.id, days }).catch(() => {})}
                    >
                      In {days} days
                    </button>
                  ))}
                </div>
                {detail?.article.review_due_at ? (
                  <p className="kb-window" style={{ marginTop: 10, marginBottom: 0 }}>
                    Next review: {formatDate(detail.article.review_due_at)}
                  </p>
                ) : null}
              </Panel>
            ) : null}

            <Panel title="Status" description="What readers can see right now.">
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.7 }}>
                <Badge tone={STATUS_TONE[form.status] || "neutral"}>{STATUS_LABEL[form.status] || form.status}</Badge>{" "}
                {form.status === "published"
                  ? "This version is live on the public Help Center."
                  : form.status === "archived"
                    ? "Archived: hidden from customers and recoverable from the article list."
                    : "Not visible to customers."}
              </p>
              {detail?.article.published_at ? (
                <p className="kb-window" style={{ marginTop: 8, marginBottom: 0 }}>
                  First published {formatDate(detail.article.published_at)}
                </p>
              ) : null}
            </Panel>
          </div>
        </div>
      ) : null}

      {tab === "categories" ? (
        <div className="kb-cols">
          <Panel title="Categories" description="Order controls how categories appear in the public Help Center.">
            {!categories.length ? (
              <EmptyState icon="grid" title="No categories yet">
                Create one to group articles.
              </EmptyState>
            ) : (
              <div>
                {categories.map((category) => (
                  <div className="kb-row" key={category.id}>
                    <div className="kb-row-main">
                      <b>
                        {category.name} <span style={{ color: "var(--text-secondary)", fontWeight: 400 }}>({category.slug})</span>
                      </b>
                      <small>
                        {category.description || "No description"} · {category.articles} articles ({category.published} published,{" "}
                        {category.drafts} drafts) · sort {category.sort_order} · {category.audience}
                      </small>
                    </div>
                    <div className="kb-actions">
                      <button
                        className="ds-btn sm"
                        type="button"
                        onClick={() =>
                          setCategoryForm({
                            id: category.id,
                            name: category.name,
                            description: category.description,
                            icon: category.icon,
                            sort_order: String(category.sort_order),
                            audience: category.audience,
                          })
                        }
                      >
                        Edit
                      </button>
                      <button
                        className="ds-btn sm"
                        type="button"
                        aria-label={`Move ${category.name} up`}
                        disabled={busy}
                        onClick={() => void act({ action: "reorder-category", id: category.id, direction: "up" }).catch(() => {})}
                      >
                        ↑
                      </button>
                      <button
                        className="ds-btn sm"
                        type="button"
                        aria-label={`Move ${category.name} down`}
                        disabled={busy}
                        onClick={() => void act({ action: "reorder-category", id: category.id, direction: "down" }).catch(() => {})}
                      >
                        ↓
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title={categoryForm.id ? "Edit category" : "New category"}
            description="Categories cannot be deleted from this screen; articles stay attached and recoverable."
            actions={
              categoryForm.id ? (
                <button className="ds-btn sm" type="button" onClick={() => setCategoryForm(emptyCategory)}>
                  New instead
                </button>
              ) : null
            }
          >
            <Field label="Name" hint="1–80 characters.">
              <input
                type="text"
                value={categoryForm.name}
                maxLength={80}
                onChange={(event) => setCategoryForm((current) => ({ ...current, name: event.target.value }))}
              />
            </Field>
            <Field label="Description" hint="Up to 400 characters, shown on the category page.">
              <input
                type="text"
                value={categoryForm.description}
                maxLength={400}
                onChange={(event) => setCategoryForm((current) => ({ ...current, description: event.target.value }))}
              />
            </Field>
            <div className="kb-form-grid">
              <Field label="Icon">
                <select value={categoryForm.icon} onChange={(event) => setCategoryForm((current) => ({ ...current, icon: event.target.value }))}>
                  {ICONS.map((icon) => (
                    <option key={icon} value={icon}>
                      {icon}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Audience">
                <select
                  value={categoryForm.audience}
                  onChange={(event) => setCategoryForm((current) => ({ ...current, audience: event.target.value }))}
                >
                  <option value="customer">Customer (public)</option>
                  <option value="both">Both</option>
                  <option value="internal">Internal only</option>
                </select>
              </Field>
              <Field label="Sort order" hint="Lower numbers appear first.">
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={categoryForm.sort_order}
                  onChange={(event) => setCategoryForm((current) => ({ ...current, sort_order: event.target.value }))}
                />
              </Field>
            </div>
            <FormActions>
              <button className="ds-btn primary" type="button" disabled={busy || !categoryForm.name.trim()} onClick={() => void saveCategory()}>
                {categoryForm.id ? "Save category" : "Create category"}
              </button>
            </FormActions>
          </Panel>
        </div>
      ) : null}

      {tab === "insights" ? (
        <div style={{ display: "grid", gap: 20 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end", justifyContent: "space-between" }}>
            <p className="kb-window" style={{ margin: 0 }}>
              Last {analytics?.window_days ?? analyticsDays} days, recorded activity only. “—” means there is no sample yet.
            </p>
            <label style={{ display: "grid", gap: 4, fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
              Window
              <select
                value={analyticsDays}
                onChange={(event) => setAnalyticsDays(Number(event.target.value))}
                style={{ padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-card)", color: "var(--text-primary)", font: "inherit", fontSize: 13 }}
              >
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
                <option value={365}>Last 365 days</option>
              </select>
            </label>
          </div>

          {!analytics ? (
            <div className="kb-metric">
              {[0, 1, 2, 3, 4, 5].map((item) => (
                <Skeleton key={item} height={78} />
              ))}
            </div>
          ) : (
            <>
              <div className="ds-kpis">
                <Kpi label="Article views" value={analytics.metrics.article_views.toLocaleString()} icon="eye" />
                <Kpi label="Searches" value={analytics.metrics.searches.toLocaleString()} icon="search" />
                <Kpi
                  label="Searches with no results"
                  value={analytics.metrics.no_result_searches.toLocaleString()}
                  tone={analytics.metrics.no_result_searches ? "warning" : undefined}
                  icon="alert"
                />
                <Kpi
                  label="Helpful rate"
                  value={analytics.metrics.feedback_helpful_rate === null ? "—" : `${analytics.metrics.feedback_helpful_rate}%`}
                  detail={
                    analytics.metrics.feedback_total
                      ? `${analytics.metrics.feedback_total} votes recorded`
                      : "No votes yet"
                  }
                  icon="check"
                />
                <Kpi label="Published" value={analytics.metrics.published_articles} icon="file" />
                <Kpi label="Drafts / in review" value={`${analytics.metrics.draft_articles} / ${analytics.metrics.in_review_articles}`} icon="edit" />
              </div>

              <div className="kb-cols">
                <Panel title="Most viewed articles" description="Views are counted once per article per day, excluding bots.">
                  {!analytics.top_articles.length ? (
                    <EmptyState icon="eye" title="No views recorded yet" />
                  ) : (
                    <ul className="kb-list">
                      {analytics.top_articles.map((article) => (
                        <li key={article.id}>
                          <span>{article.title}</span>
                          <small style={{ color: "var(--text-secondary)" }}>
                            {article.views.toLocaleString()} views · {helpfulPercent(article.helpful_count, article.unhelpful_count)} helpful
                          </small>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                <Panel title="Popular search terms" description="What customers typed, normalised.">
                  {!analytics.top_searches.length ? (
                    <EmptyState icon="search" title="No searches recorded yet" />
                  ) : (
                    <ul className="kb-list">
                      {analytics.top_searches.map((term) => (
                        <li key={term.term}>
                          <span>{term.term}</span>
                          <small style={{ color: "var(--text-secondary)" }}>
                            {term.searches} searches · {term.empty} with no results
                          </small>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                <Panel title="Searches with no results" description="Documentation gaps, in the customer's own words.">
                  {!analytics.empty_searches.length ? (
                    <EmptyState icon="check" title="No empty searches">
                      Every recorded search returned at least one article.
                    </EmptyState>
                  ) : (
                    <ul className="kb-list">
                      {analytics.empty_searches.map((entry) => (
                        <li key={entry.query}>
                          <span>{entry.query}</span>
                          <small style={{ color: "var(--text-secondary)" }}>
                            {entry.n}× · last {relativeTime(entry.last_seen)}
                          </small>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                <Panel title="Least helpful articles" description="Lowest helpful rate with at least one vote.">
                  {!analytics.least_helpful.length ? (
                    <EmptyState icon="feedback" title="No feedback yet" />
                  ) : (
                    <ul className="kb-list">
                      {analytics.least_helpful.map((article) => (
                        <li key={article.slug}>
                          <span>{article.title}</span>
                          <small style={{ color: "var(--text-secondary)" }}>
                            {article.helpful_rate}% helpful · {article.unhelpful_count} unhelpful
                          </small>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                <Panel title="Outdated documentation" description="Review date passed, or untouched for 180 days.">
                  {!analytics.outdated.length ? (
                    <EmptyState icon="check" title="Nothing overdue" />
                  ) : (
                    <ul className="kb-list">
                      {analytics.outdated.map((article) => (
                        <li key={article.slug}>
                          <span>{article.title}</span>
                          <small style={{ color: "var(--text-secondary)" }}>
                            {article.status} · {article.review_due_at ? `review due ${formatDate(article.review_due_at)}` : `updated ${relativeTime(article.updated_at)}`}
                          </small>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                <Panel title="Recent feedback" description="Anonymous votes and comments, newest first.">
                  {!analytics.recent_feedback.length ? (
                    <EmptyState icon="feedback" title="No feedback yet" />
                  ) : (
                    <ul className="kb-list">
                      {analytics.recent_feedback.map((entry) => (
                        <li key={entry.id} style={{ alignItems: "flex-start" }}>
                          <span>
                            <b style={{ display: "block", fontWeight: 600 }}>{entry.title}</b>
                            <small style={{ color: "var(--text-secondary)" }}>
                              {entry.helpful ? "Helpful" : "Not helpful"}
                              {entry.reason ? ` · ${entry.reason}` : ""} · {relativeTime(entry.created_at)}
                            </small>
                            {entry.comment ? <em style={{ display: "block", fontSize: 12.5, marginTop: 4 }}>{entry.comment}</em> : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
