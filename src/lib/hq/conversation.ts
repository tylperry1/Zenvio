/**
 * On-demand conversation with a director.
 *
 * A CEO message is a durable request: it is stored, it creates a question task,
 * and that task is executed immediately through the same claim, lease and
 * gateway the background worker uses. The reply is read back from the message
 * table, so closing the browser never loses it and reopening the thread shows
 * the same answer.
 */
import { randomUUID } from "node:crypto";
import { getPool } from "../db";
import { HqPolicyError, detectRestrictedAction } from "./policy";
import { recordActivity, recordAudit } from "./records";
import {
  createTask,
  runTaskNow,
  type CreatedTask,
} from "./runtime";
import type { DepartmentSlug } from "./registry";

export type ConversationStatus =
  | "completed"
  | "waiting"
  | "awaiting_approval"
  | "blocked"
  | "failed"
  | "cancelled";

export type ConversationReply = {
  threadKey: string;
  department: DepartmentSlug;
  requestId: string;
  taskId: string;
  agentId: string;
  agentName: string;
  status: ConversationStatus;
  reply: { id: string; body: string; createdAt: string | null } | null;
  note: string | null;
  approvalId: string | null;
  duplicate: boolean;
};

const threadKeyFor = (department: DepartmentSlug) => `director:${department}`;

function safeRequestId(value: string | null | undefined) {
  const raw = String(value || "").trim();
  if (/^[A-Za-z0-9_-]{8,64}$/.test(raw)) return raw;
  return randomUUID();
}

async function latestReply(taskId: string) {
  const { rows } = await getPool().query<{
    id: string;
    body: string;
    created_at: Date | null;
  }>(
    `select id, body, created_at from hq.messages
      where task_id = $1 and from_role = 'agent'
      order by created_at desc limit 1`,
    [taskId],
  );
  const row = rows[0];
  return row
    ? {
        id: row.id,
        body: row.body,
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
      }
    : null;
}

const statusMap: Record<string, ConversationStatus> = {
  completed: "completed",
  awaiting_approval: "awaiting_approval",
  blocked: "blocked",
  failed: "failed",
  cancelled: "cancelled",
  queued: "waiting",
  assigned: "waiting",
  running: "waiting",
  reviewing: "waiting",
  draft: "waiting",
};

async function stateOf(task: {
  id: string;
  status: string;
  error: string | null;
  blocked_reason: string | null;
  approval_id: string | null;
}) {
  const status = statusMap[task.status] || "waiting";
  const reason = task.error || task.blocked_reason || null;
  const note =
    status === "waiting"
      ? `Reply queued: ${reason || "waiting for available free AI capacity"}. The answer is saved when it completes.`
      : status === "awaiting_approval"
        ? `This request needs your approval before anything is done. ${reason || ""}`.trim()
        : status === "blocked"
          ? `The director is blocked: ${reason || "an obstacle needs the CEO"}.`
          : status === "failed"
            ? `The reply failed: ${reason || "unknown error"}. You can retry it.`
            : status === "cancelled"
              ? "This request was cancelled."
              : null;
  return { status, note, approvalId: task.approval_id };
}

async function appendSystemNote(threadKey: string, taskId: string, body: string) {
  await getPool().query(
    `insert into hq.messages(thread_key, from_role, body, task_id)
     values ($1,'system',$2,$3)`,
    [threadKey, body.slice(0, 4000), taskId],
  );
}

/**
 * Send one message to a director and wait for the real reply.
 *
 * A restricted request never executes: it becomes an approval item and the
 * director explains that. A quota or provider failure leaves the task queued
 * with the true reason, and the reply arrives later in the same thread.
 */
