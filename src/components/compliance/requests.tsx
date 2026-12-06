import Link from "next/link";
import { Kpi, Panel } from "@/components/ds";
import type { ComplianceSnapshot } from "./data";
import { ItemReviewForm } from "./controls";
import { StatusBadge, Unavailable, formatDateTime } from "./ui";

export function RequestsSection({ data }: { data: ComplianceSnapshot }) {
  const requests = data.requests;
  const items = data.effective.filter((item) => item.category === "requests");

  return (
    <div className="cp-stack">
      <div className="cp-kpis">
        {["received", "verifying", "in-progress", "completed", "refused"].map((status) => (
          <Kpi
            key={status}
            label={status === "in-progress" ? "In progress" : status[0].toUpperCase() + status.slice(1)}
            value={requests.ok ? (requests.rows.counts[status] ?? 0) : "—"}
            detail="All time"
          />
        ))}
      </div>
      {!requests.ok && <Unavailable title="Privacy requests" error={requests.error} />}

      <Panel
        title="Recent requests"
        description="A request is not fulfilled because a row exists — the outcome text must describe what was actually done."
        actions={<Link href="/admin/privacy">Open the request queue</Link>}
        flush
      >
        {requests.ok && requests.rows.recent.length === 0 ? (
          <div className="cp-pad">
            <p className="cp-note">No requests have been submitted.</p>
          </div>
        ) : requests.ok ? (
          <div className="ds-table-wrap">
            <table className="ds-table">
              <thead>
                <tr>
                  <th scope="col">Received</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Jurisdiction</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {requests.rows.recent.map((row) => (
                  <tr key={row.id}>
                    <td>{formatDateTime(row.received_at)}</td>
                    <td>{row.kind}</td>
                    <td>{row.jurisdiction || "—"}</td>
                    <td>{row.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>

      <Panel title="Process review" description="Intake, verification and response each need an owner and a date.">
        <div className="cp-review-list">
          {items.map((item) => (
            <article key={item.id} className="cp-review">
              <header>
                <div>
                  <b>{item.title}</b>
                  <p>{item.detail}</p>
                  {item.fact && <small>{item.fact}</small>}
                </div>
                <StatusBadge status={item.status} />
              </header>
              <ItemReviewForm item={item} />
            </article>
          ))}
        </div>
      </Panel>
    </div>
  );
}
