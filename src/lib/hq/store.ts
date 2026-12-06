/**
 * HQ read model. Every value returned here comes from a recorded row — there
 * are no synthetic metrics. Missing sources are reported as unavailable.
 */
import { getPool } from "../db";
import { readSettings, type HqSettings } from "./config";
import {
  department as departmentMeta,
  statusMeta,
  taskStatusMeta,
  type AgentStatus,
  type DepartmentSlug,
  type TaskStatus,
} from "./registry";

const iso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

export type AgentStats = {
  completed: number;
  failed: number;
  active: number;
  awaitingApproval: number;
  total: number;
  handoffs: number;
  averageDurationMs: number | null;
};

export type HqAgent = {
  id: string;
  department: DepartmentSlug;
  departmentName: string;
  departmentAccent: string;
  name: string;
  title: string;
  initials: string;
  avatarTone: string;
  jobDescription: string;
  responsibilities: string[];
  objectives: string[];
  tools: string[];
  modelProvider: string;
  modelName: string;
  status: AgentStatus;
  statusLabel: string;
  statusReason: string | null;
  paused: boolean;
  currentTaskId: string | null;
  currentTaskTitle: string | null;
  lastActiveAt: string | null;
  stats: AgentStats;
};

type AgentRow = {
  id: string;
  department_slug: DepartmentSlug;
  name: string;
  title: string;
  initials: string;
  avatar_tone: string;
  job_description: string;
  responsibilities: unknown;
  objectives: unknown;
  tools: unknown;
  model_provider: string;
  model_name: string;
  status: AgentStatus;
  status_reason: string | null;
  paused: boolean;
  current_task_id: string | null;
  current_task_title: string | null;
  last_active_at: Date | null;
  completed: number;
  failed: number;
  active: number;
  awaiting: number;
  total: number;
  average_duration_ms: number | null;
};

export async function listAgents(): Promise<HqAgent[]> {
  const [agents, handoffs] = await Promise.all([
    getPool().query<AgentRow>(
      `select a.*, t.title as current_task_title,
              coalesce(s.completed,0)::int completed,
              coalesce(s.failed,0)::int failed,
              coalesce(s.active,0)::int active,
              coalesce(s.awaiting,0)::int awaiting,
              coalesce(s.total,0)::int total,
              d.avg_ms average_duration_ms
         from hq.agents a
         join hq.departments dept on dept.slug = a.department_slug
         left join hq.tasks t on t.id = a.current_task_id
         left join lateral (
           select count(*) filter (where tasks.status = 'completed') completed,
                  count(*) filter (where tasks.status = 'failed') failed,
                  count(*) filter (where tasks.status in ('queued','assigned','running','reviewing')) active,
                  count(*) filter (where tasks.status = 'awaiting_approval') awaiting,
                  count(*) total
             from hq.tasks tasks where tasks.agent_id = a.id
         ) s on true
         left join lateral (
           select avg(e.duration_ms)::int avg_ms
             from hq.executions e where e.agent_id = a.id and e.status = 'completed'
         ) d on true
        order by dept.sort`,
    ),
    getPool().query<{ agent_id: string; count: number }>(
      `select agent_id, count(*)::int count from hq.tasks
        where parent_task_id is not null group by agent_id`,
    ),
  ]);
  const handoffCounts = new Map(handoffs.rows.map((row) => [row.agent_id, row.count]));
  return agents.rows.map((row) => {
    const meta = departmentMeta(row.department_slug);
    return {
      id: row.id,
      department: row.department_slug,
      departmentName: meta.name,
      departmentAccent: meta.accent,
      name: row.name,
      title: row.title,
      initials: row.initials,
      avatarTone: row.avatar_tone,
      jobDescription: row.job_description,
      responsibilities: Array.isArray(row.responsibilities)
        ? (row.responsibilities as string[])
        : [],
      objectives: Array.isArray(row.objectives) ? (row.objectives as string[]) : [],
      tools: Array.isArray(row.tools) ? (row.tools as string[]) : [],
      modelProvider: row.model_provider,
      modelName: row.model_name,
      status: row.status,
      statusLabel: statusMeta[row.status]?.label || row.status,
      statusReason: row.status_reason,
      paused: row.paused,
      currentTaskId: row.current_task_id,
      currentTaskTitle: row.current_task_title,
      lastActiveAt: iso(row.last_active_at),
      stats: {
        completed: row.completed,
        failed: row.failed,
        active: row.active,
        awaitingApproval: row.awaiting,
        total: row.total,
        handoffs: handoffCounts.get(row.id) || 0,
        averageDurationMs: row.average_duration_ms,
      },
    };
  });
}

