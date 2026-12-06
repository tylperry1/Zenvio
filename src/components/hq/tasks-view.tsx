"use client";
import { useEffect, useMemo, useState } from "react";
import { department as departmentMeta, departmentSlugs, priorityMeta, taskStatuses } from "@/lib/hq/registry";
import { hqPost, useHqData } from "./client";
import type { HqTask, TaskDetailPayload, TasksPayload } from "./types";
import {
  duration,
  HqAvatar,
  HqBadge,
  HqEmpty,
  HqFlash,
  HqHeading,
  HqPanel,
  HqSkeleton,
  HqTime,
  useAction,
} from "./ui";
import { HqMarkdown } from "./markdown";
import { Icon } from "../icons";

export function TasksView({
  data,
  reload,
}: {
  data: TasksPayload;
  reload: () => Promise<void>;
}) {
  const [department, setDepartment] = useState("");
  const [status, setStatus] = useState("");
  const [traceId, setTraceId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const action = useAction();

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("task");
    if (id) setTraceId(id);
  }, []);

  const tasks = useMemo(
    () =>
      data.tasks.filter(
        (task) =>
          (!department || task.department === department) &&
          (!status || task.status === status),
      ),
    [data.tasks, department, status],
  );

  return (
    <>
      <HqHeading
        eyebrow="Execution queue"
        title="Tasks"
        description="Every task carries its director, status, execution attempts and real result. Duplicate execution is prevented in the database."
        actions={
          <>
            <button
              type="button"
              className="hq-button subtle"
              disabled={action.pending === "worker"}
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
            >
              <Icon name="refresh" size={15} />
              {action.pending === "worker" ? "Running…" : "Run worker"}
            </button>
            <button
              type="button"
              className="hq-button primary"
              onClick={() => setCreating((value) => !value)}
            >
              <Icon name="plus" size={15} /> New task
            </button>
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

      {creating && (
        <NewTaskForm
          agents={data.agents}
          onCreated={async () => {
            setCreating(false);
            await reload();
          }}
          onCancel={() => setCreating(false)}
        />
      )}

      <HqPanel
        title="Task queue"
        description={`${tasks.length} of ${data.tasks.length} recorded tasks shown.`}
        flush
        actions={
          <div className="hq-filters">
            <select
              aria-label="Filter by department"
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
            >
              <option value="">All departments</option>
              {departmentSlugs.map((slug) => (
                <option key={slug} value={slug}>
                  {departmentMeta(slug).name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">All statuses</option>
              {taskStatuses.map((value) => (
                <option key={value} value={value}>
                  {value.replace("_", " ")}
                </option>
              ))}
            </select>
          </div>
        }
      >
        {tasks.length ? (
          <div className="hq-table-wrap">
            <table className="hq-table hq-task-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Execution</th>
                  <th>Updated</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr key={task.id}>
                    <td>
                      <div className="hq-task-title">
                        <HqAvatar
                          initials={task.agentInitials}
                          tone={task.department}
                          size="sm"
                        />
                        <div>
                          <b>{task.title}</b>
                          <small>
                            {departmentMeta(task.department).name}
                            {task.projectName ? ` · ${task.projectName}` : ""}
                            {task.kind === "question" ? " · reply" : ""}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <HqBadge tone={task.tone as never}>{task.statusLabel}</HqBadge>
                      {task.requiresApproval && (
                        <small className="hq-cell-note">
                          {task.restrictedAction || "restricted"}
                        </small>
                      )}
                    </td>
                    <td>{priorityMeta[task.priority]}</td>
                    <td>
                      {task.execution ? (
                        <span className="hq-exec-cell">
                          <b>{task.execution.status}</b>
                          <small>
                            {task.execution.attempts} attempt
                            {task.execution.attempts === 1 ? "" : "s"}
                            {task.execution.provider
                              ? ` · ${task.execution.provider}`
                              : ""}
                            {task.execution.durationMs !== null
                              ? ` · ${duration(task.execution.durationMs)}`
                              : ""}
                          </small>
                          {task.execution.error && (
                            <small className="hq-cell-danger">
                              {task.execution.error.slice(0, 120)}
                            </small>
                          )}
                        </span>
                      ) : (
                        <span className="hq-muted">No execution</span>
                      )}
                    </td>
                    <td>
                      <HqTime value={task.completedAt || task.startedAt || task.createdAt} />
                    </td>
                    <td>
                      <div className="hq-row-actions">
                        <button
                          type="button"
                          className="hq-button sm ghost"
                          onClick={() => setTraceId(task.id)}
                        >
                          Trace
                        </button>
                        {["failed", "blocked", "cancelled"].includes(task.status) && (
                          <button
                            type="button"
                            className="hq-button sm ghost"
                            onClick={() =>
                              action.run("retry", async () => {
                                await hqPost({ action: "task-retry", taskId: task.id });
                                await reload();
                              }, "Task requeued.")
                            }
                          >
                            Retry
                          </button>
                        )}
                        {!["completed", "cancelled", "failed"].includes(task.status) && (
                          <button
                            type="button"
                            className="hq-button sm ghost danger-text"
                            onClick={() =>
                              action.run("cancel", async () => {
                                await hqPost({ action: "task-cancel", taskId: task.id });
                                await reload();
                              }, "Task cancelled.")
                            }
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="hq-panel-body">
            <HqEmpty icon="check" title="No tasks match this filter">
              Clear the filters or create a task. Assignments from the command center
              also appear here.
            </HqEmpty>
          </div>
        )}
      </HqPanel>

      {traceId && <TaskTrace taskId={traceId} onClose={() => setTraceId(null)} />}
    </>
  );
}

function NewTaskForm({
  agents,
  onCreated,
  onCancel,
}: {
  agents: TasksPayload["agents"];
  onCreated: () => Promise<void>;
  onCancel: () => void;
}) {
  const [department, setDepartment] = useState(agents[0]?.department || "marketing");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState(3);
  const [mode, setMode] = useState<"ai" | "deterministic">("ai");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setPending(true);
    setError(null);
    try {
      await hqPost({
        action: "task-create",
        department,
        title,
        description,
        priority,
        executionMode: mode,
      });
      await onCreated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The task could not be created.");
    } finally {
      setPending(false);
    }
  }

  return (
    <HqPanel
      title="Create a task"
      description="Restricted wording is detected server-side and routed to approvals instead of execution."
    >
      <form
        className="hq-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="hq-form-grid">
          <label className="hq-field">
            <span>Department</span>
            <select
              value={department}
              onChange={(event) => setDepartment(event.target.value as never)}
            >
              {agents.map((agent) => (
                <option key={agent.department} value={agent.department}>
                  {agent.departmentName}
                </option>
              ))}
            </select>
          </label>
          <label className="hq-field">
            <span>Priority</span>
            <select
              value={priority}
              onChange={(event) => setPriority(Number(event.target.value))}
            >
              {[1, 2, 3, 4].map((value) => (
                <option key={value} value={value}>
                  {priorityMeta[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="hq-field">
            <span>Execution</span>
            <select
              value={mode}
              onChange={(event) => setMode(event.target.value as "ai" | "deterministic")}
            >
              <option value="ai">AI deliverable (free provider)</option>
              <option value="deterministic">Deterministic tooling only</option>
            </select>
          </label>
        </div>
        <label className="hq-field">
          <span>Task title</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={300}
            required
            minLength={3}
            placeholder="Draft the launch announcement outline"
          />
        </label>
        <label className="hq-field">
          <span>Detail for the director</span>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={4}
            maxLength={8000}
            placeholder="What should be done, what evidence matters, and what must not be touched."
          />
        </label>
        <HqFlash error={error} />
        <div className="hq-form-actions">
          <button className="hq-button primary" type="submit" disabled={pending}>
            {pending ? "Creating…" : "Create task"}
          </button>
          <button type="button" className="hq-button ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </HqPanel>
  );
}

export function TaskTrace({
  taskId,
  onClose,
}: {
  taskId: string;
  onClose: () => void;
}) {
  const query = useHqData<TaskDetailPayload>("task", { id: taskId }, 0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="hq-drawer-layer">
      <button
        type="button"
        className="hq-drawer-backdrop"
        aria-label="Close task trace"
        onClick={onClose}
      />
      <aside className="hq-drawer" aria-label="Task execution trace">
        <header className="hq-drawer-head">
          <div>
            <p className="hq-eyebrow">Task trace</p>
            <h2>{query.data?.detail.task.title || "Loading task…"}</h2>
          </div>
          <button type="button" className="hq-icon-button" onClick={onClose} aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </header>
        {query.loading && !query.data ? (
          <HqSkeleton lines={6} />
        ) : query.error && !query.data ? (
          <HqFlash error={query.error} />
        ) : query.data ? (
          <TraceBody detail={query.data.detail} />
        ) : null}
      </aside>
    </div>
  );
}

function TraceBody({ detail }: { detail: TaskDetailPayload["detail"] }) {
  const task: HqTask = detail.task;
  return (
    <div className="hq-drawer-body">
      <dl className="hq-dl">
        <div>
          <dt>Status</dt>
          <dd>
            <HqBadge tone={task.tone as never}>{task.statusLabel}</HqBadge>
          </dd>
        </div>
        <div>
          <dt>Director</dt>
          <dd>{task.agentName}</dd>
        </div>
        <div>
          <dt>Department</dt>
          <dd>{departmentMeta(task.department).name}</dd>
        </div>
        <div>
          <dt>Attempts</dt>
          <dd>
            {task.attempts} of {task.maxAttempts}
          </dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>
            <HqTime value={task.createdAt} />
          </dd>
        </div>
        <div>
          <dt>Completed</dt>
          <dd>
            <HqTime value={task.completedAt} />
          </dd>
        </div>
      </dl>

      {task.description && (
        <section>
          <h3>Assignment</h3>
          <p className="hq-preline">{task.description}</p>
        </section>
      )}
      {task.result && (
        <section>
          <h3>Recorded result</h3>
          <p className="hq-preline">{task.result}</p>
        </section>
      )}
      {task.error && (
        <section>
          <h3>Error</h3>
          <p className="hq-preline hq-cell-danger">{task.error}</p>
        </section>
      )}
      {task.blockedReason && (
        <section>
          <h3>Obstacle</h3>
          <p className="hq-preline">{task.blockedReason}</p>
        </section>
      )}

      <section>
        <h3>Execution steps</h3>
        {detail.steps.length ? (
          <ol className="hq-steps">
            {detail.steps.map((step) => (
              <li key={step.id} className={`tone-${step.status}`}>
                <span className="hq-step-dot" aria-hidden="true" />
                <div>
                  <b>{step.title}</b>
                  {step.detail && <p>{step.detail}</p>}
                  <small>
                    {step.kind} · <HqTime value={step.createdAt} />
                    {step.provider ? ` · ${step.provider}/${step.model}` : ""}
                    {step.inputTokens || step.outputTokens
                      ? ` · ${step.inputTokens + step.outputTokens} tokens`
                      : ""}
                  </small>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="hq-muted">No execution steps were recorded.</p>
        )}
      </section>

      {detail.documents.length > 0 && (
        <section>
          <h3>Deliverables</h3>
          {detail.documents.map((document) => (
            <details key={document.id} className="hq-report" open={detail.documents.length === 1}>
              <summary>{document.title}</summary>
              <HqMarkdown source={document.bodyMd} />
            </details>
          ))}
        </section>
      )}
    </div>
  );
}
