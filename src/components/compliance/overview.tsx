import { Badge, Kpi, Panel } from "@/components/ds";
import type { ComplianceSnapshot } from "./data";
import { statusCounts } from "./data";
import { STATUS_LABEL, COMPLIANCE_STATUSES } from "./tabs";
import { SelfAssessedNotice, StatusBadge } from "./ui";

export function OverviewSection({ data }: { data: ComplianceSnapshot }) {
  const counts = statusCounts(data.effective);
  const openIncidents = data.incidents.ok
    ? data.incidents.rows.filter((row) => row.status !== "resolved").length
    : null;
  const openFindings = data.findings.ok
    ? data.findings.rows.filter((row) => row.status === "open" || row.status === "in_progress").length
    : null;
  const awaiting = data.requests.ok
    ? (data.requests.rows.counts.received ?? 0) +
      (data.requests.rows.counts.verifying ?? 0) +
      (data.requests.rows.counts["in-progress"] ?? 0)
    : null;

  return (
    <div className="cp-stack">
      <SelfAssessedNotice />
      <div className="cp-kpis">
        <Kpi label="Reviewed" value={counts.reviewed} detail="Signed off with a review date" />
        <Kpi label="Ready for legal review" value={counts.ready_for_legal_review} detail="No further internal work" />
        <Kpi label="In progress" value={counts.in_progress} detail="Work has started" />
        <Kpi label="Needs attention" value={counts.needs_attention} detail="Known gap or open action" />
        <Kpi label="Not assessed" value={counts.not_assessed} detail="No review recorded" />
      </div>
      <div className="cp-kpis cp-kpis-secondary">
        <Kpi label="Open incidents" value={openIncidents ?? "—"} detail={openIncidents == null ? "Incident table unavailable" : "Not resolved"} />
        <Kpi label="Open accessibility findings" value={openFindings ?? "—"} detail={openFindings == null ? "Findings table unavailable" : "Open or in progress"} />
        <Kpi label="Requests awaiting action" value={awaiting ?? "—"} detail={awaiting == null ? "Requests table unavailable" : "Received, verifying or in progress"} />
        <Kpi label="Published documents" value={data.effective.filter((item) => item.category === "legal").length} detail="Versioned legal pages" />
      </div>

      <Panel
        title="Status definitions"
        description="These are the only statuses this console records. Nothing is derived into a compliance claim."
      >
        <ul className="cp-legend">
          {COMPLIANCE_STATUSES.map((status) => (
            <li key={status}>
              <StatusBadge status={status} />
              <span>{STATUS_LABEL[status]}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Checklist by area" description="Every item carries the fact it was written against. A review row is only stored when a person saves one.">
        <div className="cp-checklist">
          {data.effective.map((item) => (
            <article key={item.id} className="cp-check-row">
              <div>
                <b>{item.title}</b>
                <p>{item.detail}</p>
                {item.fact && <small>{item.fact}</small>}
              </div>
              <div className="cp-check-meta">
                <StatusBadge status={item.status} />
                <Badge tone="neutral">{item.category}</Badge>
                <small>{item.owner ? `Owner: ${item.owner}` : "No owner recorded"}</small>
                <small>{item.lastReviewedAt ? `Reviewed ${new Date(item.lastReviewedAt).toLocaleDateString()}` : "Never reviewed"}</small>
              </div>
            </article>
          ))}
        </div>
      </Panel>
    </div>
  );
}