export type HqObjective = {
  id: string;
  title: string;
  detail: string;
  department: DepartmentSlug;
  status: string;
  priority: number;
  targetDate: string | null;
  createdAt: string | null;
};

export async function listObjectives(limit = 20): Promise<HqObjective[]> {
  const { rows } = await getPool().query(
    `select id, title, detail, department_slug, status, priority, target_date, created_at
       from hq.objectives where status <> 'archived'
      order by case status when 'active' then 0 when 'paused' then 1 else 2 end,
               priority asc, created_at desc limit $1`,
    [limit],
  );
  return rows.map((row: any) => ({
    id: row.id,
    title: row.title,
    detail: row.detail,
    department: row.department_slug,
    status: row.status,
    priority: row.priority,
    targetDate: row.target_date ? String(row.target_date).slice(0, 10) : null,
    createdAt: iso(row.created_at),
  }));
}

export type HqTask = {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  statusLabel: string;
  tone: string;
  priority: number;
  kind: string;
  department: DepartmentSlug;
  agentId: string;
  agentName: string;
  agentInitials: string;
  projectId: string | null;
  projectName: string | null;
  parentTaskId: string | null;
  result: string | null;
  error: string | null;
  blockedReason: string | null;
  requiresApproval: boolean;
  restrictedAction: string | null;
  approvalId: string | null;
  attempts: number;
  maxAttempts: number;
  createdAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  dueAt: string | null;
  execution: {
    id: string;
    status: string;
    attempts: number;
    provider: string | null;
    model: string | null;
    durationMs: number | null;
    availableAt: string | null;
    error: string | null;
  } | null;
};

const taskSelect = `select t.id, t.title, t.description, t.status, t.priority, t.kind,
       t.department_slug, t.agent_id, a.name agent_name, a.initials agent_initials,
       t.project_id, p.name project_name, t.parent_task_id, t.result, t.error,
       t.blocked_reason, t.requires_approval, t.restricted_action, t.approval_id,
       t.attempts, t.max_attempts, t.created_at, t.started_at, t.completed_at, t.due_at,
       e.id execution_id, e.status execution_status, e.attempts execution_attempts,
       e.provider, e.model, e.duration_ms, e.available_at, e.error execution_error
  from hq.tasks t
  join hq.agents a on a.id = t.agent_id
  left join hq.projects p on p.id = t.project_id
  left join lateral (
    select x.* from hq.executions x where x.task_id = t.id
     order by x.created_at desc limit 1
  ) e on true`;

function mapTask(row: any): HqTask {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    statusLabel: taskStatusMeta[row.status as TaskStatus]?.label || row.status,
    tone: taskStatusMeta[row.status as TaskStatus]?.tone || "neutral",
    priority: row.priority,
    kind: row.kind,
    department: row.department_slug,
    agentId: row.agent_id,
    agentName: row.agent_name,
    agentInitials: row.agent_initials,
    projectId: row.project_id,
    projectName: row.project_name,
    parentTaskId: row.parent_task_id,
    result: row.result,
    error: row.error,
    blockedReason: row.blocked_reason,
    requiresApproval: row.requires_approval,
    restrictedAction: row.restricted_action,
    approvalId: row.approval_id,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    createdAt: iso(row.created_at),
    startedAt: iso(row.started_at),
    completedAt: iso(row.completed_at),
    dueAt: iso(row.due_at),
    execution: row.execution_id
      ? {
          id: row.execution_id,
          status: row.execution_status,
          attempts: row.execution_attempts,
          provider: row.provider,
          model: row.model,
          durationMs: row.duration_ms,
          availableAt: iso(row.available_at),
          error: row.execution_error,
        }
      : null,
  };
}

export async function listTasks(input?: {
  department?: DepartmentSlug;
  status?: TaskStatus;
  limit?: number;
}): Promise<HqTask[]> {
  const values: unknown[] = [];
  const where: string[] = [];
  if (input?.department) {
    values.push(input.department);
    where.push(`t.department_slug = $${values.length}`);
  }
  if (input?.status) {
    values.push(input.status);
    where.push(`t.status = $${values.length}`);
  }
  values.push(Math.min(200, Math.max(1, input?.limit ?? 100)));
  const { rows } = await getPool().query(
    `${taskSelect}
      ${where.length ? `where ${where.join(" and ")}` : ""}
      order by
        case t.status when 'running' then 0 when 'awaiting_approval' then 1
          when 'queued' then 2 when 'blocked' then 3 when 'failed' then 4
          when 'assigned' then 5 when 'reviewing' then 6 when 'completed' then 7 else 8 end,
        t.priority asc, t.created_at desc
      limit $${values.length}`,
    values,
  );
  return rows.map(mapTask);
}

