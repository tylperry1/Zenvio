"use client";
import Link from "next/link";
import type { PermissionsPayload } from "./types";
import { HqBadge, HqHeading, HqPanel, HqStatus } from "./ui";

export function PermissionsView({ data }: { data: PermissionsPayload }) {
  const { directors, departments, tools, capabilities, settings } = data;
  return (
    <>
      <HqHeading
        eyebrow="Administration"
        title="Permissions & autonomy"
        description="The backend enforces tool allowlists, restricted actions and the $0 AI budget. Hiding a button is never the control."
        actions={
          <HqStatus
            status={settings.workforce_status}
            label={settings.emergency_stop ? "Emergency stop" : `${settings.workforce_status} workforce`}
            tone={settings.emergency_stop ? "danger" : settings.workforce_status === "active" ? "success" : "warning"}
          />
        }
      />

      <div className="hq-columns">
        <HqPanel title="Directors and tool access" description="Five fixed identities. No additional AI employee can be created.">
          <div className="hq-stack">
            {directors.map((director) => {
              const meta = departments.find((item) => item.slug === director.department);
              return (
                <article className="hq-agent-card" key={director.id}>
                  <div className="hq-agent-top">
                    <div>
                      <b>{director.name}</b>
                      <p className="hq-list-meta">{director.title}</p>
                    </div>
                    <HqBadge tone="neutral">{meta?.name || director.department}</HqBadge>
                  </div>
                  <div className="hq-chip-row">
                    {director.tools.map((tool) => (
                      <HqBadge key={tool} tone="info">{tool}</HqBadge>
                    ))}
                  </div>
                  <p className="hq-muted">{director.jobDescription}</p>
                </article>
              );
            })}
          </div>
        </HqPanel>

        <div className="hq-stack">
          <HqPanel title="CEO-only authority" description="These are never delegated to a director.">
            <ul className="hq-rules">
              {capabilities.map((capability) => (
                <li key={capability}>{capability}</li>
              ))}
            </ul>
          </HqPanel>
          <HqPanel title="Automatic controls" description="Applied without a button press.">
            <ul className="hq-rules">
              <li>Paid AI providers and off-allowlist models are rejected.</li>
              <li>Restricted intents become approvals; nothing external is executed.</li>
              <li>Duplicate active executions are prevented by a unique index.</li>
              <li>Audit rows reject updates and deletes.</li>
              <li>Every HQ route re-checks the verified master administrator.</li>
              <li>Mutations are same-origin and rate limited.</li>
            </ul>
          </HqPanel>
        </div>
      </div>

      <HqPanel title="Internal tools" description="Only these functions are reachable from an execution." flush>
        <div className="hq-table-wrap">
          <table className="hq-table">
            <thead>
              <tr>
                <th>Tool</th>
                <th>Department</th>
                <th>Mutates</th>
                <th>Purpose</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((tool) => (
                <tr key={tool.key}>
                  <td><code>{tool.key}</code></td>
                  <td>{tool.department || "shared"}</td>
                  <td>
                    <HqBadge tone={tool.mutates ? "warning" : "success"}>
                      {tool.mutates ? "Writes HQ records" : "Read-only"}
                    </HqBadge>
                  </td>
                  <td className="hq-cell-wrap">{tool.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </HqPanel>

      <p className="hq-muted">
        Pause, resume, emergency stop and provider configuration live in{" "}
        <Link className="hq-link" href="/hq/settings">Settings</Link>. Approval decisions live in{" "}
        <Link className="hq-link" href="/hq/approvals">Approvals</Link>.
      </p>
    </>
  );
}
