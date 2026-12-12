/**
 * HQ agent runtime.
 *
 * Durable by construction: every unit of work is a Postgres row. A worker
 * claims one execution at a time with `FOR UPDATE SKIP LOCKED`, holds a lease,
 * and writes its outcome back. Duplicate dispatch is prevented by a partial
 * unique index, interrupted work is recovered from expired leases, and
 * cancellation wins over a late result.
 *
 * The runtime never invents completion. If the free provider is unavailable,
 * the task is queued or blocked with the real reason and the CEO is told.
 */
import { randomUUID } from "node:crypto";
import { getPool } from "../db";
import { readSettings } from "./config";
import { parseCommand, parseHandoff, type ParsedCommand } from "./commands";
import { generateText } from "./gateway";
import {
  approvalKindFor,
  assertAgentCanUseTool,
  HqPolicyError,
} from "./policy";
import {
  executableToolFor,
  type DepartmentSlug,
  type ToolKey,
} from "./registry";
import { runInternalTool, type ToolResult } from "./tools";
import { recordActivity, recordAudit } from "./records";

export { recordActivity, recordAudit } from "./records";

const LEASE_MINUTES = 4;

const iso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

export type AgentRow = {
  agent_id: string;
  agent_name: string;
  department_slug: DepartmentSlug;
  system_instructions: string;
  agent_paused: boolean;
  department_paused: boolean;
};

async function agentFor(department: DepartmentSlug): Promise<AgentRow> {
  const { rows } = await getPool().query<AgentRow>(
    `select a.id agent_id, a.name agent_name, a.department_slug,
            a.system_instructions, a.paused agent_paused, d.paused department_paused
       from hq.agents a join hq.departments d on d.slug = a.department_slug
      where a.department_slug = $1`,
    [department],
  );
  if (!rows[0]) throw new HqPolicyError("That department has no director.", 500);
  return rows[0];
}

async function step(
  executionId: string,
  seq: number,
  kind: "context" | "plan" | "tool" | "model" | "policy" | "handoff" | "note",
  title: string,
  detail = "",
  status: "ok" | "failed" | "skipped" = "ok",
) {
  await getPool().query(
    `insert into hq.execution_steps(execution_id,seq,kind,title,detail,status)
     values ($1,$2,$3,$4,$5,$6)`,
    [executionId, seq, kind, title.slice(0, 200), detail.slice(0, 4000), status],
  );
}