export async function getTask(id: string): Promise<HqTask | null> {
  const { rows } = await getPool().query(`${taskSelect} where t.id = $1`, [id]);
  return rows[0] ? mapTask(rows[0]) : null;
}

export type HqTaskDetail = {
  task: HqTask;
  steps: {
    id: string;
    kind: string;
    title: string;
    detail: string;
    status: string;
    executionId: string;
    provider: string | null;
    model: string | null;
    inputTokens: number;
    outputTokens: number;
    durationMs: number | null;
    createdAt: string | null;
  }[];
  documents: { id: string; title: string; kind: string; bodyMd: string; createdAt: string | null }[];
};

/** Full trace for one task: execution steps plus its deliverables. */
export async function taskDetail(id: string): Promise<HqTaskDetail | null> {
  const task = await getTask(id);
  if (!task) return null;
  const [steps, documents] = await Promise.all([
    getPool().query(
      `select s.id, s.seq, s.kind, s.title, s.detail, s.status, s.created_at,
              e.id execution_id, e.provider, e.model, e.input_tokens, e.output_tokens, e.duration_ms
         from hq.execution_steps s
         join hq.executions e on e.id = s.execution_id
        where e.task_id = $1
        order by s.created_at asc, s.seq asc`,
      [id],
    ),
    getPool().query(
      `select id, title, kind, body_md, created_at from hq.documents
        where task_id = $1 order by created_at desc`,
      [id],
    ),
  ]);
  return {
    task,
    steps: steps.rows.map((row: any) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      detail: row.detail,
      status: row.status,
      executionId: row.execution_id,
      provider: row.provider,
      model: row.model,
      inputTokens: Number(row.input_tokens || 0),
      outputTokens: Number(row.output_tokens || 0),
      durationMs: row.duration_ms,
      createdAt: iso(row.created_at),
    })),
    documents: documents.rows.map((row: any) => ({
      id: row.id,
      title: row.title,
      kind: row.kind,
      bodyMd: row.body_md,
      createdAt: iso(row.created_at),
    })),
  };
}

export type HqProject = {
  id: string;
  name: string;
  description: string;
  department: DepartmentSlug;
  ownerAgentId: string;
  ownerName: string;
  status: string;
  priority: number;
  startDate: string | null;
  targetDate: string | null;
  createdAt: string | null;
  taskCounts: Record<string, number>;
};

export async function listProjects(): Promise<HqProject[]> {
  const { rows } = await getPool().query(
    `select p.*, a.name owner_name,
            coalesce(jsonb_object_agg(t.status, t.count) filter (where t.status is not null), '{}'::jsonb) counts
       from hq.projects p
       join hq.agents a on a.id = p.owner_agent_id
       left join lateral (
         select status, count(*)::int count from hq.tasks where project_id = p.id group by status
       ) t on true
      group by p.id, a.name
      order by case p.status when 'active' then 0 when 'draft' then 1 else 2 end,
               p.priority asc, p.created_at desc
      limit 100`,
  );
  return rows.map((row: any) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    department: row.department_slug,
    ownerAgentId: row.owner_agent_id,
    ownerName: row.owner_name,
    status: row.status,
    priority: row.priority,
    startDate: row.start_date ? String(row.start_date).slice(0, 10) : null,
    targetDate: row.target_date ? String(row.target_date).slice(0, 10) : null,
    createdAt: iso(row.created_at),
    taskCounts: row.counts && typeof row.counts === "object" ? row.counts : {},
  }));
}

export type HqApproval = {
  id: string;
  kind: string;
  title: string;
  summary: string;
  status: string;
  requestedByAgentId: string | null;
  requestedByName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  projectId: string | null;
  payload: Record<string, unknown>;
  benefit: string;
  risks: string;
  costImplication: string;
  dependencies: string;
  evidence: Record<string, unknown>;
  recommendedDecision: string;
  deadline: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export async function listApprovals(): Promise<HqApproval[]> {
  const { rows } = await getPool().query(
    `select ap.*, a.name requested_by_name, t.title task_title
       from hq.approvals ap
       left join hq.agents a on a.id = ap.requested_by_agent_id
       left join hq.tasks t on t.id = ap.task_id
      order by case ap.status when 'pending' then 0 else 1 end, ap.created_at desc
      limit 100`,
  );
  return rows.map((row: any) => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    summary: row.summary,
    status: row.status,
    requestedByAgentId: row.requested_by_agent_id,
    requestedByName: row.requested_by_name,
    taskId: row.task_id,
    taskTitle: row.task_title,
    projectId: row.project_id,
    payload: row.payload && typeof row.payload === "object" ? row.payload : {},
    benefit: row.benefit || "",
    risks: row.risks || "",
    costImplication: row.cost_implication || "",
    dependencies: row.dependencies || "",
    evidence: row.evidence && typeof row.evidence === "object" ? row.evidence : {},
    recommendedDecision: row.recommended_decision || "",
    deadline: iso(row.deadline),
    decidedBy: row.decided_by,
    decidedAt: iso(row.decided_at),
    decisionNote: row.decision_note,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  }));
}

