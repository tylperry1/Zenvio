/**
 * Executive reporting. Every report is assembled from recorded rows, never from
 * a language model, so the brief cannot invent numbers. Missing sources are
 * named explicitly.
 */
import { getPool } from "../db";
import { readSettings } from "./config";
import { financeSnapshot, listAgents, listApprovals, listActivity, listReports } from "./store";
import { recordActivity } from "./runtime";
import { legalSnapshot } from "./legal";

export type ReportKind =
  | "daily"
  | "weekly"
  | "monthly"
  | "compliance_weekly"
  | "compliance_monthly"
  | "regulatory_change"
  | "effective_dates"
  | "policy_review"
  | "remediation_progress";

function utcDay(offsetDays = 0) {
  const now = new Date();
  const date = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays),
  );
  return date.toISOString().slice(0, 10);
}

function periodFor(kind: ReportKind) {
  if (kind === "daily" || kind === "regulatory_change" || kind === "effective_dates" || kind === "policy_review")
    return { start: utcDay(0), end: utcDay(0) };
  if (kind === "weekly" || kind === "compliance_weekly")
    return { start: utcDay(-6), end: utcDay(0) };
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return { start: start.toISOString().slice(0, 10), end: utcDay(0) };
}

const titleFor: Record<ReportKind, string> = {
  daily: "Daily executive briefing",
  weekly: "Weekly department report",
  monthly: "Monthly company report",
  compliance_weekly: "Weekly compliance briefing",
  compliance_monthly: "Monthly compliance risk report",
  regulatory_change: "Regulatory change report",
  effective_dates: "Upcoming effective-date report",
  policy_review: "Policy review report",
  remediation_progress: "Compliance remediation progress report",
};