async function message(input: {
  threadKey: string;
  fromRole: "ceo" | "agent" | "system";
  agentId?: string | null;
  toAgentId?: string | null;
  body: string;
  taskId?: string | null;
  projectId?: string | null;
}) {
  const { rows } = await getPool().query<{ id: string }>(
    `insert into hq.messages(thread_key,from_role,agent_id,to_agent_id,body,task_id,project_id)
     values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [
      input.threadKey,
      input.fromRole,
      input.agentId || null,
      input.toAgentId || null,
      input.body.slice(0, 8000),
      input.taskId || null,
      input.projectId || null,
    ],
  );
  return { id: rows[0].id };
}

async function setAgent(
  agentId: string,
  status:
    | "idle"
    | "working"
    | "researching"
    | "reviewing"
    | "waiting"
    | "awaiting_approval"
    | "blocked"
    | "offline",
  reason: string | null,
  currentTaskId: string | null,
) {
  await getPool().query(
    `update hq.agents set status=$2, status_reason=$3, current_task_id=$4, last_active_at=now()
      where id=$1`,
    [agentId, status, reason?.slice(0, 400) ?? null, currentTaskId],
  );
}

export type TaskInput = {
  department: DepartmentSlug;
  title: string;
  description: string;
  kind?: "objective" | "question" | "report" | "deterministic";
  executionMode?: "ai" | "deterministic";
  priority?: 1 | 2 | 3 | 4;
  projectId?: string | null;
  objectiveId?: string | null;
  parentTaskId?: string | null;
  requiresApproval?: boolean;
  restrictedAction?: string | null;
  handoffDepth?: number;
  createdBy?: string;
  /** Client request identifier. The unique index makes retries idempotent. */
  requestId?: string | null;
};

export type CreatedTask = {
  taskId: string;
  agentId: string;
  approvalId: string | null;
  requiresApproval: boolean;
};

export async function createTask(input: TaskInput): Promise<CreatedTask> {
  const agent = await agentFor(input.department);
  const restricted = Boolean(input.restrictedAction);
  const requiresApproval = Boolean(input.requiresApproval || restricted);
  const status = requiresApproval ? "awaiting_approval" : "queued";
  const tool = executableToolFor(input.department);

  const client = await getPool().connect();
  try {
    await client.query("begin");
    const inserted = await client.query<{ id: string }>(
      `insert into hq.tasks(
         project_id, objective_id, department_slug, agent_id, parent_task_id,
         title, description, kind, execution_mode, tool_key, status, priority,
         requires_approval, restricted_action, handoff_depth, created_by, request_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       returning id`,
      [
        input.projectId || null,
        input.objectiveId || null,
        input.department,
        agent.agent_id,
        input.parentTaskId || null,
        input.title.slice(0, 300),
        input.description.slice(0, 8000),
        input.kind || "objective",
        input.executionMode || "ai",
        tool,
        status,
        input.priority || 3,
        requiresApproval,
        input.restrictedAction || null,
        Math.min(2, input.handoffDepth || 0),
        input.createdBy || "ceo",
        input.requestId || null,
      ],
    );
    const taskId = inserted.rows[0].id;

    let approvalId: string | null = null;
    if (requiresApproval) {
      const kind = input.restrictedAction
        ? approvalKindFor(input.restrictedAction as any)
        : "other";
      const approval = await client.query<{ id: string }>(
        `insert into hq.approvals(kind,title,summary,requested_by_agent_id,task_id,project_id,payload)
         values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [
          kind,
          `Approval required: ${input.title}`.slice(0, 255),
          `Restricted intent detected from a CEO assignment. ${input.restrictedAction ? `Action: ${input.restrictedAction}. ` : ""}HQ will not perform the action itself.`,
          agent.agent_id,
          taskId,
          input.projectId || null,
          JSON.stringify({
            request: input.description.slice(0, 4000),
            restrictedAction: input.restrictedAction || "unspecified",
            agent: agent.agent_name,
            department: input.department,
          }),
        ],
      );
      approvalId = approval.rows[0].id;
      await client.query("update hq.tasks set approval_id=$2 where id=$1", [
        taskId,
        approvalId,
      ]);
      await client.query(
        "update hq.agents set status='awaiting_approval', status_reason=$2, current_task_id=$3 where id=$1",
        [agent.agent_id, "A restricted action needs CEO approval.", taskId],
      );
    } else {
      await client.query(
        `insert into hq.executions(task_id,agent_id,trigger)
         values ($1,$2,'ceo')
         on conflict do nothing`,
        [taskId, agent.agent_id],
      );
      await client.query(
        `update hq.tasks set status='queued', updated_at=now() where id=$1`,
        [taskId],
      );
    }
    await client.query("commit");

    await recordActivity({
      kind: requiresApproval ? "approval_requested" : "task_queued",
      actorRole: "ceo",
      agentId: agent.agent_id,
      summary: requiresApproval
        ? `${agent.agent_name} requested CEO approval: ${input.title}`
        : `Assigned to ${agent.agent_name}: ${input.title}`,
      taskId,
      projectId: input.projectId || null,
    });
    return { taskId, agentId: agent.agent_id, approvalId, requiresApproval };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

export type CommandResult =
  | {
      kind: "assignment";
      department: DepartmentSlug;
      objectiveId: string;
      projectId: string;
      taskId: string;
      requiresApproval: boolean;
      approvalId: string | null;
      parsed: ParsedCommand;
    }
  | {
      kind: "conversation";
      department: DepartmentSlug;
      threadKey: string;
      taskId: string;
      messageId: string;
      parsed: ParsedCommand;
    };

/** The CEO command bar: resolve a department, record an objective, dispatch work. */
export async function createCommand(
  text: string,
  actor: string,
): Promise<CommandResult> {
  const parsed = parseCommand(text);
  const agent = await agentFor(parsed.department);
  const threadKey = `director:${parsed.department}`;

  if (parsed.intent === "question") {
    const sent = await message({
      threadKey,
      fromRole: "ceo",
      body: parsed.detail,
    });
    const created = await createTask({
      department: parsed.department,
      title: `Reply to the CEO: ${parsed.title}`.slice(0, 300),
      description: parsed.detail,
      kind: "question",
      priority: parsed.priority,
      createdBy: actor,
    });
    await recordAudit(actor, "hq.command.question", parsed.department, {
      taskId: created.taskId,
    });
    return {
      kind: "conversation",
      department: parsed.department,
      threadKey,
      taskId: created.taskId,
      messageId: sent.id,
      parsed,
    };
  }

  const client = await getPool().connect();
  try {
    await client.query("begin");
    const objective = await client.query<{ id: string }>(
      `insert into hq.objectives(title,detail,department_slug,priority,created_by)
       values ($1,$2,$3,$4,$5) returning id`,
      [parsed.title, parsed.detail, parsed.department, parsed.priority, actor],
    );
    const project = await client.query<{ id: string }>(
      `insert into hq.projects(name,description,objective_id,department_slug,owner_agent_id,priority,deliverables)
       values ($1,$2,$3,$4,$5,$6,'[]'::jsonb) returning id`,
      [
        parsed.title,
        parsed.detail,
        objective.rows[0].id,
        parsed.department,
        agent.agent_id,
        parsed.priority,
      ],
    );
    await client.query("commit");

    const created = await createTask({
      department: parsed.department,
      title: parsed.title,
      description: parsed.detail,
      kind: "objective",
      priority: parsed.priority,
      projectId: project.rows[0].id,
      objectiveId: objective.rows[0].id,
      restrictedAction: parsed.restricted?.key || null,
      requiresApproval: Boolean(parsed.restricted),
      createdBy: actor,
    });

    await recordAudit(actor, "hq.command.assign", parsed.department, {
      taskId: created.taskId,
      restricted: parsed.restricted?.key || null,
    });

    return {
      kind: "assignment",
      department: parsed.department,
      objectiveId: objective.rows[0].id,
      projectId: project.rows[0].id,
      taskId: created.taskId,
      requiresApproval: created.requiresApproval,
      approvalId: created.approvalId,
      parsed,
    };
  } catch (error) {
    await client.query("rollback").catch(() => null);
    throw error;
  } finally {
    client.release();
  }
}

export async function sendCeoMessage(
  department: DepartmentSlug,
  body: string,
  actor: string,
) {
  if (!body.trim()) throw new HqPolicyError("Write a message first.", 400);
  const agent = await agentFor(department);
  const threadKey = `director:${department}`;
  await message({ threadKey, fromRole: "ceo", body });
  const created = await createTask({
    department,
    title: `Reply to the CEO: ${body.slice(0, 80)}`,
    description: body,
    kind: "question",
    priority: 3,
    createdBy: actor,
  });
  await recordActivity({
    kind: "message",
    actorRole: "ceo",
    agentId: agent.agent_id,
    summary: `CEO messaged ${agent.agent_name}.`,
    taskId: created.taskId,
  });
  return { threadKey, taskId: created.taskId, agentId: agent.agent_id };
}

export async function postConferenceMessage(body: string, actor: string) {
  if (!body.trim()) throw new HqPolicyError("Write a message first.", 400);
  const sent = await message({ threadKey: "conference", fromRole: "ceo", body });
  await recordActivity({
    kind: "message",
    actorRole: "ceo",
    summary: "CEO posted a note to the conference room.",
  });
  return { id: sent.id };
}

export async function markThreadRead(threadKey: string) {
  await getPool().query(
    `update hq.messages set read_at = now()
      where thread_key = $1 and read_at is null and from_role <> 'ceo'`,
    [threadKey],
  );
}

export async function decideApproval(input: {
  approvalId: string;
  decision: "approved" | "rejected" | "changes_requested" | "deferred";
  note: string;
  actor: string;
}) {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const { rows } = await client.query(
      `select * from hq.approvals where id=$1 for update`,
      [input.approvalId],
    );
    const approval = rows[0];
    if (!approval || approval.status !== "pending") {
      await client.query("rollback");
      throw new HqPolicyError("That approval is no longer pending.", 409);
    }
    await client.query(
      `update hq.approvals set status=$2, decided_by=$3, decided_at=now(), decision_note=$4
        where id=$1`,
      [input.approvalId, input.decision, input.actor, input.note.slice(0, 2000)],
    );
    if (approval.task_id) {
      const taskOutcome =
        input.decision === "approved"
          ? {
              status: "blocked",
              reason:
                "CEO approved this restricted action. HQ does not perform it; complete it outside HQ.",
            }
          : input.decision === "rejected"
            ? { status: "cancelled", reason: null }
            : input.decision === "changes_requested"
              ? {
                  status: "blocked",
                  reason:
                    "CEO requested changes. Revise the proposal, then submit a new approval request.",
                }
              : {
                  status: "blocked",
                  reason: "CEO deferred this decision. It is not approved and HQ will not execute it.",
                };
      await client.query(
        `update hq.tasks
            set status=$2, blocked_reason=$3,
                cancelled_at=case when $2='cancelled' then now() else cancelled_at end,
                updated_at=now()
          where id=$1 and status not in ('completed','cancelled')`,
        [approval.task_id, taskOutcome.status, taskOutcome.reason],
      );
      await client.query(
        `update hq.executions set status='cancelled', finished_at=now(), lease_until=null
          where task_id=$1 and status in ('queued','running','waiting_approval')`,
        [approval.task_id],
      );
      if (approval.requested_by_agent_id)
        await client.query(
          `update hq.agents set status='idle', status_reason=null, current_task_id=null, last_active_at=now()
            where id=$1`,
          [approval.requested_by_agent_id],
        );
    }
    // A legal policy approval records the decision only. Publication remains an
    // external action requiring counsel and is never performed by HQ.
    if (input.decision === "approved" && approval.kind === "legal_policy") {
      const documentId =
        approval.payload && typeof approval.payload === "object"
          ? (approval.payload as { documentId?: string }).documentId
          : undefined;
      if (documentId)
        await client.query(
          `update hq.legal_documents set approval_status='approved', updated_at=now()
            where id=$1`,
          [documentId],
        );
    }
    await client.query(
      "insert into hq.audit_logs(actor,action,target,detail) values ($1,$2,$3,$4)",
      [
        input.actor,
        `hq.approval.${input.decision}`,
        String(input.approvalId),
        JSON.stringify({
          kind: approval.kind,
          title: approval.title,
          note: input.note.slice(0, 500),
          taskId: approval.task_id,
        }),
      ],
    );
    await client.query("commit");

    await recordActivity({
      kind: `approval_${input.decision}`,
      actorRole: "ceo",
      agentId: approval.requested_by_agent_id,
      summary: `CEO ${input.decision.replaceAll("_", " ")} “${approval.title}”.`,
      taskId: approval.task_id,
      projectId: approval.project_id,
    });
    if (approval.task_id)
      await getPool().query(
        `insert into hq.messages(thread_key,from_role,body,task_id)
         select 'conference','system',$1,$2`,
        [
          `CEO ${input.decision.replaceAll("_", " ")} the ${approval.kind} request “${approval.title}”.${
            input.decision === "approved"
              ? " HQ does not perform the external action."
              : input.decision === "rejected"
                ? " The task was cancelled."
                : " The task is blocked until the CEO and director resolve it."
          }`,
          approval.task_id,
        ],
      );
    return { ok: true as const };
  } catch (error) {
    await client.query("rollback").catch(() => null);
    throw error;
  } finally {
    client.release();
  }
}

