"use client";
import Link from "next/link";
import { hqPost } from "./client";
import type { HealthPayload } from "./types";
import {
  HqBadge,
  HqFlash,
  HqHeading,
  HqPanel,
  HqStatus,
  HqTime,
  useAction,
} from "./ui";

export function HealthView({
  data,
  reload,
}: {
  data: HealthPayload;
  reload: () => Promise<void>;
}) {
  const { health, gateway, settings } = data;
  const action = useAction();
  const workerAge = health.workerLastRunAt
    ? Math.floor((Date.now() - new Date(health.workerLastRunAt).getTime()) / 60000)
    : null;

  return (
    <>
      <HqHeading
        eyebrow="Administration"
        title="System health"
        description="Internal database, queue and worker state. This is not a production monitoring guarantee and does not claim external uptime."
        actions={
          <>
            <HqStatus
              status={health.database ? "idle" : "blocked"}
              label={health.database ? "HQ records reachable" : "HQ records unavailable"}
              tone={health.database ? "success" : "danger"}
            />
            <button
              type="button"
              className="hq-button"
              disabled={action.pending === "worker"}
              onClick={() =>
                action.run(
                  "worker",
                  async () => {
                    await hqPost({ action: "worker" });
                    await reload();
                  },
                  "Worker run completed.",
                )
              }
            >
              {action.pending === "worker" ? "Running…" : "Run worker now"}
            </button>
          </>
        }
      />

      <HqFlash error={action.error} notice={action.notice} />

      <div className="hq-kpis">
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Queue</span></div>
          <strong>{health.queued}</strong>
          <p>{health.running} running · {health.staleRunning} stale leases</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Failures (24h)</span></div>
          <strong>{health.failed24h}</strong>
          <p>Execution rows marked failed</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Worker last run</span></div>
          <strong>{workerAge === null ? "Never" : `${workerAge}m`}</strong>
          <p><HqTime value={health.workerLastRunAt} /></p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Approvals</span></div>
          <strong>{health.pendingApprovals}</strong>
          <p>Pending CEO decisions</p>
        </article>
      </div>

      <div className="hq-columns">
        <HqPanel title="Runtime" description="Read from HQ tables at request time.">
          <dl className="hq-dl">
            <dt>Database</dt>
            <dd>{health.database ? "Reachable" : "Unavailable"}</dd>
            <dt>Migrations applied</dt>
            <dd>{health.migrationCount ?? "unknown"}</dd>
            <dt>Latest migration</dt>
            <dd><HqTime value={health.latestMigrationAt} /></dd>
            <dt>Worker error</dt>
            <dd>{health.workerLastError || "None recorded"}</dd>
            <dt>Directors paused</dt>
            <dd>{health.pausedAgents} of {health.totalAgents}</dd>
            <dt>AI</dt>
            <dd>
              {gateway.ready ? `${gateway.activeProvider} · ${gateway.activeModel}` : "No free capacity ready"}
            </dd>
            <dt>Workforce</dt>
            <dd>{settings.emergency_stop ? "Emergency stop" : settings.workforce_status}</dd>
            <dt>Read at</dt>
            <dd><HqTime value={health.now} /></dd>
          </dl>
        </HqPanel>

        <HqPanel title="What this does not cover" description="Be explicit about missing signals.">
          <ul className="hq-rules">
            <li>Vercel deployment status and runtime errors are not connected.</li>
            <li>Neon database metrics (storage, connections) are not connected.</li>
            <li>External uptime and latency monitoring are not connected.</li>
            <li>GitHub deployment verification is not connected.</li>
            <li>Free-tier provider status pages are not polled; only HQ usage and cooldowns are shown.</li>
          </ul>
          <div className="hq-control-row">
            <Link className="hq-button" href="/hq/providers">AI providers & usage</Link>
            <Link className="hq-button ghost" href="/hq/settings">Workforce controls</Link>
          </div>
        </HqPanel>
      </div>
    </>
  );
}