export async function generateReport(kind: ReportKind, actor: string) {
  const period = periodFor(kind);
  const settings = await readSettings();

  const [tasks, executions, documents, approvals, agents, activity, usage, finance, legal] =
    await Promise.all([
      getPool().query(
        `select department_slug,
                count(*)::int total,
                count(*) filter (where status='completed')::int completed,
                count(*) filter (where status='failed')::int failed,
                count(*) filter (where status='blocked')::int blocked,
                count(*) filter (where status='awaiting_approval')::int awaiting
           from hq.tasks
          where created_at >= $1::date and created_at < ($2::date + 1)
          group by department_slug`,
        [period.start, period.end],
      ),
      getPool().query(
        `select count(*) filter (where status='completed')::int completed,
                count(*) filter (where status='failed')::int failed,
                avg(duration_ms) filter (where status='completed')::int avg_ms
           from hq.executions
          where created_at >= $1::date and created_at < ($2::date + 1)`,
        [period.start, period.end],
      ),
      getPool().query(
        `select count(*)::int count from hq.documents
          where created_at >= $1::date and created_at < ($2::date + 1)`,
        [period.start, period.end],
      ),
      listApprovals(),
      listAgents(),
      listActivity(60),
      getPool().query(
        `select coalesce(sum(requests),0)::int requests,
                coalesce(sum(input_tokens),0)::bigint input,
                coalesce(sum(output_tokens),0)::bigint output,
                coalesce(sum(failures),0)::int failures
           from hq.provider_usage
          where day >= $1::date and day <= $2::date`,
        [period.start, period.end],
      ),
      financeSnapshot(),
      legalSnapshot(),
    ]);

  const taskRows = new Map(tasks.rows.map((row: any) => [row.department_slug, row]));
  const execution = executions.rows[0] || {};
  const usageRow = usage.rows[0] || {};
  const inWindow = activity.filter(
    (entry) => (entry.createdAt || "").slice(0, 10) >= period.start,
  );
  const pending = approvals.filter((approval) => approval.status === "pending");
  const blocked = await getPool().query(
    `select t.title, a.name from hq.tasks t join hq.agents a on a.id=t.agent_id
      where t.status='blocked' order by t.updated_at desc limit 8`,
  );

  const departmentRows = agents
    .map((agent) => {
      const row = taskRows.get(agent.department) as any;
      return `| ${agent.departmentName} | ${agent.name} | ${Number(row?.total || 0)} | ${Number(
        row?.completed || 0,
      )} | ${Number(row?.failed || 0)} | ${Number(row?.blocked || 0)} | ${Number(
        row?.awaiting || 0,
      )} | ${agent.statusLabel} |`;
    })
    .join("\n");

  const mrr =
    finance.revenue.mrrCents === null
      ? "not connected"
      : `$${(finance.revenue.mrrCents / 100).toFixed(2)}`;

  const body = [
    `# ${titleFor[kind]} — ${period.start}${period.end !== period.start ? ` to ${period.end}` : ""}`,
    "",
    `Generated ${new Date().toISOString()} from recorded Zenvio HQ data. Workforce: **${settings.workforce_status}**${settings.emergency_stop ? " (EMERGENCY STOP ACTIVE)" : ""}.`,
    "",
    "## Company position",
    "",
    `- Deliverables produced: **${Number(documents.rows[0]?.count || 0)}**`,
    `- Executions completed: **${Number(execution.completed || 0)}**; failed: **${Number(execution.failed || 0)}**`,
    `- Average execution time: **${execution.avg_ms ? `${Math.round(Number(execution.avg_ms) / 1000)}s` : "no completed runs"}**`,
    `- Pending CEO approvals: **${pending.length}**`,
    `- Blocked tasks: **${blocked.rows.length}**`,
    `- AI requests in period: **${Number(usageRow.requests || 0)}** (${Number(usageRow.input || 0) + Number(usageRow.output || 0)} tokens, **$0.00**)`,
    "",
    "## Directors",
    "",
    "| Department | Director | Tasks | Completed | Failed | Blocked | Awaiting approval | State |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    departmentRows,
    "",
    "## Recorded activity",
    "",
    ...(inWindow.length
      ? inWindow
          .slice(0, 12)
          .map(
            (entry) =>
              `- ${(entry.createdAt || "").slice(0, 16).replace("T", " ")} UTC — ${entry.summary}`,
          )
      : ["- No HQ activity was recorded in this period."]),
    "",
    "## Finance",
    "",
    `- Reconciled MRR: **${mrr}**; active paid subscriptions: **${finance.revenue.activePaidSubscriptions}**`,
    `- Revenue source: ${finance.revenue.source}. ${finance.revenue.note}`,
    `- Expenses: ${finance.expenses.note}`,
    "",
    "## Legal & compliance",
    "",
    `- Regulatory sources: **${legal.summary.sources}** (${legal.summary.checked24h} checked in the last 24 hours; ${legal.summary.failedSources} failed; ${legal.summary.neverChecked} never checked)`,
    `- Regulatory records awaiting review: **${legal.summary.updatesNeedingReview}**; effective dates in the next 90 days: **${legal.summary.upcomingEffective}**`,
    `- Open compliance risks: **${legal.summary.openRisks}** (${legal.summary.highRisks} high or critical; ${legal.summary.escalatedRisks} escalated)`,
    `- Policies requiring review: **${legal.summary.policiesReviewRequired}**; missing: **${legal.summary.policiesMissing}**`,
    `- Privacy requests open: **${legal.summary.privacyOpen}**; accessibility reviews open: **${legal.summary.accessibilityOpen}**`,
    `- Vendors with missing documentation: **${legal.summary.vendorsMissingDocuments}**`,
    "",
    legal.updates.filter((update) => update.reviewStatus === "needs_review").length
      ? [
          "### Regulatory records awaiting human review",
          "",
          "| Record | Type | Effective | Risk | Source |",
          "| --- | --- | --- | --- | --- |",
          ...legal.updates
            .filter((update) => update.reviewStatus === "needs_review")
            .slice(0, 10)
            .map(
              (update) =>
                `| ${update.title.replaceAll("|", "/")} | ${update.developmentType.replaceAll("_", " ")} | ${update.effectiveDate || "not recorded"} | ${update.riskLevel} | ${update.sourceUrl ? `[source](${update.sourceUrl})` : "not recorded"} |`,
            ),
          "",
        ].join("\n")
      : "No regulatory records are awaiting review.",
    "",
    legal.risks.filter((risk) => risk.status !== "closed").length
      ? [
          "### Open compliance risks",
          "",
          ...legal.risks
            .filter((risk) => risk.status !== "closed")
            .slice(0, 8)
            .map(
              (risk) =>
                `- **${risk.severity.toUpperCase()}** ${risk.title} (${risk.ownerDepartment || "unassigned"}; due ${risk.dueDate || "not set"})`,
            ),
        ].join("\n")
      : "No open compliance risks are recorded.",
    "",
    "This compliance section reports stored records. It is not legal advice, does not establish compliance, and source changes have not been characterised as law.",
    "",
    "## Open risks and gaps",
    "",
    ...(blocked.rows.length
      ? blocked.rows.map(
          (row: any) => `- Blocked: ${row.title} (${row.name})`,
        )
      : ["- No blocked HQ tasks at generation time."]),
    `- Acquisition, support SLA and infrastructure-cost sources: ${
      "not connected to HQ unless recorded above"
    }.`,
    "",
    "---",
    "This brief contains only recorded facts. It is not a projection and it does not claim any external action.",
  ].join("\n");

  const evidence = {
    period,
    taskRows: tasks.rows,
    executions: execution,
    documents: Number(documents.rows[0]?.count || 0),
    pendingApprovals: pending.length,
    blocked: blocked.rows,
    usage: usageRow,
    finance: {
      mrrCents: finance.revenue.mrrCents,
      activePaidSubscriptions: finance.revenue.activePaidSubscriptions,
      connected: finance.revenue.connected,
    },
    legal: legal.summary,
    workforce: {
      status: settings.workforce_status,
      emergencyStop: settings.emergency_stop,
    },
  };

  const { rows } = await getPool().query(
    `insert into hq.reports(kind,period_start,period_end,title,body_md,evidence)
     values ($1,$2,$3,$4,$5,$6)
     on conflict (kind,period_start) do update
       set period_end=excluded.period_end, body_md=excluded.body_md,
           evidence=excluded.evidence, generated_at=now()
     returning id, generated_at`,
    [kind, period.start, period.end, titleFor[kind], body, JSON.stringify(evidence)],
  );

  await recordActivity({
    kind: "report_generated",
    actorRole: "ceo",
    summary: `${titleFor[kind]} generated for ${period.start}.`,
    metadata: { kind, periodStart: period.start },
  });

  return {
    id: rows[0].id as string,
    kind,
    periodStart: period.start,
    periodEnd: period.end,
    title: titleFor[kind],
    bodyMd: body,
    evidence,
    generatedAt: new Date(rows[0].generated_at).toISOString(),
    requestedBy: actor,
  };
}

