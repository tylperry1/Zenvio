import { Notice, Panel } from "@/components/ds";
import type { ComplianceSnapshot } from "./data";
import { IncidentPanel, ItemReviewForm } from "./controls";
import { StatusBadge, Unavailable } from "./ui";

export function IncidentsSection({ data }: { data: ComplianceSnapshot }) {
  const incidents = data.incidents;
  const items = data.effective.filter((item) => item.category === "incidents");

  return (
    <div className="cp-stack">
      <Notice tone="warning">
        <b>Notification is a human decision.</b> Ticking “notification may be required” records a question, not a legal
        conclusion. Whether a regulator, customer or individual must be told depends on the facts and the law that
        applies — record the decision and the reason.
      </Notice>
      <Panel
        title="Incidents"
        description="Assessment, containment and resolution. Dates are stored, not inferred."
      >
        {!incidents.ok ? (
          <Unavailable title="Incident records" error={incidents.error} />
        ) : (
          <IncidentPanel incidents={incidents.rows} />
        )}
      </Panel>

      <Panel title="Process review" description="The response process itself needs an owner and a review date.">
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
