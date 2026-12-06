/**
 * Shared company intelligence and operating records beyond the execution
 * engine: decisions, OKRs, prospects, campaigns, support visibility and the
 * permission/health surfaces. Every value is read from a stored row.
 */
import { getPool } from "../db";
import type { DepartmentSlug } from "./registry";
import { HqPolicyError } from "./policy";
import { recordActivity, recordAudit } from "./records";
import type { HqMemory, HqObjective, HqDocument } from "./store";

const iso = (value: unknown) =>
  value ? new Date(value as string | Date).toISOString() : null;

export type HqDecision = {
  id: string;
  title: string;
  decision: string;
  reason: string;
  decisionMaker: string;
  departments: string[];
  projectId: string | null;
  status: string;
  evidence: Record<string, unknown>;
  createdAt: string | null;
};

export async function listDecisions(limit = 50): Promise<HqDecision[]> {
  const { rows } = await getPool().query(
    `select * from hq.decisions order by created_at desc limit $1`,
    [Math.min(200, limit)],
  );
  return rows.map((row: any) => ({
    id: row.id,
    title: row.title,
    decision: row.decision,
    reason: row.reason,
    decisionMaker: row.decision_maker,
    departments: Array.isArray(row.departments) ? row.departments : [],
    projectId: row.project_id ?? null,
    status: row.status,
    evidence: row.evidence && typeof row.evidence === "object" ? row.evidence : {},
    createdAt: iso(row.created_at),
  }));
}

export async function addDecision(input: {
  title: string;
  decision: string;
  reason: string;
  departments: string[];
  projectId: string | null;
  evidence: string;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `insert into hq.decisions(title,decision,reason,departments,project_id,evidence)
     values ($1,$2,$3,$4,$5,$6) returning id`,
    [
      input.title,
      input.decision,
      input.reason,
      JSON.stringify(input.departments),
      input.projectId,
      JSON.stringify({ note: input.evidence, actor: input.actor }),
    ],
  );
  await recordAudit(input.actor, "hq.decision.record", rows[0].id, {
    title: input.title,
    departments: input.departments,
  });
  await recordActivity({
    kind: "decision",
    actorRole: "ceo",
    summary: `Decision recorded: ${input.title}.`,
  });
  return { id: rows[0].id as string };
}

export type KeyResult = {
  id: string;
  objectiveId: string;
  title: string;
  metricKey: string;
  baseline: number | null;
  current: number | null;
  target: number;
  unit: string;
  evidence: string;
  status: string;
  progress: number | null;
  updatedAt: string | null;
};

export type ObjectiveWithProgress = HqObjective & {
  keyResults: KeyResult[];
  progress: number;
  progressSource: "key_results" | "tasks" | "none";
  taskTotal: number;
  taskCompleted: number;
};

function keyResultProgress(row: {
  baseline: unknown;
  current: unknown;
  target: unknown;
}) {
  if (row.current === null || row.current === undefined) return null;
  const baseline = Number(row.baseline ?? 0);
  const target = Number(row.target);
  const current = Number(row.current);
  const span = target - baseline;
  if (!Number.isFinite(span) || span === 0) return null;
  return Math.max(0, Math.min(100, Math.round(((current - baseline) / span) * 100)));
}

