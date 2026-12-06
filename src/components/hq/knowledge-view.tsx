"use client";
import Link from "next/link";
import { useState } from "react";
import type { KnowledgePayload } from "./types";
import {
  HqBadge,
  HqEmpty,
  HqHeading,
  HqPanel,
  HqStatus,
  HqTime,
} from "./ui";

export function KnowledgeView({ data }: { data: KnowledgePayload }) {
  const { memory, decisions, documents, categories } = data;
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = memory.filter((entry) => {
    if (category !== "all" && (entry.category || "general") !== category) return false;
    if (!needle) return true;
    return `${entry.title} ${entry.content} ${entry.scope} ${entry.department || ""}`
      .toLowerCase()
      .includes(needle);
  });

  return (
    <>
      <HqHeading
        eyebrow="Shared company intelligence"
        title="Company Brain"
        description="One authoritative knowledge system for all five directors: approved policies, strategy, decisions, department records and deliverables. Recommendations are labelled separately from approved knowledge."
        actions={
          <HqStatus
            status="idle"
            label={`${memory.length} knowledge records`}
            tone={memory.length ? "success" : "neutral"}
          />
        }
      />

      <div className="hq-kpis">
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Knowledge records</span></div>
          <strong>{memory.length}</strong>
          <p>{memory.filter((entry) => entry.pinned).length} pinned</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Decisions</span></div>
          <strong>{decisions.length}</strong>
          <p>{decisions.filter((entry) => entry.status === "approved").length} approved</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Deliverables</span></div>
          <strong>{documents.length}</strong>
          <p>Stored work product</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Categories</span></div>
          <strong>{categories.length}</strong>
          <p>Shared and department scopes</p>
        </article>
      </div>

      <HqPanel
        title="Search knowledge"
        description="Search is server-backed in the memory view; this filter applies to the records loaded here."
      >
        <div className="hq-form-grid">
          <label className="hq-field">
            <span>Search</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Title, content, department"
              aria-label="Search company knowledge"
            />
          </label>
          <label className="hq-field">
            <span>Category</span>
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="all">All categories</option>
              {categories.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>
      </HqPanel>

      <div className="hq-columns">
        <HqPanel
          title="Approved knowledge"
          description="Pinned first. Corrections supersede a record instead of deleting it."
          actions={<Link className="hq-link" href="/hq/settings#memory">Manage memory</Link>}
        >
          {visible.length ? (
            <div className="hq-memory-list">
              {visible.map((entry) => (
                <article className="hq-memory-list" key={entry.id}>
                  <div className="hq-memory-head">
                    <HqBadge tone={entry.status === "approved" ? "success" : entry.status === "outdated" ? "danger" : "warning"}>
                      {entry.status}
                    </HqBadge>
                    <HqBadge tone="neutral">{entry.category || "general"}</HqBadge>
                    <b>{entry.title}</b>
                    <HqTime value={entry.updatedAt} />
                  </div>
                  <p className="hq-preline">{entry.content}</p>
                  <div className="hq-memory-foot">
                    <small>
                      {entry.scope}
                      {entry.department ? ` · ${entry.department}` : ""} · v{entry.version} ·{" "}
                      {entry.source}
                    </small>
                    {entry.pinned ? <HqBadge tone="info">Pinned</HqBadge> : null}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <HqEmpty icon="file" title="No knowledge matches">
              Try a broader search, or record a decision or procedure in Company memory.
            </HqEmpty>
          )}
        </HqPanel>

        <div className="hq-stack">
          <HqPanel
            title="Decision history"
            description="Approved decisions with rationale and affected departments."
            actions={<Link className="hq-link" href="/hq/decisions">All decisions</Link>}
          >
            {decisions.length ? (
              <ul className="hq-list">
                {decisions.slice(0, 8).map((decision) => (
                  <li className="hq-list-row" key={decision.id}>
                    <div>
                      <b>{decision.title}</b>
                      <p className="hq-list-meta">{decision.reason || "No rationale recorded"}</p>
                    </div>
                    <HqBadge tone={decision.status === "approved" ? "success" : "neutral"}>
                      {decision.status}
                    </HqBadge>
                  </li>
                ))}
              </ul>
            ) : (
              <HqEmpty icon="check" title="No decisions recorded" />
            )}
          </HqPanel>

          <HqPanel title="Recent deliverables" description="Recorded work product only.">
            {documents.length ? (
              <ul className="hq-list">
                {documents.slice(0, 8).map((document) => (
                  <li className="hq-list-row" key={document.id}>
                    <div>
                      <b>{document.title}</b>
                      <p className="hq-list-meta">
                        {document.kind}
                        {document.agentName ? ` · ${document.agentName}` : ""}
                      </p>
                    </div>
                    <HqTime value={document.createdAt} />
                  </li>
                ))}
              </ul>
            ) : (
              <HqEmpty icon="file" title="No deliverables yet" />
            )}
          </HqPanel>
        </div>
      </div>
    </>
  );
}