export async function cancelTask(taskId: string, actor: string) {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const { rows } = await client.query(
      `select id, agent_id, project_id, title, status from hq.tasks where id=$1 for update`,
      [taskId],
    );
    const task = rows[0];
    if (!task) {
      await client.query("rollback");
      throw new HqPolicyError("That task no longer exists.", 404);
    }
    if (["completed", "cancelled"].includes(task.status)) {
      await client.query("rollback");
      throw new HqPolicyError("That task is already closed.", 409);
    }
    await client.query(
      `update hq.tasks set status='cancelled', cancelled_at=now(), updated_at=now() where id=$1`,
      [taskId],
    );
    await client.query(
      `update hq.executions set status='cancelled', finished_at=now(), lease_until=null
        where task_id=$1 and status in ('queued','running','waiting_approval')`,
      [taskId],
    );
    await client.query(
      `update hq.approvals set status='withdrawn', decided_by=$2, decided_at=now()
        where task_id=$1 and status='pending'`,
      [taskId, actor],
    );
    await client.query(
      `update hq.agents set status='idle', status_reason=null, current_task_id=null, last_active_at=now()
        where id=$1 and current_task_id=$2`,
      [task.agent_id, taskId],
    );
    await client.query("commit");
    await recordActivity({
      kind: "task_cancelled",
      actorRole: "ceo",
      agentId: task.agent_id,
      summary: `CEO cancelled “${task.title}”.`,
      taskId,
      projectId: task.project_id,
    });
    return { ok: true as const };
  } catch (error) {
    await client.query("rollback").catch(() => null);
    throw error;
  } finally {
    client.release();
  }
}

export async function retryTask(taskId: string, actor: string) {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const { rows } = await client.query(
      `select id, agent_id, project_id, title, status from hq.tasks where id=$1 for update`,
      [taskId],
    );
    const task = rows[0];
    if (!task) {
      await client.query("rollback");
      throw new HqPolicyError("That task no longer exists.", 404);
    }
    if (!["failed", "blocked", "cancelled"].includes(task.status)) {
      await client.query("rollback");
      throw new HqPolicyError(
        "Only failed, blocked or cancelled work can be retried.",
        409,
      );
    }
    await client.query(
      `update hq.tasks set status='queued', error=null, blocked_reason=null,
         cancelled_at=null, attempts=0, updated_at=now() where id=$1`,
      [taskId],
    );
    await client.query(
      `update hq.executions set status='cancelled', finished_at=now() where task_id=$1 and status in ('queued','running','waiting_approval')`,
      [taskId],
    );
    await client.query(
      `insert into hq.executions(task_id,agent_id,trigger) values ($1,$2,'retry')
       on conflict do nothing`,
      [taskId, task.agent_id],
    );
    await client.query(
      `update hq.agents set status='idle', status_reason=null, last_active_at=now() where id=$1`,
      [task.agent_id],
    );
    await client.query("commit");
    await recordActivity({
      kind: "task_retry",
      actorRole: "ceo",
      agentId: task.agent_id,
      summary: `CEO requeued “${task.title}”.`,
      taskId,
      projectId: task.project_id,
    });
    return { ok: true as const };
  } catch (error) {
    await client.query("rollback").catch(() => null);
    throw error;
  } finally {
    client.release();
  }
}

export async function setWorkforce(
  status: "active" | "paused",
  actor: string,
) {
  await getPool().query(
    `update hq.settings set workforce_status=$1, emergency_stop=case when $1='active' then false else emergency_stop end, updated_at=now() where id=true`,
    [status],
  );
  await recordAudit(actor, "hq.workforce.status", status, {});
  await recordActivity({
    kind: "workforce",
    actorRole: "ceo",
    summary:
      status === "active"
        ? "CEO resumed the AI workforce."
        : "CEO paused the AI workforce. Queued work is held.",
  });
  if (status === "paused") {
    await getPool().query(
      `update hq.executions set status='queued', lease_until=null, worker_id=null
        where status='running'`,
    );
    await getPool().query(
      `update hq.tasks set status='queued', updated_at=now()
        where status='running'`,
    );
  }
  return { ok: true as const };
}