export async function askDirector(input: {
  department: DepartmentSlug;
  body: string;
  actor: string;
  requestId?: string | null;
}): Promise<ConversationReply> {
  const body = input.body.trim();
  if (!body) throw new HqPolicyError("Write a message first.", 400);
  if (body.length > 4000)
    throw new HqPolicyError("Keep the message under 4000 characters.", 400);

  const requestId = safeRequestId(input.requestId);
  const threadKey = threadKeyFor(input.department);
  const { rows: agents } = await getPool().query<{ id: string; name: string }>(
    "select id, name from hq.agents where department_slug = $1",
    [input.department],
  );
  const agent = agents[0];
  if (!agent)
    throw new HqPolicyError("That department has no director.", 404);

  // Duplicate protection: the same request id returns the stored outcome.
  const { rows: existing } = await getPool().query<{
    id: string;
    status: string;
    error: string | null;
    blocked_reason: string | null;
    approval_id: string | null;
  }>(
    `select id, status, error, blocked_reason, approval_id
       from hq.tasks where request_id = $1`,
    [requestId],
  );
  if (existing[0]) {
    const task = existing[0];
    const state = await stateOf(task);
    return {
      threadKey,
      department: input.department,
      requestId,
      taskId: task.id,
      agentId: agent.id,
      agentName: agent.name,
      status: state.status,
      reply: await latestReply(task.id),
      note: state.note,
      approvalId: state.approvalId,
      duplicate: true,
    };
  }

  const restricted = detectRestrictedAction(body);

  await getPool().query(
    `insert into hq.messages(thread_key, from_role, body, request_id)
     values ($1,'ceo',$2,$3)
     on conflict (thread_key, request_id) do nothing`,
    [threadKey, body.slice(0, 8000), requestId],
  );

  let created: CreatedTask;
  try {
    created = await createTask({
      department: input.department,
      title: `Reply to the CEO: ${body.slice(0, 80)}`,
      description: body,
      kind: "question",
      priority: restricted ? 2 : 3,
      createdBy: input.actor,
      requestId,
      restrictedAction: restricted?.key || null,
      requiresApproval: Boolean(restricted),
    });
  } catch (error) {
    // Two identical requests raced. The unique index kept one; return it.
    const { rows } = await getPool().query<{
      id: string;
      status: string;
      error: string | null;
      blocked_reason: string | null;
      approval_id: string | null;
    }>("select id, status, error, blocked_reason, approval_id from hq.tasks where request_id = $1", [
      requestId,
    ]);
    if (!rows[0]) throw error;
    const state = await stateOf(rows[0]);
    return {
      threadKey,
      department: input.department,
      requestId,
      taskId: rows[0].id,
      agentId: agent.id,
      agentName: agent.name,
      status: state.status,
      reply: await latestReply(rows[0].id),
      note: state.note,
      approvalId: state.approvalId,
      duplicate: true,
    };
  }

  await recordActivity({
    kind: "request_received",
    actorRole: "ceo",
    agentId: agent.id,
    summary: `CEO asked ${agent.name}: ${body.slice(0, 160)}`,
    taskId: created.taskId,
  });
  await recordAudit(input.actor, "hq.conversation.request", input.department, {
    requestId,
    taskId: created.taskId,
    restricted: restricted?.key || null,
  });

  if (!created.requiresApproval) await runTaskNow(created.taskId);

  const { rows: tasks } = await getPool().query<{
    id: string;
    status: string;
    error: string | null;
    blocked_reason: string | null;
    approval_id: string | null;
  }>(
    "select id, status, error, blocked_reason, approval_id from hq.tasks where id = $1",
    [created.taskId],
  );
  const task = tasks[0];
  const state = await stateOf(task);
  let reply = await latestReply(created.taskId);

  if (!reply && state.note) {
    await appendSystemNote(threadKey, created.taskId, state.note);
    reply = null;
  }

  await recordActivity({
    kind: state.status === "completed" ? "response_generated" : "response_pending",
    actorRole: "agent",
    agentId: agent.id,
    summary:
      state.status === "completed"
        ? `${agent.name} replied to the CEO.`
        : `${agent.name} could not reply yet: ${state.note || state.status}`,
    taskId: created.taskId,
  });

  return {
    threadKey,
    department: input.department,
    requestId,
    taskId: created.taskId,
    agentId: agent.id,
    agentName: agent.name,
    status: state.status,
    reply,
    note: state.note,
    approvalId: state.approvalId,
    duplicate: false,
  };
}

/**
 * A company-wide answer for "CEO, ..." requests. It reports recorded state only:
 * it never invents a department result and never asks a provider to guess.
 */
export async function companyBriefing(actor: string) {
  const { rows } = await getPool().query<{
    active: string;
    completed_week: string;
    pending_approvals: string;
    paused_agents: string;
    waiting_agents: string;
  }>(
    `select
       (select count(*) from hq.tasks where status in ('queued','assigned','running')) active,
       (select count(*) from hq.tasks where status='completed' and completed_at > now() - interval '7 days') completed_week,
       (select count(*) from hq.approvals where status='pending') pending_approvals,
       (select count(*) from hq.agents where paused) paused_agents,
       (select count(*) from hq.agents where status in ('waiting','blocked')) waiting_agents`,
  );
  const counts = rows[0];
  const { rows: agents } = await getPool().query<{
    name: string;
    title: string;
    status: string;
    status_reason: string | null;
    paused: boolean;
    department_slug: string;
  }>(
    `select name, title, status, status_reason, paused, department_slug
       from hq.agents order by department_slug`,
  );
  const { rows: approvals } = await getPool().query<{ title: string }>(
    "select title from hq.approvals where status='pending' order by created_at desc limit 5",
  );
  const { rows: activity } = await getPool().query<{ summary: string }>(
    "select summary from hq.activity order by created_at desc limit 6",
  );

  const lines = [
    "# Company status",
    "",
    `- Open work: ${counts.active}`,
    `- Completed in the last 7 days: ${counts.completed_week}`,
    `- Pending approvals: ${counts.pending_approvals}`,
    `- Directors waiting or blocked: ${counts.waiting_agents}`,
    `- Directors paused: ${counts.paused_agents}`,
    "",
    "## Directors",
    ...agents.map(
      (agent) =>
        `- ${agent.name} (${agent.title}) — ${
          agent.paused ? "paused" : agent.status
        }${agent.status_reason ? `: ${agent.status_reason}` : ""}`,
    ),
    "",
    "## Awaiting your approval",
    ...(approvals.length ? approvals.map((item) => `- ${item.title}`) : ["- None"]),
    "",
    "## Recent activity",
    ...(activity.length ? activity.map((item) => `- ${item.summary}`) : ["- None recorded"]),
    "",
    "This summary is read from recorded HQ data. It is not a projection.",
  ];

  const text = lines.join("\n").slice(0, 6000);
  const { rows: saved } = await getPool().query<{ id: string }>(
    `insert into hq.messages(thread_key, from_role, body) values ('ceo-inbox','system',$1)
     returning id`,
    [text],
  );
  await recordActivity({
    kind: "company_briefing",
    actorRole: "system",
    summary: "CEO requested a company-wide status report.",
  });
  await recordAudit(actor, "hq.conversation.briefing", "company", {});
  return { id: saved[0].id, text };
}

/** True when the message is addressed to the company rather than one director. */
export function isCompanyRequest(text: string) {
  return /^\s*(ceo|company|everyone|all\s+departments)\s*[,:]/i.test(text);
}
