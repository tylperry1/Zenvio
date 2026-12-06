"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { priorityMeta, statusMeta } from "@/lib/hq/registry";
import { hqPost } from "./client";
import type { DepartmentPayload } from "./types";
import { HqMarkdown } from "./markdown";
import { TaskTrace } from "./tasks-view";
import {
  duration,
  HqAvatar,
  HqBadge,
  HqEmpty,
  HqFlash,
  HqHeading,
  HqPanel,
  HqStatus,
  HqTime,
  useAction,
} from "./ui";
import { Icon } from "../icons";

export function DepartmentWorkspace({
  data,
  reload,
}: {
  data: DepartmentPayload;
  reload: () => Promise<void>;
}) {
  const { agent, department, tasks, projects, documents, messages, memory, activity } =
    data.department;
  const meta = statusMeta[agent.status];
  const action = useAction();
  const [traceId, setTraceId] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const threadKey = `director:${agent.department}`;
  const responded = useRef<string | null>(null);

  useEffect(() => {
    if (responded.current === threadKey) return;
    responded.current = threadKey;
    void hqPost({ action: "mark-read", threadKey }).catch(() => null);
  }, [threadKey]);

  async function send() {
    if (!body.trim() || sending) return;
    setSending(true);
    action.setError(null);
    try {
      await hqPost({ action: "message", department: agent.department, body });
      setBody("");
      await reload();
    } catch (cause) {
      action.setError(
        cause instanceof Error ? cause.message : "The message could not be sent.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <HqHeading
        eyebrow={`${department.room} · ${department.name}`}
        title={agent.name}
        description={`${agent.title}. ${department.mission}`}
        actions={
          <>
            <HqStatus
              status={agent.status}
              label={agent.statusLabel}
              tone={agent.paused ? "neutral" : meta.tone}
              reason={agent.statusReason}
            />
            <button
              type="button"
              className="hq-button subtle"
              disabled={action.pending === "pause"}
              onClick={() =>
                action.run(
                  "pause",
                  async () => {
                    await hqPost({
                      action: "agent-pause",
                      agentId: agent.id,
                      paused: !agent.paused,
                    });
                    await reload();
                  },
                  agent.paused ? "Director resumed." : "Director paused.",
                )
              }
            >
              <Icon name={agent.paused ? "check" : "close"} size={15} />
              {agent.paused ? "Resume director" : "Pause director"}
            </button>
            <Link className="hq-button primary" href="/hq/tasks">
              <Icon name="plus" size={15} /> Assign work
            </Link>
          </>
        }
      />

      <HqFlash
        error={action.error}
        notice={action.notice}
        onDismiss={() => {
          action.setError(null);
          action.setNotice(null);
        }}
      />

      <div className="hq-workspace">
        <div className="hq-workspace-main">
          <HqPanel
            title="Current assignment"
            description="Read from the live execution queue."
            actions={<Link className="hq-link" href="/hq/tasks">All tasks</Link>}
          >
            <div className="hq-current">
              <HqAvatar initials={agent.initials} tone={agent.avatarTone} size="lg" muted={agent.paused} />
              <div>
                <b>{agent.currentTaskTitle || "No active assignment"}</b>
                <p>
                  {agent.statusReason ||
                    "Available for CEO work. Assign an objective or ask a question."}
                </p>
                <small>
                  Model route: {agent.modelProvider} · {agent.modelName}
                </small>
              </div>
              {agent.currentTaskId && (
                <button
                  type="button"
                  className="hq-button sm"
                  onClick={() => setTraceId(agent.currentTaskId)}
                >
                  Trace
                </button>
              )}
            </div>
            <dl className="hq-metrics">
              <div>
                <dt>Completed</dt>
                <dd>{agent.stats.completed}</dd>
              </div>
              <div>
                <dt>Active</dt>
                <dd>{agent.stats.active}</dd>
              </div>
              <div>
                <dt>Failed</dt>
                <dd>{agent.stats.failed}</dd>
              </div>
              <div>
                <dt>Awaiting approval</dt>
                <dd>{agent.stats.awaitingApproval}</dd>
              </div>
              <div>
                <dt>Handoffs</dt>
                <dd>{agent.stats.handoffs}</dd>
              </div>
              <div>
                <dt>Avg. execution</dt>
                <dd>{duration(agent.stats.averageDurationMs)}</dd>
              </div>
            </dl>
          </HqPanel>

          <HqPanel
            title="Standing objectives"
            description="The director’s permanent remit. Company objectives live in Projects."
          >
            <ul className="hq-rules">
              {agent.objectives.map((objective) => (
                <li key={objective}>{objective}</li>
              ))}
            </ul>
            <div className="hq-chip-row">
              {agent.responsibilities.slice(0, 12).map((responsibility) => (
                <span className="hq-chip" key={responsibility}>
                  {responsibility}
                </span>
              ))}
            </div>
          </HqPanel>

          <HqPanel
            title="Tasks"
            description="Latest 40 tasks assigned to this director."
            flush
          >
            {tasks.length ? (
              <div className="hq-table-wrap">
                <table className="hq-table">
                  <thead>
                    <tr>
                      <th>Task</th>
                      <th>Status</th>
                      <th>Priority</th>
                      <th>Created</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map((task) => (
                      <tr key={task.id}>
                        <td>{task.title}</td>
                        <td>
                          <HqBadge tone={task.tone as never}>{task.statusLabel}</HqBadge>
                        </td>
                        <td>{priorityMeta[task.priority]}</td>
                        <td>
                          <HqTime value={task.createdAt} />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="hq-button sm ghost"
                            onClick={() => setTraceId(task.id)}
                          >
                            Trace
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="hq-panel-body">
                <HqEmpty icon="check" title="No tasks yet">
                  Assign an objective or ask this director a question.
                </HqEmpty>
              </div>
            )}
          </HqPanel>

          <HqPanel
            title="Deliverables"
            description="Documents produced by recorded executions."
          >
            {documents.length ? (
              <div className="hq-deliverables">
                {documents.map((document) => (
                  <details className="hq-report" key={document.id}>
                    <summary>
                      {document.title}
                      <small>
                        <HqTime value={document.createdAt} />
                      </small>
                    </summary>
                    <HqMarkdown source={document.bodyMd} />
                  </details>
                ))}
              </div>
            ) : (
              <HqEmpty icon="file" title="No deliverables yet">
                A completed execution writes its markdown deliverable here, with the
                task trace attached.
              </HqEmpty>
            )}
          </HqPanel>

          {projects.length > 0 && (
            <HqPanel title="Projects" description="Projects owned by this department.">
              <ul className="hq-list">
                {projects.map((project) => (
                  <li key={project.id} className="hq-list-row">
                    <div>
                      <b>{project.name}</b>
                      <p>{project.status} · priority {project.priority}</p>
                    </div>
                    <Link className="hq-link" href="/hq/projects">
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            </HqPanel>
          )}

          <HqPanel title="Recent activity" description="Recorded events for this director.">
            {activity.length ? (
              <ol className="hq-timeline">
                {activity.map((entry) => (
                  <li key={entry.id}>
                    <span className="hq-timeline-dot" aria-hidden="true" />
                    <div>
                      <p>{entry.summary}</p>
                      <small>
                        <HqTime value={entry.createdAt} />
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <HqEmpty icon="clock" title="No activity yet" />
            )}
          </HqPanel>
        </div>

        <div className="hq-workspace-side">
          <HqPanel
            title="Direct line"
            description="CEO messages become a queued reply task. Nothing is simulated."
            className="hq-chat-panel"
          >
            <div className="hq-chat" aria-live="polite">
              {messages.length ? (
                messages.map((message) => (
                  <div
                    key={message.id}
                    className={`hq-message from-${message.fromRole}`}
                  >
                    <header>
                      <b>
                        {message.fromRole === "ceo"
                          ? "You"
                          : message.fromRole === "system"
                            ? "HQ system"
                            : message.agentName || agent.name}
                      </b>
                      <HqTime value={message.createdAt} />
                    </header>
                    <p className="hq-preline">{message.body}</p>
                  </div>
                ))
              ) : (
                <HqEmpty icon="message" title="No messages yet">
                  Ask {agent.name.split(" ")[0]} for a status update, or hand over work.
                </HqEmpty>
              )}
            </div>
            <form
              className="hq-composer"
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                rows={3}
                maxLength={4000}
                placeholder={`Message ${agent.name.split(" ")[0]}…`}
                aria-label={`Message ${agent.name}`}
              />
              <button
                type="submit"
                className="hq-button primary sm"
                disabled={sending || body.trim().length < 1}
              >
                {sending ? "Sending…" : "Send"}
                {!sending && <Icon name="send" size={14} />}
              </button>
            </form>
            {(agent.status === "waiting" || agent.status === "blocked") && (
              <p className="hq-mini-warning">
                Replies are queued: {agent.statusReason || "the director is not running."}
              </p>
            )}
          </HqPanel>

          <HqPanel
            title="Memory in scope"
            description="Only relevant records are attached to an execution."
          >
            {memory.length ? (
              <ul className="hq-memory-list">
                {memory.slice(0, 10).map((entry) => (
                  <li key={entry.id}>
                    <HqBadge tone="neutral">{entry.scope}</HqBadge>
                    <b>{entry.title}</b>
                    <p>{entry.content.slice(0, 220)}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <HqEmpty icon="layers" title="No memory records" />
            )}
            <Link className="hq-link" href="/hq/settings#memory">
              Manage company memory
            </Link>
          </HqPanel>

          <HqPanel title="Authorized tools" description="Nothing outside this list is callable.">
            <div className="hq-chip-row">
              {agent.tools.map((tool) => (
                <span className="hq-chip mono" key={tool}>
                  {tool}
                </span>
              ))}
            </div>
            <p className="hq-muted">
              All tools are read-only or HQ-internal. No tool can spend money, contact a
              customer or change production.
            </p>
          </HqPanel>
        </div>
      </div>

      {traceId && <TaskTrace taskId={traceId} onClose={() => setTraceId(null)} />}
    </>
  );
}
