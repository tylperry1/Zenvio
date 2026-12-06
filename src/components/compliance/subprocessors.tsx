import Link from "next/link";
import { Panel } from "@/components/ds";
import { subprocessors } from "@/lib/legal/documents";
import type { ComplianceSnapshot } from "./data";
import { ItemReviewForm } from "./controls";
import { StatusBadge } from "./ui";

export function SubprocessorsSection({ data }: { data: ComplianceSnapshot }) {
  const active = subprocessors.blocks.find((block) => block.table?.head[0] === "Provider")?.table;
  const retention = subprocessors.blocks.find((block) => block.table?.head[0] === "Data" && block.table.head[1] === "Retention")?.table;
  const items = data.effective.filter((item) => item.category === "subprocessors");

  return (
    <div className="cp-stack">
      <Panel
        title="Active providers"
        description="Read from the published Subprocessors page — the document is the source of truth. Update the document when a provider changes; this console does not maintain a second list."
        actions={<Link href="/subprocessors">Open the published page</Link>}
      >
        {active ? (
          <div className="ds-table-wrap">
            <table className="ds-table">
              <thead>
                <tr>
                  {active.head.map((cell) => (
                    <th key={cell} scope="col">
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {active.rows.map((row) => (
                  <tr key={row.join("|")}>
                    {row.map((cell) => (
                      <td key={cell}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="cp-note">The published page has no provider table.</p>
        )}
      </Panel>

      <Panel title="Retention schedule" description="Published retention, including the analytics window.">
        {retention ? (
          <div className="ds-table-wrap">
            <table className="ds-table">
              <thead>
                <tr>
                  {retention.head.map((cell) => (
                    <th key={cell} scope="col">
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {retention.rows.map((row) => (
                  <tr key={row.join("|")}>
                    {row.map((cell) => (
                      <td key={cell}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="cp-note">No retention table found in the published page.</p>
        )}
      </Panel>

      <Panel title="Review state" description="Confirm the list still matches the providers in production before each release.">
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
