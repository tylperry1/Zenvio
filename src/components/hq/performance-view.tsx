"use client";
import { useState } from "react";
import { department as departmentMeta, director as directorMeta } from "@/lib/hq/registry";
import { hqPost } from "./client";
import type { PerformancePayload } from "./types";
import { HqMarkdown } from "./markdown";
import {
  duration,
  HqBadge,
  HqEmpty,
  HqFlash,
  HqHeading,
  HqKpi,
  HqPanel,
  HqTime,
} from "./ui";
import { Icon } from "../icons";

export function PerformanceView({
  data,
  reload,
}: {
  data: PerformancePayload;
  reload: () => Promise<void>;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const departments = data.performance.departments;
  const completed = departments.reduce((sum, item) => sum + item.tasks.completed, 0);
  const failed = departments.reduce((sum, item) => sum + item.executions.failed, 0);
  const deliverables = departments.reduce((sum, item) => sum + item.deliverables, 0);
  const windows = departments.map((item) => item.executions.averageDurationMs).filter((value): value is number => value !== null);
  const average = windows.length
    ? Math.round(windows.reduce((sum, value) => sum + value, 0) / windows.length)
    : null;

  async function generate(kind: "daily" | "weekly" | "monthly") {
    setPending(kind);
    setError(null);
    setNotice(null);
    try {
      await hqPost({ action: "report", kind });
      setNotice(`${kind[0].toUpperCase()}${kind.slice(1)} report generated.`);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The report could not be generated.");
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <HqHeading
        eyebrow="Performance & reporting"
        title="Director performance"
        description={`Measured over the last ${data.performance.windowDays} days from recorded tasks and executions. Acquisition, support-SLA and infrastructure-cost sources appear as not connected.`}
        actions={
          <>
            <button
              type="button"
              className="hq-button subtle"
              disabled={pending !== null}
              onClick={() => void generate("daily")}
            >
              {pending === "daily" ? "Generating…" : "Daily briefing"}
            </button>
            <button
              type="button"
              className="hq-button subtle"
              disabled={pending !== null}
              onClick={() => void generate("weekly")}
            >
              {pending === "weekly" ? "Generating…" : "Weekly report"}
            </button>
            <button
              type="button"
              className="hq-button primary"
              disabled={pending !== null}
              onClick={() => void generate("monthly")}
            >
              <Icon name="file" size={15} />
              {pending === "monthly" ? "Generating…" : "Monthly report"}
            </button>
          </>
        }
      />

      <HqFlash error={error} notice={notice} onDismiss={() => { setError(null); setNotice(null); }} />

      <div className="hq-kpis">
        <HqKpi label="Tasks completed" value={completed} detail={`Last ${data.performance.windowDays} days`} icon="check" tone="success" />
        <HqKpi label="Deliverables" value={deliverables} detail="Documents produced" icon="file" />
        <HqKpi label="Failed executions" value={failed} detail="Recorded failures" icon="alert" tone={failed ? "danger" : "neutral"} />
        <HqKpi label="Average execution" value={duration(average)} detail="Completed runs only" icon="clock" />
      </div>

      <div className="hq-perf-grid">
        {departments.map((item) => {
          const meta = departmentMeta(item.department);
          const rate = item.tasks.total
            ? Math.round((item.tasks.completed / item.tasks.total) * 100)
            : 0;
          return (
            <article
              className="hq-perf-card"
              key={item.department}
              style={{ ["--perf-accent" as string]: item.accent }}
            >
              <header>
                <div>
                  <span>{meta.name}</span>
                  <h3>{item.agentName}</h3>
                </div>
                <HqBadge tone="info">{rate}% complete</HqBadge>
              </header>
              <dl>
                <div>
                  <dt>Tasks</dt>
                  <dd>{item.tasks.total}</dd>
                </div>
                <div>
                  <dt>Completed</dt>
                  <dd>{item.tasks.completed}</dd>
                </div>
                <div>
                  <dt>Blocked</dt>
                  <dd>{item.tasks.blocked}</dd>
                </div>
                <div>
                  <dt>Approvals</dt>
                  <dd>{item.tasks.awaitingApproval}</dd>
                </div>
                <div>
                  <dt>Deliverables</dt>
                  <dd>{item.deliverables}</dd>
                </div>
                <div>
                  <dt>Avg. run</dt>
                  <dd>{duration(item.executions.averageDurationMs)}</dd>
                </div>
              </dl>
              <p className="hq-perf-measures">
                {directorMeta(item.department).measures.join(" · ")}
              </p>
              <p className="hq-muted">
                Last completion <HqTime value={item.lastCompletedAt} />
              </p>
            </article>
          );
        })}
      </div>

      <div className="hq-columns">
        <HqPanel title="Executive reports" description="Stored reports, newest first.">
          {data.reports.length ? (
            <div className="hq-deliverables">
              {data.reports.map((report) => (
                <details className="hq-report" key={report.id}>
                  <summary>
                    {report.title} · {report.periodStart} → {report.periodEnd}
                    <small>
                      <HqTime value={report.generatedAt} />
                    </small>
                  </summary>
                  <HqMarkdown source={report.bodyMd} />
                </details>
              ))}
            </div>
          ) : (
            <HqEmpty icon="file" title="No reports yet">
              Generate a briefing. Reports are assembled from recorded rows and name every
              missing integration.
            </HqEmpty>
          )}
        </HqPanel>

        <HqPanel title="Recent activity" description="Company-wide recorded events.">
          {data.activity.length ? (
            <ol className="hq-timeline">
              {data.activity.map((entry) => (
                <li key={entry.id}>
                  <span className="hq-timeline-dot" aria-hidden="true" />
                  <div>
                    <p>{entry.summary}</p>
                    <small>
                      <HqTime value={entry.createdAt} />
                      {entry.agentName ? ` · ${entry.agentName}` : ""}
                    </small>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <HqEmpty icon="clock" title="No activity recorded" />
          )}
        </HqPanel>
      </div>

      <HqPanel title="Measurement gaps" description="What HQ cannot prove yet.">
        <ul className="hq-rules">
          <li>Acquisition cost, traffic and conversion attribution are not connected.</li>
          <li>Support resolution times and customer-satisfaction scores are not connected.</li>
          <li>Infrastructure spend has no connected billing source.</li>
          <li>Deployment and error-tracking signals are not connected; Technology reports internal health only.</li>
        </ul>
        <p className="hq-muted">
          Connect these sources in Zenvio before treating any department measure as
          complete.
        </p>
      </HqPanel>
    </>
  );
}