export type HqMessage = {
  id: string;
  threadKey: string;
  fromRole: "ceo" | "agent" | "system";
  agentId: string | null;
  agentName: string | null;
  agentInitials: string | null;
  body: string;
  taskId: string | null;
  projectId: string | null;
  readAt: string | null;
  createdAt: string | null;
};

export async function listThreadMessages(threadKey: string, limit = 60): Promise<HqMessage[]> {
  const { rows } = await getPool().query(
    `select m.*, a.name agent_name, a.initials agent_initials
       from hq.messages m
       left join hq.agents a on a.id = m.agent_id
      where m.thread_key = $1
      order by m.created_at asc limit $2`,
    [threadKey, Math.min(200, limit)],
  );
  return rows.map(mapMessage);
}

function mapMessage(row: any): HqMessage {
  return {
    id: row.id,
    threadKey: row.thread_key,
    fromRole: row.from_role,
    agentId: row.agent_id,
    agentName: row.agent_name ?? null,
    agentInitials: row.agent_initials ?? null,
    body: row.body,
    taskId: row.task_id,
    projectId: row.project_id,
    readAt: iso(row.read_at),
    createdAt: iso(row.created_at),
  };
}

export type HqThread = {
  threadKey: string;
  label: string;
  department: DepartmentSlug | null;
  lastBody: string;
  lastAt: string | null;
  unread: number;
  messageCount: number;
};

export async function listThreads(): Promise<HqThread[]> {
  const [agents, threads] = await Promise.all([
    listAgents(),
    getPool().query(
      `select thread_key,
              max(created_at) last_at,
              count(*)::int message_count,
              count(*) filter (where read_at is null and from_role <> 'ceo')::int unread,
              (array_agg(body order by created_at desc))[1] last_body
         from hq.messages group by thread_key order by max(created_at) desc limit 50`,
    ),
  ]);
  const byDepartment = new Map(agents.map((agent) => [`director:${agent.department}`, agent]));
  return threads.rows.map((row: any) => {
    const agent = byDepartment.get(row.thread_key);
    return {
      threadKey: row.thread_key,
      label: agent ? agent.name : row.thread_key === "conference" ? "Conference room" : "CEO inbox",
      department: agent?.department ?? null,
      lastBody: String(row.last_body || "").slice(0, 180),
      lastAt: iso(row.last_at),
      unread: row.unread,
      messageCount: row.message_count,
    };
  });
}

export type HqMemory = {
  id: string;
  scope: string;
  category: string;
  status: string;
  version: number;
  department: DepartmentSlug | null;
  agentId: string | null;
  projectId: string | null;
  title: string;
  content: string;
  source: string;
  createdBy: string;
  pinned: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};

export async function listMemory(search?: string, limit = 100): Promise<HqMemory[]> {
  const values: unknown[] = [];
  let where = "where m.superseded_by is null";
  if (search && search.trim()) {
    values.push(`%${search.trim().slice(0, 120)}%`);
    where += ` and (m.title ilike $${values.length} or m.content ilike $${values.length})`;
  }
  values.push(Math.min(300, limit));
  const { rows } = await getPool().query(
    `select m.* from hq.memory m ${where}
      order by m.pinned desc, m.updated_at desc limit $${values.length}`,
    values,
  );
  return rows.map((row: any) => ({
    id: row.id,
    scope: row.scope,
    category: row.category || "general",
    status: row.status || "approved",
    version: Number(row.version || 1),
    department: row.department_slug,
    agentId: row.agent_id,
    projectId: row.project_id,
    title: row.title,
    content: row.content,
    source: row.source,
    createdBy: row.created_by,
    pinned: row.pinned,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  }));
}

export type HqDocument = {
  id: string;
  title: string;
  kind: string;
  bodyMd: string;
  taskId: string | null;
  projectId: string | null;
  agentId: string | null;
  agentName: string | null;
  createdAt: string | null;
};