export async function setEmergencyStop(active: boolean, actor: string) {
  await getPool().query(
    `update hq.settings set emergency_stop=$1, workforce_status=case when $1 then 'paused' else workforce_status end, updated_at=now() where id=true`,
    [active],
  );
  await recordAudit(actor, "hq.workforce.emergency_stop", String(active), {});
  await recordActivity({
    kind: "emergency",
    actorRole: "ceo",
    summary: active
      ? "CEO activated the emergency stop. All dispatch is halted."
      : "CEO released the emergency stop.",
  });
  if (active) {
    await getPool().query(
      `update hq.executions set status='queued', lease_until=null, worker_id=null
        where status='running'`,
    );
    await getPool().query(
      `update hq.tasks set status='queued', updated_at=now()
        where status='running'`,
    );
  }
  return { ok: true as const };
}

export async function setAgentPaused(
  agentId: string,
  paused: boolean,
  actor: string,
) {
  const { rows } = await getPool().query<{ name: string; department_slug: DepartmentSlug }>(
    "select name, department_slug from hq.agents where id=$1",
    [agentId],
  );
  if (!rows[0]) throw new HqPolicyError("That director does not exist.", 404);
  await getPool().query(
    `update hq.agents set paused=$2,
       status=case when $2 then 'offline' else 'idle' end,
       status_reason=case when $2 then 'Paused by the CEO.' else null end,
       current_task_id=case when $2 then null else current_task_id end
     where id=$1`,
    [agentId, paused],
  );
  await recordAudit(actor, paused ? "hq.agent.pause" : "hq.agent.resume", agentId, {
    department: rows[0].department_slug,
  });
  await recordActivity({
    kind: paused ? "agent_paused" : "agent_resumed",
    actorRole: "ceo",
    agentId,
    summary: `CEO ${paused ? "paused" : "resumed"} ${rows[0].name}.`,
  });
  return { ok: true as const };
}

export async function setDepartmentPaused(
  slug: DepartmentSlug,
  paused: boolean,
  actor: string,
) {
  const { rows } = await getPool().query(
    "update hq.departments set paused=$2 where slug=$1 returning slug",
    [slug, paused],
  );
  if (!rows[0]) throw new HqPolicyError("That department does not exist.", 404);
  await recordAudit(actor, paused ? "hq.department.pause" : "hq.department.resume", slug, {});
  await recordActivity({
    kind: paused ? "department_paused" : "department_resumed",
    actorRole: "ceo",
    summary: `CEO ${paused ? "paused" : "resumed"} the ${slug} department.`,
  });
  return { ok: true as const };
}

