"use client";
import Link from "next/link";
import { useState } from "react";
import { department as departmentMeta } from "@/lib/hq/registry";
import { hqPost } from "./client";
import type { OverviewPayload } from "./types";
import {
  HqBadge,
  HqEmpty,
  HqFlash,
  HqHeading,
  HqKpi,
  HqPanel,
  HqStatus,
  HqTime,
  HqToolbar,
  useAction,
} from "./ui";
import { AgentCard } from "./agent-card";
import { HqMarkdown } from "./markdown";
import { Icon } from "../icons";

type CommandOutcome = {
  department?: string;
  kind: "assignment" | "conversation" | "briefing";
  requiresApproval?: boolean;
  threadKey?: string;
  taskId?: string;
  text?: string;
  messageId?: string;
};

type CommandExecution = {
  claimed: boolean;
  outcome: string | null;
  reason: string | null;
} | null;

const examples = [
  "Marketing, develop a campaign to acquire 25 new customers.",
  "Technology, audit the current Zenvio platform.",
  "Operations, review our customer onboarding process.",
  "Finance, prepare a monthly financial performance report.",
];

export function CommandCenter({
  data,
  reload,
}: {
  data: OverviewPayload;
  reload: () => Promise<void>;
}) {
  const { overview, gateway } = data;
  const { settings, counts, agents, objectives, approvals, recentActivity, latestReport } =
    overview;
  const action = useAction();
  const [text, setText] = useState("");
  const [outcome, setOutcome] = useState<CommandOutcome | null>(null);
  const [execution, setExecution] = useState<CommandExecution>(null);
  const [sending, setSending] = useState(false);

  const departmentLabel = (outcome: CommandOutcome) =>
    outcome.department
      ? departmentMeta(outcome.department as never).name
      : "The director";

  function conversationSummary(
    outcome: CommandOutcome,
    execution: CommandExecution,
  ) {
    const name = departmentLabel(outcome);
    if (execution?.outcome === "completed")
      return `${name} replied. The answer is saved in the direct conversation.`;
    if (execution?.outcome === "waiting")
      return `${name} is waiting for free AI capacity. The reply is saved and appears in the thread when it completes.`;
    if (execution?.outcome === "blocked")
      return `${name} is blocked: ${execution.reason || "an obstacle needs your decision"}.`;
    if (execution?.outcome === "failed")
      return `${name} could not reply: ${execution.reason || "the request failed"}.`;
    return `${name} received the message. A reply is queued.`;
  }

  function assignmentSummary(
    outcome: CommandOutcome,
    execution: CommandExecution,
  ) {
    const name = departmentLabel(outcome);
    if (outcome.requiresApproval)
      return `${name} recorded the assignment. It carries a restricted intent, so it is waiting in Approvals.`;
    if (execution?.outcome === "completed")
      return `${name} completed the assignment. The deliverable is in the department workspace.`;
    if (execution?.outcome === "waiting")
      return `${name} is waiting for free AI capacity. The work stays queued.`;
    if (execution?.outcome === "failed" || execution?.outcome === "blocked")
      return `${name} could not complete it: ${execution?.reason || execution?.outcome}.`;
    return `${name} received the assignment. Execution is queued.`;
  }

  const running = (counts.tasks.running || 0) + (counts.tasks.assigned || 0);
  const queued = counts.tasks.queued || 0;
  const paused = settings.workforce_status !== "active" || settings.emergency_stop;
  const revenue = overview.finance.revenue;
  const mrr =
    revenue.connected && revenue.mrrCents !== null
      ? new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: revenue.currencies[0] || "USD",
          maximumFractionDigits: 0,
        }).format(revenue.mrrCents / 100)
      : "Not connected";

  async function sendCommand(command: string) {
    if (!command.trim() || sending) return;
    setSending(true);
    setOutcome(null);
    setExecution(null);
    action.setError(null);
    try {
      const response = await hqPost<{
        result: CommandOutcome;
        execution?: CommandExecution;
      }>({ action: "command", text: command, awaitResult: true });
      setOutcome(response.result);
      setExecution(response.execution ?? null);
      setText("");
      await reload();
    } catch (cause) {
      action.setError(
        cause instanceof Error ? cause.message : "The command could not be sent.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <HqHeading
        eyebrow="Executive command center"
        title="Zenvio HQ"
        description="Five directors, one operating record. Assign work in plain language, watch it execute, and approve anything that carries company risk."
        actions={
          <>
            <HqStatus
              status={settings.emergency_stop ? "blocked" : settings.workforce_status}
              label={
                settings.emergency_stop
                  ? "Emergency stop"
                  : settings.workforce_status === "active"
                    ? "Workforce operating"
                    : "Workforce paused"
              }
              tone={settings.emergency_stop ? "danger" : paused ? "warning" : "success"}
            />
            <Link className="hq-button subtle" href="/hq/office">
              <Icon name="grid" size={15} /> Virtual office
            </Link>
          </>
        }
      />

      {paused && (
        <div className="hq-banner warning" role="status">
          <div>
            <b>
              {settings.emergency_stop
                ? "Emergency stop is active."
                : "The AI workforce is paused."}
            </b>
            <p>
              Queued work is preserved and will not execute until the workforce is
              resumed. {settings.emergency_stop ? "Dispatch is fully halted." : ""}
            </p>
          </div>
          <Link href="/hq/settings" className="hq-button sm">
            Resume in settings
          </Link>
        </div>
      )}

      <section className="hq-command">
        <div className="hq-command-copy">
          <span className="hq-command-eyebrow">CEO command</span>
          <h2>What should the company do next?</h2>
          <p>
            The department is resolved from your words. A restricted intent — spending,
            refunds, deployments, billing, customer records — becomes an approval request
            instead of execution.
          </p>
        </div>
        <form
          className="hq-command-form"
          onSubmit={(event) => {
            event.preventDefault();
            void sendCommand(text);
          }}
        >
          <textarea
            aria-label="Command for a department director"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Marketing, develop a campaign to acquire 25 new customers."
            rows={3}
            maxLength={4000}
          />
          <div className="hq-command-row">
            <span className="hq-command-hint">
              {gateway.ready
                ? `Free AI ready · ${gateway.activeProvider} ${gateway.activeModel}`
                : "AI capacity unavailable — deterministic work still runs"}
            </span>
            <button
              className="hq-button primary"
              type="submit"
              disabled={sending || text.trim().length < 4}
            >
              {sending ? "Dispatching…" : "Dispatch"}
              {!sending && <Icon name="send" size={15} />}
            </button>
          </div>
        </form>
        <div className="hq-examples">
          {examples.map((example) => (
            <button
              key={example}
              type="button"
              className="hq-example"
              onClick={() => setText(example)}
            >
              {example}
            </button>
          ))}
        </div>
        <HqFlash error={action.error} onDismiss={() => action.setError(null)} />
        {outcome && (
          <div className="hq-outcome" role="status">
            <Icon name="check" size={16} />
            <span>
              {outcome.kind === "briefing"
                ? "Company status compiled from recorded HQ data."
                : outcome.kind === "conversation"
                  ? conversationSummary(outcome, execution)
                  : assignmentSummary(outcome, execution)}
            </span>
            {outcome.kind !== "briefing" && (
              <Link
                href={
                  outcome.requiresApproval
                    ? "/hq/approvals"
                    : `/hq/departments/${outcome.department}#direct-line`
                }
                className="hq-link"
              >
                Open
              </Link>
            )}
          </div>
        )}
        {outcome?.kind === "briefing" && outcome.text && (
          <div className="hq-outcome-report">
            <HqMarkdown source={outcome.text} />
          </div>
        )}
      </section>

      {(overview.compliance.highRisks > 0 ||
        overview.compliance.updatesNeedingReview > 0) && (
        <div className="hq-banner warning" role="status">
          <div>
            <b>Compliance needs attention.</b>
            <p>
              {overview.compliance.highRisks} high or critical risk
              {overview.compliance.highRisks === 1 ? " is" : "s are"} open and{" "}
              {overview.compliance.updatesNeedingReview} regulatory record
              {overview.compliance.updatesNeedingReview === 1 ? " needs" : "s need"} human review.
            </p>
          </div>
          <Link className="hq-link" href="/hq/legal">
            Open compliance
          </Link>
        </div>
      )}

      <div className="hq-kpis">
        <HqKpi
          label="Operating status"
          value={
            settings.emergency_stop
              ? "Stopped"
              : settings.workforce_status === "active"
                ? "Operating"
                : "Paused"
          }
          detail="Autonomous dispatch"
          icon="shield"
          tone={paused ? "warning" : "success"}
        />
        <HqKpi
          label="Active projects"
          value={counts.activeProjects}
          detail={`${counts.objectives} active objectives`}
          icon="layers"
        />
        <HqKpi
          label="Work in motion"
          value={running + queued}
          detail={`${running} executing · ${queued} queued`}
          icon="spark"
        />
        <HqKpi
          label="Awaiting your approval"
          value={counts.pendingApprovals}
          detail="Restricted actions only"
          icon="shield"
          tone={counts.pendingApprovals ? "warning" : "neutral"}
        />
        <HqKpi
          label="Deliverables"
          value={counts.deliverables}
          detail="Recorded documents"
          icon="file"
        />
        <HqKpi
          label="Free AI today"
          value={`${gateway.usedToday.requests}/${gateway.limits.dailyRequests}`}
          detail={`${gateway.usedToday.tokens.toLocaleString()} of ${gateway.limits.dailyTokens.toLocaleString()} tokens · $0.00`}
          icon="sparkles"
          tone={gateway.ready ? "success" : "warning"}
        />
        <HqKpi
          label="Compliance alerts"
          value={
            overview.compliance.highRisks +
            overview.compliance.updatesNeedingReview +
            overview.compliance.overduePolicies
          }
          detail={`${overview.compliance.highRisks} high risks · ${overview.compliance.updatesNeedingReview} source changes · ${overview.compliance.overduePolicies} overdue policies`}
          icon="shield"
          tone={
            overview.compliance.highRisks || overview.compliance.overduePolicies
              ? "warning"
              : "neutral"
          }
        />
        <HqKpi
          label="Reconciled MRR"
          value={mrr}
          detail={
            revenue.connected
              ? `${revenue.activePaidSubscriptions} paid subscriptions`
              : "Awaiting reconciled Stripe data"
          }
          icon="layers"
          tone={revenue.connected ? "success" : "neutral"}
        />
      </div>

      <HqPanel
        title="Department directors"
        description="Exactly five. Each director executes its own work — no extra AI employees are created."
        actions={
          <Link href="/hq/departments" className="hq-link">
            All departments <Icon name="arrow" size={14} />
          </Link>
        }
      >
        <div className="hq-agent-grid">
          {agents.map((agent) => (
            <AgentCard key={agent.id} agent={agent} />
          ))}
        </div>
      </HqPanel>

      <div className="hq-columns">
        <HqPanel
          title="Company objectives"
          description="Set by the CEO, carried by one department."
          actions={<Link className="hq-link" href="/hq/projects">Projects</Link>}
        >
          {objectives.length ? (
            <ul className="hq-list">
              {objectives.map((objective) => (
                <li key={objective.id} className="hq-list-row">
                  <span
                    className="hq-dot"
                    style={{ background: departmentMeta(objective.department).accent }}
                    aria-hidden="true"
                  />
                  <div>
                    <b>{objective.title}</b>
                    <p>
                      {departmentMeta(objective.department).name} ·{" "}
                      {objective.status === "active" ? "Active" : objective.status} ·{" "}
                      Priority {objective.priority}
                    </p>
                  </div>
                  <HqTime value={objective.createdAt} />
                </li>
              ))}
            </ul>
          ) : (
            <HqEmpty
              icon="sparkles"
              title="No objectives yet"
              action={
                <button
                  type="button"
                  className="hq-button sm"
                  onClick={() => {
                    setText(examples[0]);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  Use an example command
                </button>
              }
            >
              Send the first command above. HQ records it as a company objective, a
              project and a task for the owning director.
            </HqEmpty>
          )}
        </HqPanel>

        <HqPanel
          title="Free AI gateway"
          description="Free-tier providers only. Paid provider fallback is blocked."
          actions={<Link className="hq-link" href="/hq/settings">Configure</Link>}
        >
          <div className="hq-gateway">
            <div className="hq-gateway-row">
              <span>Capacity</span>
              <HqBadge tone={gateway.ready ? "success" : "warning"} dot>
                {gateway.ready ? "Ready" : gateway.aiEnabled ? "Unavailable" : "Disabled"}
              </HqBadge>
            </div>
            <div className="hq-gateway-row">
              <span>Active route</span>
              <b>
                {gateway.activeProvider
                  ? `${gateway.activeProvider} · ${gateway.activeModel}`
                  : "None — work is queued"}
              </b>
            </div>
            <div className="hq-gateway-row">
              <span>Primary</span>
              <b>
                {gateway.primary.provider} · {gateway.primary.model}
              </b>
            </div>
            <div className="hq-gateway-row">
              <span>Requests today</span>
              <b>
                {gateway.usedToday.requests} / {gateway.limits.dailyRequests}
              </b>
            </div>
            <div className="hq-gateway-row">
              <span>Tokens today</span>
              <b>
                {gateway.usedToday.tokens.toLocaleString()} /{" "}
                {gateway.limits.dailyTokens.toLocaleString()}
              </b>
            </div>
            <div className="hq-gateway-row">
              <span>Paid providers</span>
              <HqBadge tone="success" dot>
                Blocked by policy
              </HqBadge>
            </div>
            <div className="hq-gateway-row">
              <span>AI spend ceiling</span>
              <b>$0.00</b>
            </div>
            {gateway.providers
              .filter((provider) => provider.quotaLimitedUntil)
              .map((provider) => (
                <p className="hq-mini-warning" key={provider.provider}>
                  {provider.label} paused after a rate limit until{" "}
                  <HqTime value={provider.quotaLimitedUntil} />
                </p>
              ))}
          </div>
        </HqPanel>
      </div>

      <div className="hq-columns">
        <HqPanel
          title="Recent company activity"
          description="Every entry is a recorded event."
          actions={<Link className="hq-link" href="/hq/performance">Reports</Link>}
        >
          {recentActivity.length ? (
            <ol className="hq-timeline">
              {recentActivity.map((entry) => (
                <li key={entry.id} className={`hq-timeline-item tone-${entry.actorRole}`}>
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
            <HqEmpty icon="clock" title="No activity yet">
              HQ records assignments, executions, handoffs, approvals and reports here.
            </HqEmpty>
          )}
        </HqPanel>

        <div className="hq-stack">
          <HqPanel
            title="Approvals"
            description="Nothing restricted runs without the CEO."
            actions={
              counts.pendingApprovals ? (
                <Link className="hq-link" href="/hq/approvals">
                  {counts.pendingApprovals} pending
                </Link>
              ) : undefined
            }
          >
            {approvals.length ? (
              <ul className="hq-list">
                {approvals.slice(0, 4).map((approval) => (
                  <li key={approval.id} className="hq-list-row">
                    <HqBadge tone="warning">{approval.kind}</HqBadge>
                    <div>
                      <b>{approval.title}</b>
                      <p>{approval.requestedByName || "HQ system"}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <HqEmpty icon="shield" title="No approvals waiting">
                Spending, refunds, deployments, billing and destructive actions will
                appear here.
              </HqEmpty>
            )}
          </HqPanel>

          <HqPanel
            title="Execution worker"
            description="Durable queue processing."
            actions={
              <HqButton
                label="Run now"
                pending={action.pending === "worker"}
                onClick={() =>
                  action.run(
                    "worker",
                    async () => {
                      const response = await hqPost<{
                        result: { ran: number; completed: number; skipped?: string };
                      }>({ action: "worker" });
                      action.setNotice(
                        response.result.skipped
                          ? `Worker skipped: ${response.result.skipped.replace("_", " ")}.`
                          : `Worker ran ${response.result.ran} execution${
                              response.result.ran === 1 ? "" : "s"
                            }, ${response.result.completed} completed.`,
                      );
                      await reload();
                    },
                  )
                }
              />
            }
          >
            <dl className="hq-dl">
              <div>
                <dt>Last run</dt>
                <dd>
                  <HqTime value={overview.worker.lastRunAt} />
                </dd>
              </div>
              <div>
                <dt>Last error</dt>
                <dd>{overview.worker.lastError || "None"}</dd>
              </div>
              <div>
                <dt>Running executions</dt>
                <dd>{counts.runningExecutions}</dd>
              </div>
            </dl>
            <HqFlash error={action.error} notice={action.notice} onDismiss={() => { action.setError(null); action.setNotice(null); }} />
          </HqPanel>

          <HqPanel
            title="Latest briefing"
            description="Assembled from recorded rows, not generated prose."
            actions={
              <HqButton
                label="Generate daily"
                pending={action.pending === "report"}
                onClick={() =>
                  action.run(
                    "report",
                    async () => {
                      await hqPost({ action: "report", kind: "daily" });
                      await reload();
                    },
                    "Daily briefing generated.",
                  )
                }
              />
            }
          >
            {latestReport ? (
              <details className="hq-report">
                <summary>
                  {latestReport.title} · {latestReport.periodStart}
                </summary>
                <HqMarkdown source={latestReport.bodyMd} />
              </details>
            ) : (
              <HqEmpty icon="file" title="No briefing yet">
                Generate a daily briefing. It reports only recorded work and names every
                missing integration.
              </HqEmpty>
            )}
          </HqPanel>
        </div>
      </div>
    </>
  );
}

function HqButton({
  label,
  pending,
  onClick,
}: {
  label: string;
  pending?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="hq-button sm" onClick={onClick} disabled={pending}>
      {pending ? "Working…" : label}
    </button>
  );
}