export async function objectivesWithProgress(
  limit = 40,
): Promise<ObjectiveWithProgress[]> {
  const [objectives, keyResults, tasks] = await Promise.all([
    getPool().query(
      `select id,title,detail,department_slug,status,priority,target_date,created_at
         from hq.objectives where status <> 'archived'
        order by case status when 'active' then 0 when 'paused' then 1 else 2 end,
                 priority asc, created_at desc limit $1`,
      [Math.min(100, limit)],
    ),
    getPool().query(`select * from hq.key_results order by created_at asc`),
    getPool().query(
      `select objective_id, count(*)::int total,
              count(*) filter (where status='completed')::int completed
         from hq.tasks where objective_id is not null group by objective_id`,
    ),
  ]);
  const byObjective = new Map<string, KeyResult[]>();
  for (const row of keyResults.rows) {
    const entry: KeyResult = {
      id: row.id,
      objectiveId: row.objective_id,
      title: row.title,
      metricKey: row.metric_key,
      baseline: row.baseline === null ? null : Number(row.baseline),
      current: row.current === null ? null : Number(row.current),
      target: Number(row.target),
      unit: row.unit,
      evidence: row.evidence,
      status: row.status,
      progress: keyResultProgress(row),
      updatedAt: iso(row.updated_at),
    };
    byObjective.set(entry.objectiveId, [
      ...(byObjective.get(entry.objectiveId) || []),
      entry,
    ]);
  }
  const taskCounts = new Map<string, { total: number; completed: number }>();
  for (const row of tasks.rows)
    taskCounts.set(row.objective_id, {
      total: Number(row.total),
      completed: Number(row.completed),
    });

  return objectives.rows.map((row: any) => {
    const krs = byObjective.get(row.id) || [];
    const measured = krs.filter((kr) => kr.progress !== null);
    const tasksForObjective = taskCounts.get(row.id);
    let progress = 0;
    let progressSource: ObjectiveWithProgress["progressSource"] = "none";
    if (measured.length) {
      progress = Math.round(
        measured.reduce((sum, kr) => sum + Number(kr.progress), 0) / measured.length,
      );
      progressSource = "key_results";
    } else if (tasksForObjective?.total) {
      progress = Math.round(
        (tasksForObjective.completed / tasksForObjective.total) * 100,
      );
      progressSource = "tasks";
    }
    return {
      id: row.id,
      title: row.title,
      detail: row.detail,
      department: row.department_slug as DepartmentSlug,
      status: row.status,
      priority: Number(row.priority),
      targetDate: row.target_date ? String(row.target_date).slice(0, 10) : null,
      createdAt: iso(row.created_at),
      keyResults: krs,
      progress,
      progressSource,
      taskTotal: tasksForObjective?.total || 0,
      taskCompleted: tasksForObjective?.completed || 0,
    };
  });
}

export async function createObjective(input: {
  title: string;
  detail: string;
  department: DepartmentSlug;
  priority: number;
  targetDate: string | null;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `insert into hq.objectives(title,detail,department_slug,priority,target_date,created_by)
     values ($1,$2,$3,$4,$5,$6) returning id`,
    [input.title, input.detail, input.department, input.priority, input.targetDate, input.actor],
  );
  await recordAudit(input.actor, "hq.objective.create", rows[0].id, {
    department: input.department,
  });
  await recordActivity({
    kind: "objective",
    actorRole: "ceo",
    summary: `Objective set: ${input.title}.`,
  });
  return { id: rows[0].id as string };
}

