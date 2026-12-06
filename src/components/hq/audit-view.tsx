"use client";
import { useState } from "react";
import type { AuditEntry } from "./types";
import { HqBadge, HqEmpty, HqHeading, HqPanel, HqStatus, HqTime } from "./ui";

export function AuditView({ audit }: { audit: AuditEntry[] }) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? audit.filter((entry) =>
        `${entry.actor} ${entry.action} ${entry.target} ${JSON.stringify(entry.detail)}`
          .toLowerCase()
          .includes(needle),
      )
    : audit;

  return (
    <>
      <HqHeading
        eyebrow="Governance"
        title="Audit history"
        description="Sensitive actions append to an immutable table. The database rejects updates and deletes, so this history cannot be rewritten from the application."
        actions={<HqStatus status="idle" label={`${audit.length} entries`} tone="success" />}
      />
      <HqPanel
        title="Recorded actions"
        description="Most recent first. Secrets and message bodies are not written to the audit log."
        actions={
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter actor, action or target"
            aria-label="Filter audit entries"
            style={{ minWidth: 240 }}
          />
        }
        flush
      >
        {visible.length ? (
          <div className="hq-table-wrap">
            <table className="hq-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((entry) => (
                  <tr key={entry.id}>
                    <td><HqTime value={entry.createdAt} /></td>
                    <td>{entry.actor}</td>
                    <td><HqBadge tone="neutral">{entry.action}</HqBadge></td>
                    <td className="hq-cell-wrap"><code>{entry.target || "—"}</code></td>
                    <td className="hq-cell-wrap">
                      <code style={{ whiteSpace: "pre-wrap" }}>
                        {Object.keys(entry.detail || {}).length
                          ? JSON.stringify(entry.detail, null, 1)
                          : "—"}
                      </code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="hq-panel-body">
            <HqEmpty icon="file" title="No audit entries match" />
          </div>
        )}
      </HqPanel>
    </>
  );
}
