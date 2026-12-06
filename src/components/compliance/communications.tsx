import { Badge, Panel } from "@/components/ds";
import type { ComplianceSnapshot } from "./data";
import { ItemReviewForm } from "./controls";
import { StatusBadge, Unavailable } from "./ui";

export function CommunicationsSection({ data }: { data: ComplianceSnapshot }) {
  const items = data.effective.filter((item) => item.category === "communications");
  const consents = data.consents;

  return (
    <div className="cp-stack">
      <Panel
        title="Consent records"
        description="Per phone number and per scope. A send is blocked when the matching scope is missing."
      >
        {!consents.ok ? (
          <Unavailable title="Consent records" error={consents.error} />
        ) : consents.rows.length === 0 ? (
          <p className="cp-note">No consent records yet.</p>
        ) : (
          <div className="ds-table-wrap">
            <table className="ds-table">
              <thead>
                <tr>
                  <th scope="col">Scope</th>
                  <th scope="col">Status</th>
                  <th scope="col">Records</th>
                </tr>
              </thead>
              <tbody>
                {consents.rows.map((row) => (
                  <tr key={`${row.scope}-${row.status}`}>
                    <td>{row.scope}</td>
                    <td>
                      <Badge tone={row.status === "opted_in" ? "success" : "danger"}>{row.status}</Badge>
                    </td>
                    <td>{row.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="cp-note">
          Appointment consent is never treated as marketing consent. STOP opts out of all three scopes; START restores
          transactional and appointment only.
        </p>
      </Panel>

      <Panel
        title="Known gaps"
        description="Verified in the codebase. These stay “Needs attention” until the software changes — a status change alone is not a fix."
      >
        <ul className="cp-facts">
          <li>
            <b>No automated HELP reply</b>
            <span>The Telnyx inbound handler records STOP and START but has no HELP branch, so the published terms do not promise one.</span>
          </li>
          <li>
            <b>No one-click email unsubscribe</b>
            <span>No List-Unsubscribe header or link exists; the terms disclose contacting hello@gozenvio.com instead.</span>
          </li>
        </ul>
      </Panel>

      <Panel title="Review state" description="Owner and review date for each communications control.">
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
