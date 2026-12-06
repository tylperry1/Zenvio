import { Badge, Panel } from "@/components/ds";
import { healthReport } from "@/lib/analytics/reports";
import { SectionNote, SplitPanels } from "./ui";

const toneFor = (severity: string) =>
  severity === "critical" ? "danger" : severity === "high" ? "warning" : severity === "medium" ? "neutral" : "neutral";

export async function HealthSection() {
  const report = await healthReport();
  return (
    <>
      <SectionNote>{report.note}</SectionNote>
      <SplitPanels>
        <Panel title="API" description="Measured by this request's own database round trip.">
          <p className="an-note" style={{ fontSize: 22, fontWeight: 700, color: "var(--text-primary)" }}>
            <Badge tone={report.api.status === "ok" ? "success" : report.api.status === "degraded" ? "warning" : "danger"} dot>
              {report.api.status}
            </Badge>{" "}
            {report.api.latencyMs === null ? "no response" : `${report.api.latencyMs} ms`}
          </p>
          <p className="an-note">Uptime percentage is not shown: the platform does not yet keep historical probe samples.</p>
        </Panel>
        <Panel title="Database">
          <p className="an-note" style={{ fontSize: 22, fontWeight: 700, color: "var(--text-primary)" }}>
            {report.database.latencyMs === null ? "Unavailable" : `${report.database.latencyMs} ms`}
          </p>
          <p className="an-note">Migrations applied: {report.database.appliedMigrations ?? "unknown"}</p>
          <p className="an-note">Latest migration: {report.migration.latest ?? "none recorded"}</p>
        </Panel>
      </SplitPanels>
      <SplitPanels>
        <Panel title="Incidents (24 hours)" description="Failures recorded by the platform itself.">
          <ul className="an-note" style={{ display: "grid", gap: 8 }}>
            {report.incidents24h.map((row) => (
              <li key={row.severity}>
                <Badge tone={toneFor(row.severity)}>{row.severity}</Badge> {row.count} in the last 24 hours
              </li>
            ))}
          </ul>
          <p className="an-note">
            Webhook failures: {report.webhook.failed24h} · Background jobs: {report.jobs.failed24h} · Email failures:{" "}
            {report.delivery.emailFailed24h} · SMS failures: {report.delivery.smsFailed24h}
          </p>
        </Panel>
        <Panel title="What is not monitored" description="Stated plainly so no one mistakes absence for health.">
          <ul className="an-note">
            <li>Per-route latency and error rates are only recorded where a route reports them.</li>
            <li>Email and SMS delivery confirmations exist only for providers that send webhooks.</li>
            <li>No synthetic probes run against the public site on a schedule yet.</li>
          </ul>
        </Panel>
      </SplitPanels>
      <Panel title="Recorded incidents" description="Newest first, with diagnostic context and no secrets.">
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Severity</th>
                <th scope="col">Kind</th>
                <th scope="col">Route</th>
                <th scope="col" className="an-num">
                  Status
                </th>
                <th scope="col" className="an-num">
                  Time
                </th>
                <th scope="col">Detail</th>
              </tr>
            </thead>
            <tbody>
              {report.incidents.length ? (
                report.incidents.map((incident) => (
                  <tr key={incident.id}>
                    <td>{new Date(incident.occurredAt).toLocaleString()}</td>
                    <td>
                      <Badge tone={toneFor(incident.severity)}>{incident.severity}</Badge>
                    </td>
                    <td>{incident.kind}</td>
                    <td>{incident.route || "—"}</td>
                    <td className="an-num">{incident.statusCode ?? "—"}</td>
                    <td className="an-num">{incident.durationMs === null ? "—" : `${incident.durationMs} ms`}</td>
                    <td>
                      <span className="an-code">{incident.detail}</span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7}>No incidents recorded in the last 7 days.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
