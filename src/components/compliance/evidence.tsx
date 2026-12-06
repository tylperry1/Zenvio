import { Panel } from "@/components/ds";
import type { ComplianceSnapshot } from "./data";
import { EvidenceForm, RemoveEvidence } from "./controls";
import { StatusBadge, Unavailable, formatDateTime } from "./ui";

export function EvidenceSection({ data }: { data: ComplianceSnapshot }) {
  const evidence = data.evidence;
  const titles = new Map(data.effective.map((item) => [item.id, item.title]));

  return (
    <div className="cp-stack">
      <Panel
        title="Add evidence"
        description="A reference, not an upload. Link the document, scan, commit, ticket or decision that supports an assessment."
      >
        <EvidenceForm items={data.effective} />
      </Panel>

      <Panel
        title="Recorded evidence"
        description="Evidence is associated with a checklist item. Removing a row removes the reference, not the underlying record."
        flush
      >
        {!evidence.ok ? (
          <div className="cp-pad">
            <Unavailable title="Evidence" error={evidence.error} />
          </div>
        ) : evidence.rows.length === 0 ? (
          <div className="cp-pad">
            <p className="cp-note">No evidence recorded yet. An assessment without a reference is an opinion.</p>
          </div>
        ) : (
          <div className="ds-table-wrap">
            <table className="ds-table">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Label</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Added</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {evidence.rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <b>{row.item_id ? titles.get(row.item_id) ?? row.item_id : "General"}</b>
                    </td>
                    <td>{row.label}</td>
                    <td>
                      <code>{row.reference}</code>
                    </td>
                    <td>{formatDateTime(row.created_at)}</td>
                    <td>
                      <RemoveEvidence id={row.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Review state" description="Evidence collection itself is a control.">
        <div className="cp-review-list">
          {data.effective
            .filter((item) => item.category === "evidence")
            .map((item) => (
              <article key={item.id} className="cp-review">
                <header>
                  <div>
                    <b>{item.title}</b>
                    <p>{item.detail}</p>
                    {item.fact && <small>{item.fact}</small>}
                  </div>
                  <StatusBadge status={item.status} />
                </header>
              </article>
            ))}
        </div>
      </Panel>
    </div>
  );
}
