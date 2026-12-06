"use client";
import Link from "next/link";
import type { SupportPayload } from "./types";
import { HqBadge, HqEmpty, HqHeading, HqPanel, HqStatus, HqTime } from "./ui";

export function SupportView({ data }: { data: SupportPayload }) {
  const { support } = data;
  const tone = (status: string) =>
    ["resolved", "closed"].includes(status)
      ? "success"
      : ["escalated", "waiting_internal"].includes(status)
        ? "danger"
        : status === "waiting_customer"
          ? "warning"
          : "info";

  return (
    <>
      <HqHeading
        eyebrow="Operations"
        title="Support Center"
        description="Read-only visibility into the real Zenvio support queue. Customer identities, emails and message bodies are never loaded into HQ."
        actions={
          <HqStatus
            status="idle"
            label={support.connected ? `${support.open} open tickets` : "Queue unavailable"}
            tone={!support.connected ? "warning" : support.breached ? "danger" : "success"}
          />
        }
      />

      {!support.connected && (
        <div className="hq-banner warning" role="status">
          <div>
            <b>Support records could not be read.</b>
            <p>{support.note}</p>
          </div>
        </div>
      )}

      <div className="hq-kpis">
        {[
          ["Open", support.open, "Not resolved or closed"],
          ["Escalated", support.escalated, "Escalation level above zero"],
          ["SLA breached", support.breached, "Resolve SLA passed and still open"],
          ["Created (7 days)", support.created7d, "New tickets this week"],
          ["Closed (7 days)", support.resolved7d, "Closed this week"],
          ["Oldest open", support.oldestOpenAt ? new Date(support.oldestOpenAt).toISOString().slice(0, 10) : "—", "First opened"],
        ].map(([label, value, detail]) => (
          <article className="hq-kpi" key={String(label)}>
            <div className="hq-kpi-top"><span>{label}</span></div>
            <strong>{value}</strong>
            <p>{detail}</p>
          </article>
        ))}
      </div>

      <div className="hq-columns">
        <HqPanel
          title="Open queue"
          description="Oldest activity first. Use the admin support center for replies and assignment."
          flush
          actions={<Link className="hq-link" href="/admin/support">Admin support</Link>}
        >
          {support.tickets.length ? (
            <div className="hq-table-wrap">
              <table className="hq-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th>Last activity</th>
                  </tr>
                </thead>
                <tbody>
                  {support.tickets.map((ticket) => (
                    <tr key={ticket.id}>
                      <td className="hq-cell-wrap">
                        <b>{ticket.subject || "No subject"}</b>
                        {ticket.tags.length ? (
                          <span className="hq-cell-note">{ticket.tags.join(" · ")}</span>
                        ) : null}
                        {ticket.escalated ? (
                          <span className="hq-cell-danger">Escalated</span>
                        ) : null}
                      </td>
                      <td>
                        <HqBadge tone={tone(ticket.status)}>
                          {ticket.status.replaceAll("_", " ")}
                        </HqBadge>
                      </td>
                      <td>{ticket.priority}</td>
                      <td><HqTime value={ticket.updatedAt} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="hq-panel-body">
              <HqEmpty icon="message" title={support.connected ? "No open tickets" : "Support is not connected"}>
                {support.connected
                  ? "The queue is clear at the last read."
                  : support.note}
              </HqEmpty>
            </div>
          )}
        </HqPanel>

        <HqPanel title="What HQ can and cannot do" description="Support operations boundary.">
          <ul className="hq-rules">
            <li><b>Reads aggregates</b> and ticket subjects only — no customer PII.</li>
            <li><b>Operations can plan</b> process improvements and staffing models.</li>
            <li><b>No replies are sent</b> from HQ. Customer communications require CEO approval and the admin support tools.</li>
            <li><b>No refunds</b> or account changes are performed by a director.</li>
            <li><b>Resolution-time metrics</b> need a completed-ticket export; they are not inferred here.</li>
          </ul>
          <p className="hq-muted">{support.note}</p>
          <div className="hq-control-row">
            <Link className="hq-button" href="/hq/departments/operations">
              Operations director
            </Link>
            <Link className="hq-button ghost" href="/hq/tasks?department=operations">
              Operations tasks
            </Link>
          </div>
        </HqPanel>
      </div>
    </>
  );
}