export async function listDocuments(input?: {
  department?: DepartmentSlug;
  limit?: number;
}): Promise<HqDocument[]> {
  const values: unknown[] = [];
  let where = "";
  if (input?.department) {
    values.push(input.department);
    where = `where a.department_slug = $${values.length}`;
  }
  values.push(Math.min(100, input?.limit ?? 30));
  const { rows } = await getPool().query(
    `select d.*, a.name agent_name from hq.documents d
       left join hq.agents a on a.id = d.agent_id ${where}
      order by d.created_at desc limit $${values.length}`,
    values,
  );
  return rows.map((row: any) => ({
    id: row.id,
    title: row.title,
    kind: row.kind,
    bodyMd: row.body_md,
    taskId: row.task_id,
    projectId: row.project_id,
    agentId: row.agent_id,
    agentName: row.agent_name ?? null,
    createdAt: iso(row.created_at),
  }));
}

export type HqActivity = {
  id: string;
  kind: string;
  actorRole: string;
  agentId: string | null;
  agentName: string | null;
  summary: string;
  taskId: string | null;
  projectId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string | null;
};

export async function listActivity(limit = 30): Promise<HqActivity[]> {
  const { rows } = await getPool().query(
    `select act.*, a.name agent_name from hq.activity act
       left join hq.agents a on a.id = act.agent_id
      order by act.created_at desc limit $1`,
    [Math.min(200, limit)],
  );
  return rows.map((row: any) => ({
    id: row.id,
    kind: row.kind,
    actorRole: row.actor_role,
    agentId: row.agent_id,
    agentName: row.agent_name ?? null,
    summary: row.summary,
    taskId: row.task_id,
    projectId: row.project_id,
    metadata: row.metadata && typeof row.metadata === "object" ? row.metadata : {},
    createdAt: iso(row.created_at),
  }));
}

export type HqReport = {
  id: string;
  kind: string;
  periodStart: string;
  periodEnd: string;
  title: string;
  bodyMd: string;
  evidence: Record<string, unknown>;
  generatedAt: string | null;
};

export async function listReports(limit = 12): Promise<HqReport[]> {
  const { rows } = await getPool().query(
    `select * from hq.reports order by generated_at desc limit $1`,
    [Math.min(60, limit)],
  );
  return rows.map((row: any) => ({
    id: row.id,
    kind: row.kind,
    periodStart: String(row.period_start).slice(0, 10),
    periodEnd: String(row.period_end).slice(0, 10),
    title: row.title,
    bodyMd: row.body_md,
    evidence: row.evidence && typeof row.evidence === "object" ? row.evidence : {},
    generatedAt: iso(row.generated_at),
  }));
}

export type FinanceSnapshot = {
  generatedAt: string;
  revenue: {
    connected: boolean;
    source: string;
    activePaidSubscriptions: number;
    reconciledSnapshots: number;
    totalSnapshots: number;
    mrrCents: number | null;
    currencies: string[];
    reconciledAt: string | null;
    note: string;
  };
  accounts: { connected: boolean; total: number | null };
  expenses: { connected: false; note: string };
  aiUsage: {
    monthRequests: number;
    monthInputTokens: number;
    monthOutputTokens: number;
    monthFailures: number;
    monthCostMicros: 0;
    byProvider: { provider: string; model: string; requests: number; tokens: number }[];
  };
  hqActivity: {
    documents: number;
    completedFinanceTasks: number;
    reports: number;
  };
};