export async function addMemory(input: {
  scope: "company" | "department" | "agent" | "project" | "decision" | "procedure";
  title: string;
  content: string;
  department?: DepartmentSlug | null;
  agentId?: string | null;
  projectId?: string | null;
  source?: string;
  createdBy?: string;
  pinned?: boolean;
  category?: string;
  status?: "approved" | "recommendation";
}) {
  if (!input.title.trim() || !input.content.trim())
    throw new HqPolicyError("Memory needs a title and content.", 400);
  const { rows } = await getPool().query<{ id: string }>(
    `insert into hq.memory(scope,department_slug,agent_id,project_id,title,content,source,created_by,pinned,category,status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [
      input.scope,
      input.department || null,
      input.agentId || null,
      input.projectId || null,
      input.title.slice(0, 200),
      input.content.slice(0, 8000),
      input.source || "ceo",
      input.createdBy || "ceo",
      Boolean(input.pinned),
      input.category || "general",
      input.status || "approved",
    ],
  );
  return { id: rows[0].id };
}

/** CEO correction: the old record is superseded, never silently rewritten. */
export async function correctMemory(
  id: string,
  content: string,
  actor: string,
) {
  if (!content.trim()) throw new HqPolicyError("Write the corrected memory.", 400);
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const { rows } = await client.query(
      "select * from hq.memory where id=$1 and superseded_by is null for update",
      [id],
    );
    const existing = rows[0];
    if (!existing) {
      await client.query("rollback");
      throw new HqPolicyError("That memory record is not available.", 404);
    }
    const replacement = await client.query<{ id: string }>(
      `insert into hq.memory(scope,department_slug,agent_id,project_id,title,content,source,created_by,pinned,category,status,version)
       values ($1,$2,$3,$4,$5,$6,'ceo_correction',$7,$8,$9,$10,$11) returning id`,
      [
        existing.scope,
        existing.department_slug,
        existing.agent_id,
        existing.project_id,
        existing.title,
        content.slice(0, 8000),
        actor,
        existing.pinned,
        existing.category || "general",
        existing.status || "approved",
        Number(existing.version || 1) + 1,
      ],
    );
    await client.query("update hq.memory set superseded_by=$2, updated_at=now() where id=$1", [
      id,
      replacement.rows[0].id,
    ]);
    await client.query(
      "insert into hq.audit_logs(actor,action,target,detail) values ($1,'hq.memory.correct',$2,$3)",
      [id, JSON.stringify({ replacement: replacement.rows[0].id })],
    );
    await client.query("commit");
    return { id: replacement.rows[0].id };
  } catch (error) {
    await client.query("rollback").catch(() => null);
    throw error;
  } finally {
    client.release();
  }
}

type ClaimedExecution = {
  id: string;
  task_id: string;
  agent_id: string;
  attempts: number;
};

export async function recoverStaleExecutions() {
  const recovered = await getPool().query(
    `update hq.executions
        set status='queued', lease_until=null, worker_id=null, trigger='recovery', available_at=now()
      where status='running' and (lease_until is null or lease_until < now())
      returning id`,
  );
  // Only tasks with a queued execution are made claimable; a running task with
  // no active execution must not become a queue item nothing can claim.
  const tasks = await getPool().query(
    `update hq.tasks t
        set status='queued', updated_at=now()
      where t.status='running'
        and exists (
          select 1 from hq.executions e
           where e.task_id=t.id and e.status='queued'
        )
      returning id`,
  );
  return (recovered.rowCount || 0) + (tasks.rowCount || 0);
}

async function claim(workerId: string): Promise<ClaimedExecution | null> {
  const { rows } = await getPool().query<ClaimedExecution>(
    `with candidate as (
       select e.id
         from hq.executions e
         join hq.tasks t on t.id=e.task_id
         join hq.agents a on a.id=e.agent_id
         join hq.departments d on d.slug=a.department_slug
        where e.status='queued' and e.available_at <= now()
          and t.status in ('queued','assigned')
          and a.paused = false and d.paused = false
        order by t.priority asc, e.available_at asc
        for update of e skip locked
        limit 1
     )
     update hq.executions e
        set status='running', lease_until=now() + interval '${LEASE_MINUTES} minutes',
            attempts=e.attempts+1, started_at=coalesce(e.started_at, now()), worker_id=$1
       from candidate c
      where e.id=c.id
      returning e.id, e.task_id, e.agent_id, e.attempts`,
    [workerId],
  );
  return rows[0] || null;
}

/** Claim the next execution for one specific task, not the whole queue. */
async function claimTaskExecution(
  workerId: string,
  taskId: string,
): Promise<ClaimedExecution | null> {
  const { rows } = await getPool().query<ClaimedExecution>(
    `with candidate as (
       select e.id
         from hq.executions e
         join hq.tasks t on t.id=e.task_id
         join hq.agents a on a.id=e.agent_id
         join hq.departments d on d.slug=a.department_slug
        where e.status='queued' and e.available_at <= now()
          and e.task_id = $2
          and t.status in ('queued','assigned')
          and a.paused = false and d.paused = false
        order by e.available_at asc
        for update of e skip locked
        limit 1
     )
     update hq.executions e
        set status='running', lease_until=now() + interval '${LEASE_MINUTES} minutes',
            attempts=e.attempts+1, started_at=coalesce(e.started_at, now()), worker_id=$1
       from candidate c
      where e.id=c.id
       returning e.id, e.task_id, e.agent_id, e.attempts`,
    [workerId, taskId],
  );
  return rows[0] || null;
}

/**
 * Run one queued task immediately for an interactive request. It uses the same
 * claim and lease as the background worker, so a reply is never produced twice
 * and a paused workforce still refuses the work.
 */
export async function runTaskNow(
  taskId: string,
): Promise<{ claimed: boolean; outcome: string | null; reason: string | null }> {
  const settings = await readSettings();
  if (settings.emergency_stop)
    return { claimed: false, outcome: null, reason: "emergency_stop" };
  if (settings.workforce_status !== "active")
    return { claimed: false, outcome: null, reason: "workforce_paused" };

  const claimed = await claimTaskExecution(`inline-${randomUUID().slice(0, 8)}`, taskId);
  if (!claimed) return { claimed: false, outcome: null, reason: "not_claimable" };
  try {
    const outcome = await executeExecution(claimed.id);
    return { claimed: true, outcome, reason: null };
  } catch (error) {
    const text = error instanceof Error ? error.message : "Unknown execution failure";
    await getPool().query(
      `update hq.executions set status='failed', finished_at=now(), lease_until=null, error=$2
        where id=$1 and status='running'`,
      [claimed.id, text.slice(0, 2000)],
    );
    await getPool().query(
      `update hq.tasks set status='failed', error=$2, updated_at=now()
        where id=$1 and status not in ('completed','cancelled')`,
      [claimed.task_id, text.slice(0, 2000)],
    );
    await getPool().query(
      `update hq.agents set status='blocked', status_reason=$2, current_task_id=null
        where id=$1`,
      [claimed.agent_id, `Execution error: ${text}`.slice(0, 400)],
    );
    return { claimed: true, outcome: "failed", reason: text };
  }
}

type ExecutionContext = {
  execution_id: string;
  execution_attempts: number;
  task_id: string;
  title: string;
  description: string;
  kind: "objective" | "question" | "report" | "deterministic";
  execution_mode: "ai" | "deterministic";
  tool_key: string | null;
  project_id: string | null;
  objective_id: string | null;
  parent_task_id: string | null;
  requires_approval: boolean;
  restricted_action: string | null;
  task_status: string;
  handoff_depth: number;
  task_attempts: number;
  max_attempts: number;
  agent_id: string;
  agent_name: string;
  department_slug: DepartmentSlug;
  system_instructions: string;
  started_at: Date | null;
};

async function executionContext(executionId: string): Promise<ExecutionContext | null> {
  const { rows } = await getPool().query<ExecutionContext>(
    `select e.id execution_id, e.attempts execution_attempts,
            t.id task_id, t.title, t.description, t.kind, t.execution_mode, t.tool_key,
            t.project_id, t.objective_id, t.parent_task_id, t.requires_approval,
            t.restricted_action, t.status task_status, t.handoff_depth,
            t.attempts task_attempts, t.max_attempts,
            a.id agent_id, a.name agent_name, a.department_slug, a.system_instructions,
            e.started_at
       from hq.executions e
       join hq.tasks t on t.id=e.task_id
       join hq.agents a on a.id=e.agent_id
      where e.id=$1 and e.status='running'`,
    [executionId],
  );
  return rows[0] || null;
}

function durationMs(startedAt: Date | string | null) {
  if (!startedAt) return null;
  return Math.max(0, Date.now() - new Date(startedAt).getTime());
}

async function requeueForCapacity(
  context: ExecutionContext,
  retryAt: string,
  reason: string,
) {
  await getPool().query(
    `update hq.executions
        set status='queued', available_at=$2, lease_until=null, worker_id=null,
            attempts=greatest(0, attempts-1)
      where id=$1`,
    [context.execution_id, retryAt],
  );
  await getPool().query(
    `update hq.tasks set status='queued', blocked_reason=$2, updated_at=now() where id=$1`,
    [context.task_id, reason.slice(0, 400)],
  );
  await setAgent(context.agent_id, "waiting", reason, context.task_id);
  await step(context.execution_id, 90, "policy", "Queued behind free AI capacity", reason, "skipped");
  await recordActivity({
    kind: "execution_waiting",
    actorRole: "system",
    agentId: context.agent_id,
    summary: `${context.agent_name} is waiting for free AI capacity: ${reason}`,
    taskId: context.task_id,
    projectId: context.project_id,
  });
}

async function blockTask(
  context: ExecutionContext,
  reason: string,
  executionStatus: "blocked" | "failed",
) {
  await getPool().query(
    `update hq.tasks set status='blocked', blocked_reason=$2, error=$3, updated_at=now()
      where id=$1 and status not in ('completed','cancelled')`,
    [context.task_id, reason.slice(0, 400), reason.slice(0, 2000)],
  );
  await getPool().query(
    `update hq.executions set status=$2, finished_at=now(), lease_until=null, error=$3,
            duration_ms=$4 where id=$1`,
    [
      context.execution_id,
      executionStatus,
      reason.slice(0, 2000),
      durationMs(context.started_at),
    ],
  );
  await setAgent(context.agent_id, "blocked", reason, null);
  await step(context.execution_id, 99, "policy", "Work blocked", reason, "failed");
  await message({
    threadKey: `director:${context.department_slug}`,
    fromRole: "system",
    body: `Blocked: ${context.title}\n\n${reason}`,
    taskId: context.task_id,
    projectId: context.project_id,
  });
  await recordActivity({
    kind: "execution_blocked",
    actorRole: "system",
    agentId: context.agent_id,
    summary: `${context.agent_name} is blocked on “${context.title}”: ${reason}`,
    taskId: context.task_id,
    projectId: context.project_id,
  });
}

async function failExecution(context: ExecutionContext, reason: string, retryable: boolean) {
  const nextAttempt = context.task_attempts + 1;
  if (retryable && nextAttempt < context.max_attempts) {
    const delaySeconds = Math.min(900, 60 * Math.pow(2, nextAttempt));
    const retryAt = new Date(Date.now() + delaySeconds * 1000).toISOString();
    await getPool().query(
      `update hq.tasks set status='queued', attempts=$2, error=$3, updated_at=now() where id=$1`,
      [context.task_id, nextAttempt, reason.slice(0, 2000)],
    );
    await getPool().query(
      `update hq.executions
          set status='queued', available_at=$2, lease_until=null, worker_id=null,
              attempts=greatest(0, attempts-1), error=$3
        where id=$1`,
      [context.execution_id, retryAt, reason.slice(0, 2000)],
    );
    await setAgent(context.agent_id, "waiting", `Retry scheduled: ${reason}`, context.task_id);
    await step(
      context.execution_id,
      context.execution_attempts + 80,
      "note",
      `Attempt ${nextAttempt} failed; retry scheduled`,
      reason,
      "failed",
    );
    await recordActivity({
      kind: "execution_retry",
      actorRole: "system",
      agentId: context.agent_id,
      summary: `${context.agent_name} will retry “${context.title}” (attempt ${nextAttempt + 1} of ${context.max_attempts}).`,
      taskId: context.task_id,
      projectId: context.project_id,
    });
    return;
  }

  await getPool().query(
    `update hq.tasks set status='failed', attempts=$2, error=$3, updated_at=now()
      where id=$1 and status not in ('completed','cancelled')`,
    [context.task_id, nextAttempt, reason.slice(0, 2000)],
  );
  await getPool().query(
    `update hq.executions set status='failed', finished_at=now(), lease_until=null,
            error=$2, duration_ms=$3 where id=$1`,
    [context.execution_id, reason.slice(0, 2000), durationMs(context.started_at)],
  );
  await setAgent(context.agent_id, "idle", `Last task failed: ${reason}`.slice(0, 400), null);
  await step(context.execution_id, 99, "policy", "Execution failed", reason, "failed");
  await message({
    threadKey: `director:${context.department_slug}`,
    fromRole: "system",
    body: `Failed: ${context.title}\n\n${reason}`,
    taskId: context.task_id,
    projectId: context.project_id,
  });
  await recordActivity({
    kind: "execution_failed",
    actorRole: "system",
    agentId: context.agent_id,
    summary: `${context.agent_name} failed “${context.title}”: ${reason}`,
    taskId: context.task_id,
    projectId: context.project_id,
  });
}

async function completeWithDeliverable(
  context: ExecutionContext,
  input: {
    text: string;
    provider: string | null;
    model: string | null;
    inputTokens: number;
    outputTokens: number;
    tool: ToolResult | null;
    redactions: number;
  },
) {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const guard = await client.query<{ status: string }>(
      `select t.status from hq.tasks t
         join hq.executions e on e.task_id=t.id
        where e.id=$1 and e.status='running' for update of t`,
      [context.execution_id],
    );
    if (!guard.rows[0] || ["cancelled", "completed"].includes(guard.rows[0].status)) {
      await client.query("rollback");
      return false;
    }

    const documentTitle =
      input.tool?.title && context.kind !== "question"
        ? `${context.title} — ${input.tool.title}`
        : context.title;
    if (context.kind !== "question")
      await client.query(
        `insert into hq.documents(title,kind,body_md,task_id,project_id,agent_id)
         values ($1,$2,$3,$4,$5,$6)`,
        [
          documentTitle.slice(0, 300),
          context.kind === "report" ? "report" : "deliverable",
          input.text.slice(0, 60000),
          context.task_id,
          context.project_id,
          context.agent_id,
        ],
      );

    const summary = input.text.replace(/\s+/g, " ").slice(0, 600);
    if (context.kind !== "question")
      await client.query(
        `insert into hq.memory(scope,department_slug,agent_id,project_id,title,content,source,created_by)
         values ($1,$2,$3,$4,$5,$6,'execution',$7)`,
        [
          context.project_id ? "project" : "department",
          context.department_slug,
          context.agent_id,
          context.project_id,
          `Deliverable — ${context.title}`.slice(0, 200),
          input.text.slice(0, 4000),
          context.agent_name,
        ],
      );

    await client.query(
      `update hq.tasks set status='completed', result=$2, error=null, blocked_reason=null,
              completed_at=now(), updated_at=now() where id=$1`,
      [context.task_id, summary],
    );
    await client.query(
      `update hq.executions set status='completed', finished_at=now(), lease_until=null,
              provider=$2, model=$3, input_tokens=$4, output_tokens=$5, cost_micros=0,
              duration_ms=$6, error=null where id=$1`,
      [
        context.execution_id,
        input.provider,
        input.model,
        input.inputTokens,
        input.outputTokens,
        durationMs(context.started_at),
      ],
    );
    await client.query(
      `update hq.agents set status='idle', status_reason=null, current_task_id=null, last_active_at=now()
        where id=$1`,
      [context.agent_id],
    );
    await client.query(
      `insert into hq.activity(kind,actor_role,agent_id,summary,task_id,project_id,metadata)
       values ('execution_completed','agent',$1,$2,$3,$4,$5)`,
      [
        context.agent_id,
        `${context.agent_name} completed “${context.title}”.`,
        context.task_id,
        context.project_id,
        JSON.stringify({
          provider: input.provider,
          model: input.model,
          inputTokens: input.inputTokens,
          outputTokens: input.outputTokens,
          redactions: input.redactions,
        }),
      ],
    );
    if (context.kind === "question")
      await client.query(
        `insert into hq.messages(thread_key,from_role,agent_id,body,task_id,project_id)
         values ($1,'agent',$2,$3,$4,$5)`,
        [
          `director:${context.department_slug}`,
          context.agent_id,
          input.text.slice(0, 8000),
          context.task_id,
          context.project_id,
        ],
      );
    else
      await client.query(
        `insert into hq.messages(thread_key,from_role,agent_id,body,task_id,project_id)
         values ($1,'agent',$2,$3,$4,$5)`,
        [
          `director:${context.department_slug}`,
          context.agent_id,
          `Completed “${context.title}”.\n\n${summary}${
            input.tool ? `\n\nEvidence: ${input.tool.summary}` : ""
          }`,
          context.task_id,
          context.project_id,
        ],
      );
    await client.query("commit");
    return true;
  } catch (error) {
    await client.query("rollback").catch(() => null);
    throw error;
  } finally {
    client.release();
  }
}

async function createHandoff(
  context: ExecutionContext,
  handoff: { to: DepartmentSlug; reason: string },
  resultText: string,
) {
  if (context.handoff_depth >= 2 || handoff.to === context.department_slug) return null;
  const created = await createTask({
    department: handoff.to,
    title: `Handoff from ${context.agent_name}: ${handoff.reason}`.slice(0, 300),
    description: [
      `Requested by ${context.agent_name} (${context.department_slug}) while completing “${context.title}”.`,
      "",
      `Reason: ${handoff.reason}`,
      "",
      "Context from the originating deliverable:",
      resultText.slice(0, 3000),
    ].join("\n"),
    kind: "objective",
    projectId: context.project_id,
    parentTaskId: context.task_id,
    handoffDepth: context.handoff_depth + 1,
    createdBy: `agent:${context.agent_name}`,
  });
  await message({
    threadKey: "conference",
    fromRole: "agent",
    agentId: context.agent_id,
    toAgentId: created.agentId,
    body: `${context.agent_name} → ${handoff.to}: ${handoff.reason}`,
    taskId: created.taskId,
    projectId: context.project_id,
  });
  await recordActivity({
    kind: "handoff",
    actorRole: "agent",
    agentId: context.agent_id,
    summary: `${context.agent_name} handed work to ${handoff.to}: ${handoff.reason}`,
    taskId: created.taskId,
    projectId: context.project_id,
  });
  return created.taskId;
}

async function memoryContext(context: ExecutionContext) {
  const { rows } = await getPool().query(
    `select scope, title, content from hq.memory
      where superseded_by is null
        and (scope in ('company','procedure')
          or (scope = 'department' and department_slug = $1)
          or (scope = 'agent' and agent_id = $2)
          or (scope = 'project' and project_id = $3))
      order by pinned desc, updated_at desc limit 12`,
    [context.department_slug, context.agent_id, context.project_id],
  );
  return rows
    .map((row: any) => `[${row.scope}] ${row.title}: ${String(row.content).slice(0, 700)}`)
    .join("\n\n");
}

async function dependenciesReady(taskId: string) {
  const { rows } = await getPool().query<{ title: string; status: string }>(
    `select t.title, t.status
       from hq.task_dependencies d join hq.tasks t on t.id = d.depends_on_task_id
      where d.task_id = $1 and t.status not in ('completed')`,
    [taskId],
  );
  return rows;
}

function buildPrompt(context: ExecutionContext, tool: ToolResult | null, memory: string) {
  return [
    `Assignment: ${context.title}`,
    "",
    "CEO instruction:",
    context.description.slice(0, 5000),
    "",
    context.project_id ? `Project: ${context.project_id}` : "",
    memory ? `Relevant company memory:\n${memory}` : "",
    tool
      ? `Internal tool evidence (recorded by HQ; do not contradict it):\n${tool.markdown.slice(0, 5000)}`
      : "No internal tool evidence was available for this assignment.",
    "",
    "Deliver the work now as polished markdown. Use only the evidence above and clearly mark anything that is not connected. Do not claim external actions, deployments, payments or customer contact. End with next steps for the CEO.",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function executeExecution(executionId: string): Promise<string> {
  const context = await executionContext(executionId);
  if (!context) return "skipped";

  if (context.task_status === "cancelled") {
    await getPool().query(
      `update hq.executions set status='cancelled', finished_at=now(), lease_until=null where id=$1`,
      [executionId],
    );
    return "cancelled";
  }

  await getPool().query(
    `update hq.tasks set status='running', started_at=coalesce(started_at,now()), updated_at=now()
      where id=$1 and status in ('queued','assigned')`,
    [context.task_id],
  );
  await setAgent(
    context.agent_id,
    "working",
    `Executing: ${context.title}`.slice(0, 400),
    context.task_id,
  );
  await step(executionId, 1, "context", "Assignment context assembled", [
    `Director: ${context.agent_name} (${context.department_slug})`,
    `Task: ${context.title}`,
    `Mode: ${context.execution_mode}`,
    `Attempt: ${context.execution_attempts}`,
  ].join("\n"));

  const dependencies = await dependenciesReady(context.task_id);
  if (dependencies.length) {
    const reason = `Waiting on dependent work: ${dependencies
      .map((dependency) => `${dependency.title} (${dependency.status})`)
      .join(", ")}`;
    await blockTask(context, reason, "blocked");
    return "blocked";
  }

  if (context.requires_approval) {
    const { rows } = await getPool().query<{ id: string; status: string }>(
      `select id, status from hq.approvals where task_id=$1 order by created_at desc limit 1`,
      [context.task_id],
    );
    const approval = rows[0];
    if (!approval) {
      const created = await getPool().query<{ id: string }>(
        `insert into hq.approvals(kind,title,summary,requested_by_agent_id,task_id,project_id,payload)
         values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [
          approvalKindFor((context.restricted_action || "purchase") as any),
          `Approval required: ${context.title}`.slice(0, 255),
          "This task carries a restricted intent. HQ will not perform the action itself.",
          context.agent_id,
          context.task_id,
          context.project_id,
          JSON.stringify({ request: context.description.slice(0, 4000) }),
        ],
      );
      await getPool().query(
        `update hq.tasks set status='awaiting_approval', approval_id=$2, updated_at=now() where id=$1`,
        [context.task_id, created.rows[0].id],
      );
      await getPool().query(
        `update hq.executions set status='waiting_approval', finished_at=now(), lease_until=null where id=$1`,
        [executionId],
      );
      await step(executionId, 2, "policy", "Approval request created", created.rows[0].id);
      await recordActivity({
        kind: "approval_requested",
        actorRole: "agent",
        agentId: context.agent_id,
        summary: `${context.agent_name} requested CEO approval: ${context.title}`,
        taskId: context.task_id,
        projectId: context.project_id,
      });
      return "waiting_approval";
    }
    if (approval.status === "approved") {
      await getPool().query(
        `update hq.executions set status='completed', finished_at=now(), lease_until=null where id=$1`,
        [executionId],
      );
      await step(
        executionId,
        2,
        "policy",
        "Approval recorded",
        "The CEO approved this restricted action. HQ does not perform the external action.",
        "skipped",
      );
      return "completed";
    }
    await getPool().query(
      `update hq.executions set status='waiting_approval', finished_at=now(), lease_until=null where id=$1`,
      [executionId],
    );
    await getPool().query(
      `update hq.tasks set status='awaiting_approval', approval_id=$2, updated_at=now()
        where id=$1 and status not in ('completed','cancelled')`,
      [context.task_id, approval.id],
    );
    await setAgent(
      context.agent_id,
      "awaiting_approval",
      "A restricted action needs CEO approval.",
      context.task_id,
    );
    await step(executionId, 2, "policy", "Approval still pending", `Approval ${approval.id}`);
    return "waiting_approval";
  }

  let toolResult: ToolResult | null = null;
  if (context.tool_key) {
    try {
      assertAgentCanUseTool(context.department_slug, context.tool_key);
      toolResult = await runInternalTool(context.tool_key as ToolKey, {
        department: context.department_slug,
        agentName: context.agent_name,
        taskTitle: context.title,
      });
      await step(executionId, 3, "tool", toolResult.title, toolResult.summary);
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "The internal tool could not run.";
      await step(executionId, 3, "tool", "Tool refused", reason, "failed");
      await recordAudit(context.agent_name, "hq.tool.denied", context.department_slug, {
        tool: context.tool_key,
        reason,
      });
      await blockTask(context, reason, "blocked");
      return "blocked";
    }
  }

  if (context.execution_mode === "deterministic") {
    if (!toolResult) {
      await blockTask(
        context,
        "No deterministic tool is configured for this task.",
        "blocked",
      );
      return "blocked";
    }
    const text = [
      `# ${context.title}`,
      "",
      toolResult.markdown,
      "",
      "---",
      "Produced by deterministic HQ tooling from recorded Zenvio data. No AI provider was used and no external action was taken.",
    ].join("\n");
    const done = await completeWithDeliverable(context, {
      text,
      provider: null,
      model: null,
      inputTokens: 0,
      outputTokens: 0,
      tool: toolResult,
      redactions: 0,
    });
    return done ? "completed" : "cancelled";
  }

  const memory = await memoryContext(context);
  await step(
    executionId,
    4,
    "plan",
    "Director briefing prepared",
    `${memory ? "Memory attached" : "No memory attached"}; internal evidence ${
      toolResult ? "attached" : "unavailable"
    }.`,
  );

  const settings = await readSettings();
  const outcome = await generateText({
    system: context.system_instructions,
    prompt: buildPrompt(context, toolResult, memory),
    maxOutputTokens: Math.min(2000, settings.per_task_token_limit),
  });

  if (!outcome.ok) {
    if (outcome.reason === "quota_exhausted" || outcome.reason === "rate_limited") {
      await requeueForCapacity(
        context,
        outcome.retryAt || new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        outcome.message,
      );
      return "waiting";
    }
    if (outcome.reason === "paid_blocked") {
      await recordAudit(context.agent_name, "hq.ai.paid_blocked", "gateway", {
        message: outcome.message,
      });
      await blockTask(context, outcome.message, "failed");
      return "blocked";
    }
    if (outcome.reason === "not_configured") {
      await blockTask(context, outcome.message, "blocked");
      return "blocked";
    }
    await failExecution(context, outcome.message, true);
    return "retry";
  }

  await step(
    executionId,
    5,
    "model",
    `${outcome.provider} · ${outcome.model}`,
    `${outcome.inputTokens} input tokens, ${outcome.outputTokens} output tokens, ${outcome.redactions} redactions, $0.00 cost.`,
  );

  const completed = await completeWithDeliverable(context, {
    text: outcome.text,
    provider: outcome.provider,
    model: outcome.model,
    inputTokens: outcome.inputTokens,
    outputTokens: outcome.outputTokens,
    tool: toolResult,
    redactions: outcome.redactions,
  });
  if (!completed) return "cancelled";

  const handoff = parseHandoff(outcome.text, context.department_slug);
  if (handoff) {
    const handoffTask = await createHandoff(context, handoff, outcome.text);
    if (handoffTask)
      await step(executionId, 6, "handoff", `Handoff to ${handoff.to}`, handoff.reason);
  }
  return "completed";
}

