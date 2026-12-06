"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge, EmptyState, Kpi, Notice, Skeleton, relativeTime } from "./ds";
import { Icon } from "./icons";

type Insights = {
  generated_at: string;
  metrics: {
    volume_7: number;
    volume_30: number;
    open_tickets: number;
    unassigned: number;
    escalated: number;
    resolved_7: number;
    awaiting_first_reply: number;
    avg_resolve_minutes: number | null;
    avg_first_response_minutes: number | null;
  };
  categories: { ticket_category: string; label: string; total_30d: number; last_7: number; open: number }[];
  trends: { ticket_category: string; label: string; last_7: number; prior_7: number; delta: number; direction: string }[];
  recurring_problems: {
    label: string;
    count: number;
    tickets: { id: string; subject: string; status: string }[];
  }[];
  duplicates: {
    score: number;
    category: string;
    a: { id: string; ticket_number: string; subject: string };
    b: { id: string; ticket_number: string; subject: string };
  }[];
  documentation: {
    ticket_category: string;
    label: string;
    tickets_30d: number;
    published_articles: number;
    coverage_ratio: number | null;
    gap: boolean;
  }[];
  empty_searches: { query: string; searches: number }[];
  top_searches: { term: string; searches: number }[];
  recommendations: { key: string; text: string }[];
};

type QueueTicket = {
  id: string;
  ticket_number: string;
  subject: string;
  status: string;
  category: string;
  priority: string;
  updated_at: string;
  visitor: boolean;
};

type Suggestion = {
  slug: string;
  title: string;
  description: string;
  category: string;
  category_slug: string;
};

type Draft = {
  id: string;
  body: string;
  model: string;
  ai: boolean;
  status: string;
  sources: { slug: string; title: string }[];
  created_at: string;
  reviewed_at?: string | null;
};

type Workspace = {
  ticket: { id: string; ticket_number: string; subject: string; status: string; category: string; priority: string };
  suggestions: Suggestion[];
  drafts: Draft[];
  suggested_help_category?: string;
  suggested_help_category_name?: string;
  category_basis?: string;
};