export async function financeSnapshot(): Promise<FinanceSnapshot> {
  const generatedAt = new Date().toISOString();

  let revenue: FinanceSnapshot["revenue"] = {
    connected: false,
    source: "Stripe reconciled subscription snapshots",
    activePaidSubscriptions: 0,
    reconciledSnapshots: 0,
    totalSnapshots: 0,
    mrrCents: null,
    currencies: [],
    reconciledAt: null,
    note: "No reconciled subscription snapshots exist yet. Revenue is not connected.",
  };
  try {
    const { rows } = await getPool().query(
      `select count(*)::int total,
              count(*) filter (where complete)::int reconciled,
              count(*) filter (where complete and coalesce(mrr_cents,0) > 0)::int active_paid,
              coalesce(sum(mrr_cents) filter (where complete and coalesce(mrr_cents,0) > 0),0)::text mrr,
              array_remove(array_agg(distinct currency) filter (where complete), null) currencies,
              max(reconciled_at) reconciled_at
         from private.subscription_revenue_snapshots`,
    );
    const row = rows[0];
    const total = Number(row?.total || 0);
    const mrrCents = row ? Math.round(Number(row.mrr || 0)) : 0;
    revenue = {
      connected: total > 0,
      source: "Stripe reconciled subscription snapshots",
      activePaidSubscriptions: Number(row?.active_paid || 0),
      reconciledSnapshots: Number(row?.reconciled || 0),
      totalSnapshots: total,
      mrrCents: total > 0 ? mrrCents : null,
      currencies: Array.isArray(row?.currencies) ? row.currencies.map(String) : [],
      reconciledAt: iso(row?.reconciled_at),
      note:
        total > 0
          ? "Actuals from Stripe-reconciled subscription snapshots maintained by Zenvio billing."
          : "No reconciled subscription snapshots exist yet. Revenue is not connected.",
    };
  } catch {
    revenue = {
      ...revenue,
      note: "The revenue snapshot table is unavailable in this environment.",
    };
  }

  let accountTotal: number | null = null;
  try {
    const { rows } = await getPool().query(
      `select count(*)::int total from public."user" where deactivated_at is null`,
    );
    accountTotal = Number(rows[0]?.total || 0);
  } catch {
    accountTotal = null;
  }

  const usage = await getPool().query<{
    provider: string;
    model: string;
    requests: number;
    input_tokens: string;
    output_tokens: string;
    failures: number;
  }>(
    `select provider, model, sum(requests)::int requests,
            sum(input_tokens)::text input_tokens, sum(output_tokens)::text output_tokens,
            sum(failures)::int failures
       from hq.provider_usage where day >= date_trunc('month', current_date)::date
      group by provider, model order by requests desc`,
  );

  const hqCounts = await getPool().query(
    `select
       (select count(*)::int from hq.documents d join hq.agents a on a.id = d.agent_id where a.department_slug = 'finance') documents,
       (select count(*)::int from hq.tasks where department_slug = 'finance' and status = 'completed') completed,
       (select count(*)::int from hq.reports where kind in ('monthly','weekly')) reports`,
  );

  const monthRequests = usage.rows.reduce((sum, row) => sum + row.requests, 0);
  const monthInputTokens = usage.rows.reduce((sum, row) => sum + Number(row.input_tokens), 0);
  const monthOutputTokens = usage.rows.reduce((sum, row) => sum + Number(row.output_tokens), 0);
  const monthFailures = usage.rows.reduce((sum, row) => sum + row.failures, 0);

  return {
    generatedAt,
    revenue,
    accounts: { connected: accountTotal !== null, total: accountTotal },
    expenses: {
      connected: false,
      note: "No expense or infrastructure cost source is connected. HQ will not estimate operating costs.",
    },
    aiUsage: {
      monthRequests,
      monthInputTokens,
      monthOutputTokens,
      monthFailures,
      monthCostMicros: 0,
      byProvider: usage.rows.map((row) => ({
        provider: row.provider,
        model: row.model,
        requests: row.requests,
        tokens: Number(row.input_tokens) + Number(row.output_tokens),
      })),
    },
    hqActivity: {
      documents: Number(hqCounts.rows[0]?.documents || 0),
      completedFinanceTasks: Number(hqCounts.rows[0]?.completed || 0),
      reports: Number(hqCounts.rows[0]?.reports || 0),
    },
  };
}

export type DepartmentPerformance = {
  department: DepartmentSlug;
  name: string;
  accent: string;
  agentName: string;
  status: AgentStatus;
  tasks: { total: number; completed: number; failed: number; active: number; blocked: number; awaitingApproval: number };
  executions: { completed: number; failed: number; averageDurationMs: number | null };
  deliverables: number;
  lastCompletedAt: string | null;
};