export type WorkerResult = {
  workerId: string;
  ran: number;
  completed: number;
  waiting: number;
  waitingApproval: number;
  blocked: number;
  failed: number;
  cancelled: number;
  recovered: number;
  skipped?: string;
};

export async function runWorker(options?: {
  limit?: number;
  trigger?: "ceo" | "worker";
}): Promise<WorkerResult> {
  const settings = await readSettings();
  const workerId = `worker-${randomUUID().slice(0, 8)}`;
  const result: WorkerResult = {
    workerId,
    ran: 0,
    completed: 0,
    waiting: 0,
    waitingApproval: 0,
    blocked: 0,
    failed: 0,
    cancelled: 0,
    recovered: 0,
  };
  if (settings.emergency_stop) {
    result.skipped = "emergency_stop";
    return result;
  }
  if (settings.workforce_status !== "active") {
    result.skipped = "workforce_paused";
    return result;
  }

  result.recovered = await recoverStaleExecutions();
  const limit = Math.min(10, Math.max(1, options?.limit ?? settings.worker_batch_size));

  for (let index = 0; index < limit; index += 1) {
    const claimed = await claim(workerId);
    if (!claimed) break;
    result.ran += 1;
    try {
      const outcome = await executeExecution(claimed.id);
      if (outcome === "completed") result.completed += 1;
      else if (outcome === "waiting") result.waiting += 1;
      else if (outcome === "waiting_approval") result.waitingApproval += 1;
      else if (outcome === "blocked") result.blocked += 1;
      else if (outcome === "retry") result.failed += 1;
      else if (outcome === "cancelled") result.cancelled += 1;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown execution failure";
      await getPool().query(
        `update hq.executions set status='failed', finished_at=now(), lease_until=null,
                error=$2 where id=$1 and status='running'`,
        [claimed.id, message.slice(0, 2000)],
      );
      await getPool().query(
        `update hq.tasks set status='failed', error=$2, updated_at=now()
          where id=$1 and status not in ('completed','cancelled')`,
        [claimed.task_id, message.slice(0, 2000)],
      );
      await getPool().query(
        `update hq.agents set status='blocked', status_reason=$2, current_task_id=null
          where id=$1`,
        [claimed.agent_id, `Execution error: ${message}`.slice(0, 400)],
      );
      result.failed += 1;
    }
  }

  await getPool().query(
    `update hq.settings set last_worker_at=now(), last_worker_error=null, updated_at=now() where id=true`,
  );
  return result;
}

export async function retryOrResumeFailure(workerId: string, message: string) {
  await getPool().query(
    `update hq.settings set last_worker_at=now(), last_worker_error=$2, updated_at=now() where id=true`,
    [workerId, message.slice(0, 500)],
  );
}

export { iso };
