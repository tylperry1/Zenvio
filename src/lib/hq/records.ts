import { getPool } from "../db";

/** Append an immutable audit entry. The table rejects updates and deletes. */
export async function recordAudit(
  actor: string,
  action: string,
  target: string,
  detail: Record<string, unknown> = {},
) {
  await getPool().query(
    "insert into hq.audit_logs(actor,action,target,detail) values ($1,$2,$3,$4)",
    [actor, action, target, JSON.stringify(detail)],
  );
}

/** Record a company activity entry shown to the CEO. */
export async function recordActivity(input: {
  kind: string;
  actorRole?: "ceo" | "agent" | "system";
  agentId?: string | null;
  summary: string;
  taskId?: string | null;
  projectId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  await getPool().query(
    `insert into hq.activity(kind,actor_role,agent_id,summary,task_id,project_id,metadata)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.kind,
      input.actorRole || "system",
      input.agentId || null,
      input.summary.slice(0, 500),
      input.taskId || null,
      input.projectId || null,
      JSON.stringify(input.metadata || {}),
    ],
  );
}