export async function addKeyResult(input: {
  objectiveId: string;
  title: string;
  metricKey: string;
  baseline: number | null;
  current: number | null;
  target: number;
  unit: string;
  evidence: string;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `insert into hq.key_results
      (objective_id,title,metric_key,baseline,current,target,unit,evidence)
     values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [
      input.objectiveId,
      input.title,
      input.metricKey,
      input.baseline,
      input.current,
      input.target,
      input.unit,
      input.evidence,
    ],
  );
  await recordAudit(input.actor, "hq.key_result.create", rows[0].id, {
    objectiveId: input.objectiveId,
  });
  return { id: rows[0].id as string };
}

export async function updateKeyResult(input: {
  id: string;
  current: number;
  evidence: string;
  status?: string;
  actor: string;
}) {
  if (!input.evidence.trim())
    throw new HqPolicyError(
      "A key result needs recorded evidence before its value can change.",
      400,
      "evidence_required",
    );
  const { rows } = await getPool().query(
    `update hq.key_results set current=$2, evidence=$3, status=coalesce($4,status), updated_at=now()
      where id=$1 returning objective_id`,
    [input.id, input.current, input.evidence.slice(0, 2000), input.status ?? null],
  );
  if (!rows.length) throw new HqPolicyError("That key result does not exist.", 404);
  await recordAudit(input.actor, "hq.key_result.update", input.id, {
    current: input.current,
  });
  return { ok: true as const };
}

/* ------------------------------------------------------------ sales records */

export type Prospect = {
  id: string;
  businessName: string;
  website: string;
  industry: string;
  location: string;
  source: string;
  stage: string;
  score: number;
  contactNote: string;
  notes: string;
  ownerAgentId: string | null;
  lastTouchAt: string | null;
  nextFollowUp: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type Campaign = {
  id: string;
  name: string;
  channel: string;
  status: string;
  objective: string;
  budgetCents: number;
  requiresApproval: boolean;
  startDate: string | null;
  endDate: string | null;
  metrics: Record<string, unknown>;
  createdAt: string | null;
};

export type SalesSnapshot = {
  prospects: Prospect[];
  campaigns: Campaign[];
  stages: Record<string, number>;
  totals: { prospects: number; qualified: number; registered: number; firstAppointment: number };
};

export async function salesSnapshot(): Promise<SalesSnapshot> {
  const [prospects, campaigns, counts] = await Promise.all([
    getPool().query(`select * from hq.prospects order by updated_at desc limit 100`),
    getPool().query(`select * from hq.campaigns order by created_at desc limit 50`),
    getPool().query(
      `select stage, count(*)::int count from hq.prospects group by stage`,
    ),
  ]);
  const stages: Record<string, number> = {};
  for (const row of counts.rows) stages[row.stage] = Number(row.count);
  return {
    prospects: prospects.rows.map((row: any) => ({
      id: row.id,
      businessName: row.business_name,
      website: row.website,
      industry: row.industry,
      location: row.location,
      source: row.source,
      stage: row.stage,
      score: Number(row.score),
      contactNote: row.contact_note,
      notes: row.notes,
      ownerAgentId: row.owner_agent_id ?? null,
      lastTouchAt: iso(row.last_touch_at),
      nextFollowUp: row.next_follow_up ? String(row.next_follow_up).slice(0, 10) : null,
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
    })),
    campaigns: campaigns.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      channel: row.channel,
      status: row.status,
      objective: row.objective,
      budgetCents: Number(row.budget_cents),
      requiresApproval: Boolean(row.requires_approval),
      startDate: row.start_date ? String(row.start_date).slice(0, 10) : null,
      endDate: row.end_date ? String(row.end_date).slice(0, 10) : null,
      metrics: row.metrics && typeof row.metrics === "object" ? row.metrics : {},
      createdAt: iso(row.created_at),
    })),
    stages,
    totals: {
      prospects: Object.values(stages).reduce((sum, value) => sum + value, 0),
      qualified: stages.qualified || 0,
      registered: stages.registered || 0,
      firstAppointment: stages.first_appointment || 0,
    },
  };
}

export async function createProspect(input: {
  businessName: string;
  website: string;
  industry: string;
  location: string;
  source: string;
  stage: string;
  score: number;
  contactNote: string;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `insert into hq.prospects
      (business_name,website,industry,location,source,stage,score,contact_note,
       owner_agent_id)
     select $1,$2,$3,$4,$5,$6,$7,$8,id from hq.agents where department_slug='marketing'
     returning id`,
    [
      input.businessName,
      input.website,
      input.industry,
      input.location,
      input.source,
      input.stage,
      input.score,
      input.contactNote,
    ],
  );
  await recordAudit(input.actor, "hq.prospect.create", rows[0].id, {
    business: input.businessName,
    stage: input.stage,
  });
  return { id: rows[0].id as string };
}

export async function updateProspect(input: {
  id: string;
  stage: string;
  score?: number;
  notes?: string;
  nextFollowUp?: string | null;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `update hq.prospects
        set stage=$2, score=coalesce($3,score), notes=coalesce($4,notes),
            next_follow_up=coalesce($5::date,next_follow_up),
            last_touch_at=case when $2 in ('contacted','registered','first_appointment') then now() else last_touch_at end,
            updated_at=now()
      where id=$1 returning business_name`,
    [input.id, input.stage, input.score ?? null, input.notes?.slice(0, 4000) ?? null, input.nextFollowUp || null],
  );
  if (!rows.length) throw new HqPolicyError("That prospect does not exist.", 404);
  await recordAudit(input.actor, "hq.prospect.update", input.id, { stage: input.stage });
  return { ok: true as const };
}

export async function createCampaign(input: {
  name: string;
  channel: string;
  objective: string;
  startDate: string | null;
  endDate: string | null;
  actor: string;
}) {
  // Any campaign with spend is created as awaiting approval and is never launched.
  const { rows } = await getPool().query(
    `insert into hq.campaigns(name,channel,status,objective,start_date,end_date,created_by)
     values ($1,$2,'planned',$3,$4,$5,$6) returning id`,
    [input.name, input.channel, input.objective, input.startDate, input.endDate, input.actor],
  );
  await recordAudit(input.actor, "hq.campaign.create", rows[0].id, {
    channel: input.channel,
  });
  return { id: rows[0].id as string };
}

export async function updateCampaign(input: {
  id: string;
  status: string;
  actor: string;
}) {
  if (["active", "approved"].includes(input.status))
    throw new HqPolicyError(
      "Campaign activation is an external marketing action. Use the approval queue.",
      403,
      "approval_required",
    );
  const { rows } = await getPool().query(
    `update hq.campaigns set status=$2, updated_at=now() where id=$1 returning name`,
    [input.id, input.status],
  );
  if (!rows.length) throw new HqPolicyError("That campaign does not exist.", 404);
  await recordAudit(input.actor, "hq.campaign.update", input.id, { status: input.status });
  return { ok: true as const };
}

/* --------------------------------------------------------------- support */

export type SupportSnapshot = {
  connected: boolean;
  note: string;
  counts: Record<string, number>;
  priorities: Record<string, number>;
  open: number;
  escalated: number;
  breached: number;
  created7d: number;
  resolved7d: number;
  oldestOpenAt: string | null;
  tickets: {
    id: string;
    subject: string;
    status: string;
    priority: string;
    tags: string[];
    escalated: boolean;
    createdAt: string | null;
    updatedAt: string | null;
  }[];
};

export async function supportSnapshot(): Promise<SupportSnapshot> {
  const empty: SupportSnapshot = {
    connected: false,
    note: "The support queue could not be read in this environment.",
    counts: {},
    priorities: {},
    open: 0,
    escalated: 0,
    breached: 0,
    created7d: 0,
    resolved7d: 0,
    oldestOpenAt: null,
    tickets: [],
  };
  try {
    const [counts, priorities, totals, tickets] = await Promise.all([
      getPool().query(
        `select status, count(*)::int count from private.support_tickets group by status`,
      ),
      getPool().query(
        `select priority, count(*)::int count from private.support_tickets
          where status not in ('resolved','closed') group by priority`,
      ),
      getPool().query(
        `select count(*) filter (where status not in ('resolved','closed'))::int open,
                count(*) filter (where escalation_level > 0 and status not in ('resolved','closed'))::int escalated,
                count(*) filter (where sla_resolve_breached and status not in ('resolved','closed'))::int breached,
                count(*) filter (where created_at >= now() - interval '7 days')::int created_7d,
                count(*) filter (where closed_at >= now() - interval '7 days')::int resolved_7d,
                min(created_at) filter (where status not in ('resolved','closed')) oldest_open
           from private.support_tickets`,
      ),
      getPool().query(
        `select id, subject, status, priority, tags, escalation_level, created_at, updated_at
           from private.support_tickets
          where status not in ('resolved','closed')
          order by updated_at asc limit 40`,
      ),
    ]).then(([a, b, c, d]) => [a, b, c, d] as const);
    const statusCounts: Record<string, number> = {};
    for (const row of counts.rows) statusCounts[row.status] = Number(row.count);
    const priorityCounts: Record<string, number> = {};
    for (const row of priorities.rows) priorityCounts[row.priority] = Number(row.count);
    const row = totals.rows[0] || {};
    return {
      connected: true,
      note: "Aggregates only. Customer identities, emails and message bodies are not read by HQ.",
      counts: statusCounts,
      priorities: priorityCounts,
      open: Number(row.open || 0),
      escalated: Number(row.escalated || 0),
      breached: Number(row.breached || 0),
      created7d: Number(row.created_7d || 0),
      resolved7d: Number(row.resolved_7d || 0),
      oldestOpenAt: iso(row.oldest_open),
      tickets: tickets.rows.map((ticket: any) => ({
        id: ticket.id,
        subject: String(ticket.subject).slice(0, 120),
        status: ticket.status,
        priority: ticket.priority,
        tags: Array.isArray(ticket.tags) ? ticket.tags : [],
        escalated: Number(ticket.escalation_level) > 0,
        createdAt: iso(ticket.created_at),
        updatedAt: iso(ticket.updated_at),
      })),
    };
  } catch {
    return empty;
  }
}

/* ------------------------------------------------------- knowledge surface */

export type KnowledgeSnapshot = {
  memory: HqMemory[];
  decisions: HqDecision[];
  documents: HqDocument[];
  categories: string[];
};

export async function knowledgeSnapshot(): Promise<KnowledgeSnapshot> {
  const { listMemory, listDocuments } = await import("./store");
  const [memory, decisions, documents] = await Promise.all([
    listMemory(undefined, 200),
    listDecisions(60),
    listDocuments({ limit: 40 }),
  ]);
  const categories = Array.from(new Set(memory.map((entry) => entry.category || "general")));
  return { memory, decisions, documents, categories };
}

/* ------------------------------------------------------------- system view */

export type SystemHealth = {
  database: boolean;
  migrationCount: number | null;
  latestMigrationAt: string | null;
  workerLastRunAt: string | null;
  workerLastError: string | null;
  failed24h: number;
  queued: number;
  running: number;
  staleRunning: number;
  pausedAgents: number;
  totalAgents: number;
  pendingApprovals: number;
  now: string;
};

export async function systemHealth(): Promise<SystemHealth> {
  try {
    const [migrations, worker, executions, agents, approvals] = await Promise.all([
      getPool().query(
        `select count(*)::int count, max(applied_at) latest from private.schema_migrations`,
      ),
      getPool().query(`select last_worker_at, last_worker_error from hq.settings where id=true`),
      getPool().query(
        `select
           count(*) filter (where status='failed' and created_at >= now() - interval '24 hours')::int failed,
           count(*) filter (where status='queued')::int queued,
           count(*) filter (where status='running')::int running,
           count(*) filter (where status='running' and (lease_until is null or lease_until < now()))::int stale
         from hq.executions`,
      ),
      getPool().query(
        `select count(*) filter (where paused)::int paused, count(*)::int total from hq.agents`,
      ),
      getPool().query(`select count(*)::int count from hq.approvals where status='pending'`),
    ]);
    const execution = executions.rows[0] || {};
    const agentRow = agents.rows[0] || {};
    return {
      database: true,
      migrationCount: Number(migrations.rows[0]?.count || 0),
      latestMigrationAt: iso(migrations.rows[0]?.latest),
      workerLastRunAt: iso(worker.rows[0]?.last_worker_at),
      workerLastError: worker.rows[0]?.last_worker_error ?? null,
      failed24h: Number(execution.failed || 0),
      queued: Number(execution.queued || 0),
      running: Number(execution.running || 0),
      staleRunning: Number(execution.stale || 0),
      pausedAgents: Number(agentRow.paused || 0),
      totalAgents: Number(agentRow.total || 0),
      pendingApprovals: Number(approvals.rows[0]?.count || 0),
      now: new Date().toISOString(),
    };
  } catch {
    return {
      database: false,
      migrationCount: null,
      latestMigrationAt: null,
      workerLastRunAt: null,
      workerLastError: "HQ records could not be read.",
      failed24h: 0,
      queued: 0,
      running: 0,
      staleRunning: 0,
      pausedAgents: 0,
      totalAgents: 0,
      pendingApprovals: 0,
      now: new Date().toISOString(),
    };
  }
}
