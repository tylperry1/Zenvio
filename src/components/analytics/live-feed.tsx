"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, Panel } from "@/components/ds";
import type { LiveEvent, LiveReport } from "@/lib/analytics/types";

const POLL_MS = 15_000;

function timeAgo(value: string) {
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(value)) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
  return `${Math.round(seconds / 86400)}d ago`;
}

export function LiveFeed({ initial }: { initial: LiveReport }) {
  const [report, setReport] = useState(initial);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const query = useRef({ category: "", search: "" });
  query.current = { category, search };

  const load = useCallback(
    async (options: { older?: boolean } = {}) => {
      setBusy(true);
      try {
        const params = new URLSearchParams();
        if (query.current.category) params.set("category", query.current.category);
        if (query.current.search) params.set("search", query.current.search);
        if (options.older && report.nextCursor) params.set("after", report.nextCursor);
        const response = await fetch(`/api/admin/analytics/live?${params}`, { cache: "no-store" });
        const data = (await response.json()) as LiveReport & { error?: string };
        if (!response.ok) throw new Error(data.error || "Live feed unavailable.");
        setReport((current) =>
          options.older
            ? {
                ...data,
                events: [...current.events, ...data.events.filter((event) => !current.events.some((seen) => seen.id === event.id))],
                nextCursor: data.nextCursor,
              }
            : data,
        );
        setError("");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Live feed unavailable.");
      } finally {
        setBusy(false);
      }
    },
    [report.nextCursor],
  );

  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load().catch(() => {});
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load, paused]);

  const events: LiveEvent[] = report.events;

  return (
    <Panel
      title="Platform activity"
      description={paused ? "Updates paused." : "Refreshes every 15 seconds while visible."}
      actions={
        <button className="ds-btn ds-btn-secondary" type="button" onClick={() => setPaused((value) => !value)}>
          {paused ? "Resume" : "Pause"}
        </button>
      }
    >
      <form
        className="an-feed-tools"
        onSubmit={(event) => {
          event.preventDefault();
          load().catch(() => {});
        }}
      >
        <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Event category">
          <option value="">All categories</option>
          {report.categories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search event, business or path"
          aria-label="Search events"
        />
        <button className="ds-btn ds-btn-secondary" type="submit" disabled={busy}>
          {busy ? "Loading…" : "Apply"}
        </button>
        <button
          className="ds-btn ds-btn-secondary"
          type="button"
          onClick={() => {
            setCategory("");
            setSearch("");
            query.current = { category: "", search: "" };
            load().catch(() => {});
          }}
        >
          Clear
        </button>
      </form>
      {error && <p className="an-note" style={{ color: "var(--danger, #b91c1c)" }}>{error}</p>}
      {events.length ? (
        <div className="an-feed">
          {events.map((event) => (
            <div className="an-feed-row" key={event.id}>
              <span className={`an-feed-dot ${event.severity}`} aria-hidden="true" />
              <div>
                <strong>{event.label}</strong>{" "}
                <span className="an-note" style={{ display: "inline" }}>
                  {event.business ? `· ${event.business}` : ""} {event.path ? `· ${event.path}` : ""}
                </span>
                {event.detail && (
                  <p>
                    <code className="an-code">{event.detail}</code>
                  </p>
                )}
              </div>
              <div style={{ textAlign: "right" }}>
                <time dateTime={event.occurredAt} title={new Date(event.occurredAt).toLocaleString()}>
                  {timeAgo(event.occurredAt)}
                </time>
                <p>
                  <Badge tone={event.severity === "info" ? "neutral" : event.severity === "critical" ? "danger" : "warning"}>
                    {event.category}
                  </Badge>
                </p>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="an-empty-note">
          No events match. Once the tracker and server-side instrumentation record activity it appears here.
        </p>
      )}
      {report.nextCursor && (
        <button className="ds-btn ds-btn-secondary" type="button" onClick={() => load({ older: true })} disabled={busy} style={{ marginTop: 12 }}>
          Load older
        </button>
      )}
    </Panel>
  );
}