export async function performanceSnapshot(days = 30): Promise<{
  windowDays: number;
  generatedAt: string;
  departments: DepartmentPerformance[];
  reports: { kind: string; generatedAt: string | null; title: string }[];
}> {
  const { rows } = await getPool().query(
    `select t.department_slug,
            count(*)::int total,
            count(*) filter (where t.status = 'completed')::int completed,
            count(*) filter (where t.status = 'failed')::int failed,
            count(*) filter (where t.status in ('queued','assigned','running','reviewing'))::int active,
            count(*) filter (where t.status = 'blocked')::int blocked,
            count(*) filter (where t.status = 'awaiting_approval')::int awaiting,
            max(t.completed_at) last_completed
       from hq.tasks t
      where t.created_at >= now() - ($1 || ' days')::interval
      group by t.department_slug`,
    [String(days)],
  );
  const executions = await getPool().query(
    `select a.department_slug,
            count(*) filter (where e.status = 'completed')::int completed,
            count(*) filter (where e.status = 'failed')::int failed,
            avg(e.duration_ms) filter (where e.status = 'completed')::int avg_ms
       from hq.executions e join hq.agents a on a.id = e.agent_id
      where e.created_at >= now() - ($1 || ' days')::interval
      group by a.department_slug`,
    [String(days)],
  );
  const documents = await getPool().query(
    `select a.department_slug, count(*)::int count
       from hq.documents d join hq.agents a on a.id = d.agent_id group by a.department_slug`,
  );
  const agents = await listAgents();
  const taskRows = new Map(rows.map((row: any) => [row.department_slug, row]));
  const execRows = new Map(executions.rows.map((row: any) => [row.department_slug, row]));
  const docRows = new Map(documents.rows.map((row: any) => [row.department_slug, row.count]));

  return {
    windowDays: days,
    generatedAt: new Date().toISOString(),
    departments: agents.map((agent) => {
      const task = taskRows.get(agent.department) as any;
      const exec = execRows.get(agent.department) as any;
      const meta = departmentMeta(agent.department);
      return {
        department: agent.department,
        name: meta.name,
        accent: meta.accent,
        agentName: agent.name,
        status: agent.status,
        tasks: {
          total: Number(task?.total || 0),
          completed: Number(task?.completed || 0),
          failed: Number(task?.failed || 0),
          active: Number(task?.active || 0),
          blocked: Number(task?.blocked || 0),
          awaitingApproval: Number(task?.awaiting || 0),
        },
        executions: {
          completed: Number(exec?.completed || 0),
          failed: Number(exec?.failed || 0),
          averageDurationMs: exec?.avg_ms ?? null,
        },
        deliverables: Number(docRows.get(agent.department) || 0),
        lastCompletedAt: iso(task?.last_completed),
      };
    }),
    reports: (await listReports(6)).map((report) => ({
      kind: report.kind,
      generatedAt: report.generatedAt,
      title: report.title,
    })),
  };
}

export type Overview = {
  settings: HqSettings;
  agents: HqAgent[];
  counts: {
    objectives: number;
    activeProjects: number;
    tasks: Record<string, number>;
    pendingApprovals: number;
    deliverables: number;
    unreadMessages: number;
    runningExecutions: number;
  };
  recentActivity: HqActivity[];
  objectives: HqObjective[];
  approvals: HqApproval[];
  latestReport: HqReport | null;
  finance: FinanceSnapshot;
  compliance: {
    openRisks: number;
    highRisks: number;
    updatesNeedingReview: number;
    overduePolicies: number;
    privacyOpen: number;
    accessibilityOpen: number;
  };
  worker: { lastRunAt: string | null; lastError: string | null };
};

export async function overview(): Promise<Overview> {
  const settings = await readSettings();
  const [agents, counts, activity, objectives, approvals, reports, finance] = await Promise.all([
    listAgents(),
    getPool().query(
      `select
         (select count(*)::int from hq.objectives where status = 'active') objectives,
         (select count(*)::int from hq.projects where status = 'active') projects,
         (select count(*)::int from hq.approvals where status = 'pending') approvals,
         (select count(*)::int from hq.documents) documents,
         (select count(*)::int from hq.messages where read_at is null and from_role <> 'ceo') unread,
         (select count(*)::int from hq.executions where status = 'running') running,
         (select count(*)::int from hq.tasks where status = 'blocked') blocked,
         (select count(*)::int from hq.tasks where status = 'completed') completed,
         (select count(*)::int from hq.compliance_risks where status not in ('closed')) open_risks,
         (select count(*)::int from hq.compliance_risks where severity in ('high','critical') and status not in ('closed')) high_risks,
         (select count(*)::int from hq.regulatory_updates where review_status='needs_review') legal_updates,
         (select count(*)::int from hq.legal_documents
           where next_review_at < current_date) overdue_policies,
         (select count(*)::int from hq.privacy_requests where status not in ('completed','denied')) privacy_open,
         (select count(*)::int from hq.accessibility_reviews where status in ('not_started','in_progress','findings_open')) accessibility_open`,
    ),
    listActivity(18),
    listObjectives(12),
    listApprovals(),
    listReports(1),
    financeSnapshot(),
  ]);
  const grouped = await getPool().query<{ status: string; count: number }>(
    `select status, count(*)::int count from hq.tasks group by status`,
  );
  const tasks: Record<string, number> = {};
  for (const row of grouped.rows) tasks[row.status] = row.count;
  const row = counts.rows[0] || {};
  return {
    settings,
    agents,
    counts: {
      objectives: Number(row.objectives || 0),
      activeProjects: Number(row.projects || 0),
      tasks,
      pendingApprovals: Number(row.approvals || 0),
      deliverables: Number(row.documents || 0),
      unreadMessages: Number(row.unread || 0),
      runningExecutions: Number(row.running || 0),
    },
    recentActivity: activity,
    objectives,
    approvals: approvals.filter((approval) => approval.status === "pending"),
    latestReport: reports[0] ?? null,
    finance,
    compliance: {
      openRisks: Number(row.open_risks || 0),
      highRisks: Number(row.high_risks || 0),
      updatesNeedingReview: Number(row.legal_updates || 0),
      overduePolicies: Number(row.overdue_policies || 0),
      privacyOpen: Number(row.privacy_open || 0),
      accessibilityOpen: Number(row.accessibility_open || 0),
    },
    worker: { lastRunAt: settings.last_worker_at, lastError: settings.last_worker_error },
  };
}