export async function latestReports() {
  return listReports(12);
}

/**
 * The scheduled worker records today's briefing once, so the CEO always has a
 * current brief even if nobody opens HQ. It is deterministic and idempotent.
 */
export async function ensureDailyBriefing(actor = "scheduled worker") {
  const day = utcDay(0);
  const existing = await getPool().query(
    `select 1 from hq.reports where kind='daily' and period_start=$1`,
    [day],
  );
  if (existing.rowCount) return null;
  return generateReport("daily", actor);
}

/**
 * Automatic briefings: daily every run, department and compliance weeklies on
 * Monday (UTC), department and compliance monthlies on the first of the month.
 * Each period is generated once; a missed run is not backfilled silently.
 */
export async function ensureScheduledBriefings(actor = "scheduled worker") {
  const now = new Date();
  const due: ReportKind[] = ["daily"];
  if (now.getUTCDay() === 1) due.push("weekly", "compliance_weekly");
  if (now.getUTCDate() === 1) due.push("monthly", "compliance_monthly");

  const created: ReportKind[] = [];
  for (const kind of due) {
    const period = periodFor(kind);
    const existing = await getPool().query(
      `select 1 from hq.reports where kind=$1 and period_start=$2`,
      [kind, period.start],
    );
    if (existing.rowCount) continue;
    await generateReport(kind, actor);
    created.push(kind);
  }
  return created;
}