async function request(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function minutes(value: number | null) {
  if (value == null) return "—";
  if (value < 60) return `${value} min`;
  if (value < 1440) return `${Math.round(value / 6) / 10} h`;
  return `${Math.round(value / 144) / 10} d`;
}

function statusTone(status: string) {
  if (status === "escalated" || status === "new" || status === "open") return "danger" as const;
  if (status === "waiting_customer" || status === "waiting_internal") return "warning" as const;
  if (status === "resolved" || status === "closed") return "success" as const;
  return "info" as const;
}

/**
 * Operations Director workspace: triage signals, KB suggestions and draft
 * replies for human review. Nothing in this panel sends a message.
 */
export function SupportDirectorPanel({
  ticketId,
  onOpenTicket,
}: {
  ticketId?: string | null;
  onOpenTicket?: (id: string) => void;
}) {
  const [section, setSection] = useState<"insights" | "tickets">("insights");
  const [insights, setInsights] = useState<Insights | null>(null);
  const [insightsError, setInsightsError] = useState("");
  const [queue, setQueue] = useState<QueueTicket[]>([]);
  const [queueQuery, setQueueQuery] = useState("");
  const [queueBusy, setQueueBusy] = useState(false);
  const [active, setActive] = useState<string>(ticketId || "");
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draftBusy, setDraftBusy] = useState(false);
  const [reviewBusy, setReviewBusy] = useState("");
  const [escalateNote, setEscalateNote] = useState("");
  const [escalateBusy, setEscalateBusy] = useState(false);
  const [copied, setCopied] = useState("");

  const loadInsights = useCallback(async () => {
    setInsightsError("");
    try {
      setInsights(await request("/api/admin/support-ops/director?view=insights"));
    } catch (caught) {
      setInsightsError(caught instanceof Error ? caught.message : "Insights unavailable.");
    }
  }, []);

  const loadQueue = useCallback(async (query: string) => {
    setQueueBusy(true);
    try {
      const params = new URLSearchParams({ view: "queue", q: query });
      const data = await request(`/api/admin/support-ops/director?${params}`);
      setQueue(data.tickets || []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Queue unavailable.");
    } finally {
      setQueueBusy(false);
    }
  }, []);

  const loadWorkspace = useCallback(async (id: string) => {
    if (!id) return;
    setWorkspaceBusy(true);
    setWorkspace(null);
    setError("");
    try {
      const params = new URLSearchParams({ view: "drafts", ticket: id });
      setWorkspace(await request(`/api/admin/support-ops/director?${params}`));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Ticket workspace unavailable.");
    } finally {
      setWorkspaceBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadInsights();
  }, [loadInsights]);

  useEffect(() => {
    if (!active) return;
    setSection("tickets");
    void loadWorkspace(active);
  }, [active, loadWorkspace]);

  useEffect(() => {
    if (section !== "tickets") return;
    const timer = window.setTimeout(() => void loadQueue(queueQuery), queueQuery ? 220 : 0);
    return () => window.clearTimeout(timer);
  }, [section, queueQuery, loadQueue]);

  function openTicket(id: string) {
    setActive(id);
    onOpenTicket?.(id);
  }

  async function draftReply() {
    if (!active) return;
    setDraftBusy(true);
    setError("");
    setNotice("");
    try {
      await request("/api/admin/support-ops/director", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "draft", ticket: active }),
      });
      setNotice("Draft prepared for review. Nothing has been sent to the customer.");
      await loadWorkspace(active);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The draft could not be prepared.");
    } finally {
      setDraftBusy(false);
    }
  }

  async function review(draft: Draft, action: "approve" | "discard") {
    setReviewBusy(draft.id);
    setError("");
    try {
      await request("/api/admin/support-ops/director", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: action === "approve" ? "approve-draft" : "discard-draft", draft: draft.id }),
      });
      setNotice(
        action === "approve"
          ? "Draft approved. Copy it into the reply composer when you are ready — nothing is sent from here."
          : "Draft discarded.",
      );
      if (active) await loadWorkspace(active);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The draft could not be updated.");
    } finally {
      setReviewBusy("");
    }
  }

  async function escalate() {
    if (!active) return;
    setEscalateBusy(true);
    setError("");
    try {
      await request("/api/admin/support-ops/director", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "escalate-tech", ticket: active, summary: escalateNote }),
      });
      setEscalateNote("");
      setNotice("Escalated to the Technology Director with the ticket facts attached.");
      if (active) await loadWorkspace(active);
      await loadInsights();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The escalation could not be created.");
    } finally {
      setEscalateBusy(false);
    }
  }

  async function copy(body: string, id: string) {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(id);
      window.setTimeout(() => setCopied(""), 2000);
    } catch {
      setError("Copy failed. Select the draft text and copy it manually.");
    }
  }

  const m = insights?.metrics;

  return (
    <div className="soc-director">
      <div className="soc-tabs" role="tablist" aria-label="Operations Director sections" style={{ marginTop: 0 }}>
        <button
          type="button"
          role="tab"
          aria-selected={section === "insights"}
          className={section === "insights" ? "active" : ""}
          onClick={() => setSection("insights")}
        >
          Triage insights
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === "tickets"}
          className={section === "tickets" ? "active" : ""}
          onClick={() => setSection("tickets")}
        >
          Tickets &amp; drafts
        </button>
      </div>

      <Notice tone="info">
        The Operations Director prepares analysis and draft replies. Drafts are never sent automatically — review,
        approve and send from the reply composer.
      </Notice>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {notice ? <Notice tone="success">{notice}</Notice> : null}

      {section === "insights" ? (
        <>
          {insightsError ? <Notice tone="danger">{insightsError}</Notice> : null}
          {!insights ? (
            <div className="ds-kpis sp-kpis">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} height={76} />
              ))}
            </div>
          ) : (
            <>
              <div className="ds-kpis sp-kpis">
                <Kpi label="Tickets last 7 days" value={m?.volume_7 ?? 0} detail={`${m?.volume_30 ?? 0} in 30 days`} />
                <Kpi label="Open backlog" value={m?.open_tickets ?? 0} />
                <Kpi label="Unassigned" value={m?.unassigned ?? 0} tone={m?.unassigned ? "danger" : undefined} />
                <Kpi label="Escalated" value={m?.escalated ?? 0} tone={m?.escalated ? "danger" : undefined} />
                <Kpi label="No reply over 1 day" value={m?.awaiting_first_reply ?? 0} tone={m?.awaiting_first_reply ? "warning" : undefined} />
                <Kpi label="Avg resolution" value={minutes(m?.avg_resolve_minutes ?? null)} detail="30-day sample; — if none" />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))", gap: 16, marginTop: 18 }}>
                <section className="ds-panel" aria-labelledby="director-recurring">
                  <h2 id="director-recurring" style={{ fontSize: 16, margin: 0 }}>
                    Recurring problems
                  </h2>
                  <p style={{ color: "var(--text-secondary)", fontSize: 13, margin: "4px 0 10px" }}>
                    Grouped from ticket subjects, not from assumed causes.
                  </p>
                  {!insights.recurring_problems.length ? (
                    <EmptyState icon="message" title="No repeated patterns">
                      No two recent tickets describe the same problem closely enough to group.
                    </EmptyState>
                  ) : (
                    <ul className="soc-kb-list">
                      {insights.recurring_problems.map((cluster) => (
                        <li key={`${cluster.label}-${cluster.count}`}>
                          <b>
                            {cluster.label} · {cluster.count} tickets
                          </b>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                            {cluster.tickets.map((ticket) => (
                              <button
                                key={ticket.id}
                                type="button"
                                className="ds-btn sm"
                                onClick={() => openTicket(ticket.id)}
                                title={ticket.subject}
                              >
                                {ticket.subject.slice(0, 42)}
                              </button>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="ds-panel" aria-labelledby="director-duplicates">
                  <h2 id="director-duplicates" style={{ fontSize: 16, margin: 0 }}>
                    Likely duplicates
                  </h2>
                  <p style={{ color: "var(--text-secondary)", fontSize: 13, margin: "4px 0 10px" }}>
                    Similar wording only. Confirm the same signed-in customer before merging.
                  </p>
                  {!insights.duplicates.length ? (
                    <EmptyState icon="check" title="No likely duplicates">
                      Open tickets do not overlap enough to suggest a merge.
                    </EmptyState>
                  ) : (
                    <ul className="soc-kb-list">
                      {insights.duplicates.map((pair) => (
                        <li key={`${pair.a.id}-${pair.b.id}`}>
                          <Badge tone="warning">{Math.round(pair.score * 100)}% similar</Badge>
                          <button type="button" className="ds-btn sm" style={{ marginLeft: 8 }} onClick={() => openTicket(pair.a.id)}>
                            {pair.a.ticket_number}
                          </button>
                          <button type="button" className="ds-btn sm" style={{ marginLeft: 6 }} onClick={() => openTicket(pair.b.id)}>
                            {pair.b.ticket_number}
                          </button>
                          <small style={{ display: "block", marginTop: 6 }}>
                            {pair.a.subject} ↔ {pair.b.subject}
                          </small>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="ds-panel" aria-labelledby="director-gaps">
                  <h2 id="director-gaps" style={{ fontSize: 16, margin: 0 }}>
                    Documentation gaps
                  </h2>
                  <p style={{ color: "var(--text-secondary)", fontSize: 13, margin: "4px 0 10px" }}>
                    Ticket volume measured against published Help Center articles.
                  </p>
                  <ul className="soc-kb-list">
                    {insights.documentation.map((row) => (
                      <li key={row.ticket_category}>
                        <b>{row.label}</b>{" "}
                        <Badge tone={row.gap ? "danger" : "neutral"}>
                          {row.tickets_30d} tickets / {row.published_articles} articles
                        </Badge>
                        {row.coverage_ratio != null ? <small> {row.coverage_ratio} tickets per article</small> : null}
                      </li>
                    ))}
                  </ul>
                  {insights.empty_searches.length ? (
                    <>
                      <h3 style={{ fontSize: 13, margin: "14px 0 6px" }}>Searches with no results</h3>
                      <ul className="soc-kb-list">
                        {insights.empty_searches.map((search) => (
                          <li key={search.query}>
                            <b>{search.query}</b> <small>{search.searches}×</small>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </section>
              </div>

              <section className="ds-panel" aria-labelledby="director-recommend" style={{ marginTop: 16 }}>
                <h2 id="director-recommend" style={{ fontSize: 16, margin: 0 }}>
                  Recommended actions
                </h2>
                <p style={{ color: "var(--text-secondary)", fontSize: 13, margin: "4px 0 10px" }}>
                  Each item is tied to a recorded number above.
                </p>
                {!insights.recommendations.length ? (
                  <EmptyState icon="check" title="Nothing urgent">
                    No backlog, gap or trend currently needs action.
                  </EmptyState>
                ) : (
                  <ul className="soc-kb-list">
                    {insights.recommendations.map((item) => (
                      <li key={item.key}>{item.text}</li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </>
      ) : (
        <div className="soc-grid" style={{ marginTop: 14 }}>
          <section aria-label="Director ticket picker">
            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="search"
                value={queueQuery}
                onChange={(event) => setQueueQuery(event.target.value)}
                placeholder="Search subject or ticket number"
                aria-label="Search tickets for the director"
                style={{ flex: 1, padding: "9px 11px", borderRadius: 8, border: "1px solid var(--border, #dbe2ef)" }}
              />
              <button type="button" className="ds-btn" onClick={() => void loadQueue(queueQuery)} disabled={queueBusy}>
                Refresh
              </button>
            </div>
            {queueBusy && !queue.length ? (
              <Skeleton height={140} />
            ) : !queue.length ? (
              <EmptyState icon="message" title="No active tickets">
                Nothing matches this search.
              </EmptyState>
            ) : (
              <ul className="sp-list" style={{ marginTop: 10 }}>
                {queue.map((ticket) => (
                  <li key={ticket.id}>
                    <button
                      type="button"
                      className={active === ticket.id ? "active" : ""}
                      onClick={() => openTicket(ticket.id)}
                    >
                      <span className="sp-list-top">
                        <b>{ticket.ticket_number}</b>
                        <small>{relativeTime(ticket.updated_at)}</small>
                      </span>
                      <span className="sp-list-subject">{ticket.subject}</span>
                      <span className="sp-list-tags">
                        <Badge tone={statusTone(ticket.status)}>{ticket.status.replaceAll("_", " ")}</Badge>
                        {ticket.priority !== "normal" && <Badge tone="warning">{ticket.priority}</Badge>}
                        {ticket.visitor && <Badge tone="neutral">visitor</Badge>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Director drafting workspace" className="soc-detail">
            {!active ? (
              <EmptyState icon="sparkles" title="Choose a ticket">
                Pick a conversation to see suggested articles, draft a reply for review, or escalate to the Technology
                Director.
              </EmptyState>
            ) : workspaceBusy ? (
              <div style={{ display: "grid", gap: 10 }}>
                <Skeleton height={26} width="55%" />
                <Skeleton height={120} />
              </div>
            ) : !workspace ? (
              <EmptyState icon="alert" title="Ticket unavailable">
                Select another ticket or refresh.
              </EmptyState>
            ) : (
              <div style={{ display: "grid", gap: 16 }}>
                <header>
                  <p style={{ margin: 0, fontSize: 12, color: "var(--text-secondary)" }}>
                    {workspace.ticket.ticket_number} · {workspace.ticket.category}
                  </p>
                  <h2 style={{ margin: "2px 0 0", fontSize: 18 }}>{workspace.ticket.subject}</h2>
                  <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                    <button type="button" className="ds-btn primary" onClick={() => void draftReply()} disabled={draftBusy}>
                      <Icon name="sparkles" size={14} /> {draftBusy ? "Drafting…" : "Draft a reply"}
                    </button>
                    <Link className="ds-btn" href={`/admin/support-ops?ticket=${workspace.ticket.id}`}>
                      Open in ticket workspace
                    </Link>
                  </div>
                </header>

                {workspace.suggested_help_category_name ? (
                  <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>
                    Suggested category: <Badge tone="info">{workspace.suggested_help_category_name}</Badge>{" "}
                    <span>({workspace.category_basis || "based on matched articles"})</span>
                  </p>
                ) : null}

                <div>
                  <h3 style={{ fontSize: 14, margin: "0 0 8px" }}>Suggested published articles</h3>
                  {!workspace.suggestions.length ? (
                    <p style={{ color: "var(--text-secondary)", fontSize: 13, margin: 0 }}>
                      No published article matches this ticket yet. That is a documentation gap worth recording.
                    </p>
                  ) : (
                    <ul className="soc-kb-list">
                      {workspace.suggestions.map((suggestion) => (
                        <li key={suggestion.slug}>
                          <Link href={`/help/${suggestion.category_slug}/${suggestion.slug}`}>
                            {suggestion.title}
                          </Link>
                          <small style={{ display: "block" }}>{suggestion.description}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 style={{ fontSize: 14, margin: "0 0 8px" }}>Drafts</h3>
                  {!workspace.drafts.length ? (
                    <p style={{ color: "var(--text-secondary)", fontSize: 13, margin: 0 }}>
                      No drafts yet. Drafting uses only published Help Center articles.
                    </p>
                  ) : (
                    <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 12 }}>
                      {workspace.drafts.map((draft) => (
                        <li key={draft.id} className="ds-panel">
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                            <Badge tone={draft.ai ? "info" : "neutral"}>{draft.ai ? "AI draft" : "Deterministic draft"}</Badge>
                            <Badge tone={draft.status === "approved" ? "success" : draft.status === "discarded" ? "danger" : "warning"}>
                              {draft.status}
                            </Badge>
                            <small style={{ color: "var(--text-secondary)" }}>
                              {relativeTime(draft.created_at)}
                              {draft.model ? ` · ${draft.model}` : ""}
                            </small>
                          </div>
                          <div style={{ marginTop: 10 }}>
                            <textarea
                              readOnly
                              aria-label="Draft reply text"
                              value={draft.body}
                              rows={7}
                              style={{
                                width: "100%",
                                padding: 11,
                                borderRadius: 9,
                                border: "1px solid var(--border, #dbe2ef)",
                                font: "inherit",
                                lineHeight: 1.55,
                                resize: "vertical",
                              }}
                            />
                          </div>
                          <p style={{ fontSize: 12, color: "var(--text-secondary)", margin: "6px 0 0" }}>
                            Draft — not sent. Review before sending.
                          </p>
                          {draft.sources?.length ? (
                            <p style={{ fontSize: 12, color: "var(--text-secondary)", margin: "6px 0 0" }}>
                              Grounded in: {draft.sources.map((source) => source.title).join("; ")}
                            </p>
                          ) : null}
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                            <button type="button" className="ds-btn sm" onClick={() => void copy(draft.body, draft.id)}>
                              <Icon name="file" size={13} /> {copied === draft.id ? "Copied" : "Copy draft"}
                            </button>
                            {draft.status === "draft" ? (
                              <>
                                <button
                                  type="button"
                                  className="ds-btn sm primary"
                                  onClick={() => void review(draft, "approve")}
                                  disabled={reviewBusy === draft.id}
                                >
                                  Approve draft
                                </button>
                                <button
                                  type="button"
                                  className="ds-btn sm"
                                  onClick={() => void review(draft, "discard")}
                                  disabled={reviewBusy === draft.id}
                                >
                                  Discard
                                </button>
                              </>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="soc-intel">
                  <h3 style={{ fontSize: 14, margin: "0 0 8px" }}>Escalate to the Technology Director</h3>
                  <p style={{ fontSize: 13, color: "var(--text-secondary)", margin: "0 0 8px" }}>
                    Sends the ticket number, category, priority and reported page. Customer message text is not copied.
                  </p>
                  <textarea
                    value={escalateNote}
                    onChange={(event) => setEscalateNote(event.target.value)}
                    rows={3}
                    maxLength={800}
                    placeholder="What should engineering investigate?"
                    aria-label="Technology escalation note"
                    style={{ width: "100%", padding: 10, borderRadius: 9, border: "1px solid var(--border, #dbe2ef)", font: "inherit" }}
                  />
                  <button
                    type="button"
                    className="ds-btn"
                    style={{ marginTop: 8 }}
                    onClick={() => void escalate()}
                    disabled={escalateBusy}
                  >
                    {escalateBusy ? "Escalating…" : "Escalate ticket"}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