export type OfficeState = {
  workforce: "active" | "paused";
  emergencyStop: boolean;
  rooms: {
    department: DepartmentSlug;
    name: string;
    room: string;
    accent: string;
    paused: boolean;
    agent: {
      id: string;
      name: string;
      initials: string;
      title: string;
      status: AgentStatus;
      statusLabel: string;
      statusReason: string | null;
      taskTitle: string | null;
      taskId: string | null;
      paused: boolean;
      awaitingApproval: boolean;
    };
  }[];
};

export async function officeState(): Promise<OfficeState> {
  const settings = await readSettings();
  const agents = await listAgents();
  const { rows } = await getPool().query<{ slug: string; paused: boolean }>(
    `select slug, paused from hq.departments`,
  );
  const paused = new Map(rows.map((row) => [row.slug, row.paused]));
  return {
    workforce: settings.workforce_status,
    emergencyStop: settings.emergency_stop,
    rooms: agents.map((agent) => {
      const meta = departmentMeta(agent.department);
      return {
        department: agent.department,
        name: meta.name,
        room: meta.room,
        accent: meta.accent,
        paused: paused.get(agent.department) || agent.paused,
        agent: {
          id: agent.id,
          name: agent.name,
          initials: agent.initials,
          title: agent.title,
          status: agent.paused ? "offline" : agent.status,
          statusLabel: agent.paused ? statusMeta.offline.label : agent.statusLabel,
          statusReason: agent.statusReason,
          taskTitle: agent.currentTaskTitle,
          taskId: agent.currentTaskId,
          paused: agent.paused,
          awaitingApproval: agent.status === "awaiting_approval",
        },
      };
    }),
  };
}

export async function auditLog(limit = 50) {
  const { rows } = await getPool().query(
    `select id, actor, action, target, detail, created_at from hq.audit_logs
      order by created_at desc limit $1`,
    [Math.min(200, limit)],
  );
  return rows.map((row: any) => ({
    id: row.id,
    actor: row.actor,
    action: row.action,
    target: row.target,
    detail: row.detail,
    createdAt: iso(row.created_at),
  }));
}

export type DepartmentDetail = {
  agent: HqAgent;
  department: { slug: DepartmentSlug; name: string; mission: string; accent: string; room: string; paused: boolean };
  tasks: HqTask[];
  projects: HqProject[];
  documents: HqDocument[];
  messages: HqMessage[];
  memory: HqMemory[];
  activity: HqActivity[];
  approvals: HqApproval[];
};

export async function departmentDetail(slug: DepartmentSlug): Promise<DepartmentDetail | null> {
  const agents = await listAgents();
  const agent = agents.find((candidate) => candidate.department === slug);
  if (!agent) return null;
  const { rows } = await getPool().query(
    "select paused from hq.departments where slug = $1",
    [slug],
  );
  const [tasks, projects, documents, messages, memory, activity, approvals] = await Promise.all([
    listTasks({ department: slug, limit: 40 }),
    listProjects(),
    listDocuments({ department: slug, limit: 12 }),
    listThreadMessages(`director:${slug}`, 40),
    listMemory(undefined, 80),
    listActivity(80),
    listApprovals(),
  ]);
  const meta = departmentMeta(slug);
  return {
    agent,
    department: {
      slug,
      name: meta.name,
      mission: meta.mission,
      accent: meta.accent,
      room: meta.room,
      paused: Boolean(rows[0]?.paused),
    },
    tasks,
    projects: projects.filter((project) => project.department === slug),
    documents,
    messages,
    memory: memory.filter(
      (entry) =>
        entry.scope === "company" ||
        entry.scope === "procedure" ||
        entry.department === slug ||
        entry.agentId === agent.id,
    ),
    activity: activity.filter((entry) => entry.agentId === agent.id).slice(0, 20),
    approvals: approvals.filter(
      (approval) => approval.requestedByAgentId === agent.id || approval.status === "pending",
    ),
  };
}
