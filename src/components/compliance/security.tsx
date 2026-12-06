import { Kpi, Panel } from "@/components/ds";
import type { ComplianceSnapshot } from "./data";
import { ItemReviewForm } from "./controls";
import { StatusBadge, Unavailable } from "./ui";

export function SecuritySection({ data }: { data: ComplianceSnapshot }) {
  const items = data.effective.filter((item) => item.category === "security");
  const audit = data.audit;

  return (
    <div className="cp-stack">
      <div className="cp-kpis">
        <Kpi
          label="Admin actions (7 days)"
          value={audit.ok ? audit.rows : "—"}
          detail={audit.ok ? "Rows in private.admin_audit_log" : "Audit table unavailable"}
        />
        <Kpi label="Controls tracked" value={items.length} detail="Each with an owner and review date" />
        <Kpi
          label="Reviewed controls"
          value={items.filter((item) => item.status === "reviewed").length}
          detail="Signed off internally"
        />
      </div>
      {!audit.ok && <Unavailable title="Audit log counts" error={audit.error} />}

      <Panel
        title="Controls"
        description="These are the controls this repository actually implements. A review records whether they still hold — it is not a security certification."
      >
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

      <Panel title="What is intentionally not claimed" description="Do not add these to customer-facing text without evidence.">
        <ul className="cp-facts">
          <li>
            <b>No certifications</b>
            <span>No SOC 2, ISO 27001 or HIPAA attestation is held, so none is stated anywhere.</span>
          </li>
          <li>
            <b>No fixed breach window</b>
            <span>Notification is “without undue delay and as required by law”, not a made-up hour count.</span>
          </li>
          <li>
            <b>No uptime guarantee</b>
            <span>Historical uptime is only shown where monitoring data exists.</span>
          </li>
        </ul>
      </Panel>
    </div>
  );
}
