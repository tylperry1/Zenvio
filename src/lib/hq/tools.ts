/**
 * Deterministic internal tools. These read recorded Zenvio data and produce
 * evidence a director can rely on. They never contact a customer, move money,
 * write to Stripe or change production.
 */
import { getPool } from "../db";
import { financeSnapshot } from "./store";
import { legalSnapshot } from "./legal";
import { supportSnapshot } from "./company";
import type { DepartmentSlug } from "./registry";
import type { ToolKey } from "./registry";

export type ToolContext = {
  department: DepartmentSlug;
  agentName: string;
  taskTitle: string;
};

export type ToolResult = {
  title: string;
  summary: string;
  markdown: string;
  data: Record<string, unknown>;
};

const number = (value: unknown) => Number(value || 0);

export async function runInternalTool(
  tool: ToolKey,
  context: ToolContext,
): Promise<ToolResult> {
  switch (tool) {
    case "growth_snapshot":
      return growthSnapshot();
    case "workload_report":
      return workloadReport();
    case "platform_health":
      return platformHealth();
    case "finance_snapshot":
      return financeTool();
    case "compliance_snapshot":
      return complianceTool();
    case "support_snapshot":
      return supportTool();
    default:
      return {
        title: "Tool unavailable",
        summary: `${context.agentName} has no executable tool for this assignment.`,
        markdown: "No internal tool is mapped to this task.",
        data: {},
      };
  }
}

async function growthSnapshot(): Promise<ToolResult> {
  const { rows } = await getPool().query(
    `select
       (select count(*)::int from public."user" where deactivated_at is null) accounts,
       (select count(*)::int from public."user" where deactivated_at is null and "createdAt" >= now() - interval '30 days') new_accounts,
       (select count(*)::int from public.profiles) profiles,
       (select count(*)::int from public.bookings where starts_at >= now() - interval '30 days') bookings_30d`,
  );
  const row = rows[0] || {};
  const accounts = number(row.accounts);
  const newAccounts = number(row.new_accounts);
  const profiles = number(row.profiles);
  const bookings = number(row.bookings_30d);
  const markdown = [
    "| Measure | Recorded value |",
    "| --- | --- |",
    `| Active accounts | ${accounts} |`,
    `| New accounts (30 days) | ${newAccounts} |`,
    `| Booking profiles | ${profiles} |`,
    `| Bookings started (30 days) | ${bookings} |`,
    "",
    "Traffic, channel attribution, ad spend and conversion events are **not connected** to HQ. No acquisition cost or campaign ROI is reported.",
  ].join("\n");
  return {
    title: "Growth snapshot from recorded data",
    summary: `${accounts} active accounts, ${newAccounts} created in 30 days, ${profiles} profiles, ${bookings} recent bookings. Channel and ad data not connected.`,
    markdown,
    data: { accounts, newAccounts, profiles, bookings },
  };
}

async function workloadReport(): Promise<ToolResult> {
  const [tasks, stale, approvals] = await Promise.all([
    getPool().query(
      `select status, count(*)::int count from hq.tasks group by status`,
    ),
    getPool().query(
      `select t.id, t.title, t.status, t.created_at, a.name agent_name
         from hq.tasks t join hq.agents a on a.id = t.agent_id
        where t.status in ('queued','blocked','awaiting_approval')
          and t.updated_at < now() - interval '24 hours'
        order by t.updated_at asc limit 12`,
    ),
    getPool().query(
      `select count(*)::int count from hq.approvals where status = 'pending'`,
    ),
  ]);
  const counts = Object.fromEntries(
    tasks.rows.map((row: any) => [row.status, row.count]),
  );
  const staleRows = stale.rows
    .map(
      (row: any) =>
        `| ${row.title.slice(0, 60)} | ${row.agent_name} | ${row.status} | ${new Date(
          row.created_at,
        )
          .toISOString()
          .slice(0, 10)} |`,
    )
    .join("\n");
  const markdown = [
    "### Task position",
    "",
    "| Status | Count |",
    "| --- | --- |",
    ...Object.entries(counts).map(([status, count]) => `| ${status} | ${count} |`),
    `| Pending approvals | ${number(approvals.rows[0]?.count)} |`,
    "",
    staleRows
      ? `### Work untouched for over 24 hours\n\n| Task | Director | Status | Created |\n| --- | --- | --- | --- |\n${staleRows}`
      : "No queued, blocked or approval-bound work has been untouched for more than 24 hours.",
    "",
    "Support volume, resolution time and customer-satisfaction data are **not connected** to HQ.",
  ].join("\n");
  const total = Object.values(counts).reduce(
    (sum: number, count) => sum + Number(count),
    0,
  );
  return {
    title: "Operating workload report",
    summary: `${total} recorded tasks; ${number(approvals.rows[0]?.count)} approvals pending; ${stale.rows.length} items stale over 24 hours.`,
    markdown,
    data: { counts, stale: stale.rows.length, approvals: number(approvals.rows[0]?.count) },
  };
}

async function platformHealth(): Promise<ToolResult> {
  const [migrations, failures, agents, settings] = await Promise.all([
    getPool().query(
      `select count(*)::int count, max(applied_at) latest from private.schema_migrations`,
    ),
    getPool().query(
      `select count(*)::int count from hq.executions
        where status = 'failed' and created_at >= now() - interval '24 hours'`,
    ),
    getPool().query(
      `select count(*) filter (where paused)::int paused, count(*)::int total from hq.agents`,
    ),
    getPool().query(
      `select last_worker_at, last_worker_error from hq.settings where id = true`,
    ),
  ]);
  const row = migrations.rows[0] || {};
  const agentRow = agents.rows[0] || {};
  const worker = settings.rows[0] || {};
  const lastWorker = worker.last_worker_at
    ? new Date(worker.last_worker_at).toISOString()
    : "never";
  const markdown = [
    "| Signal | Recorded value |",
    "| --- | --- |",
    `| Applied database migrations | ${number(row.count)} |`,
    `| Latest migration applied | ${row.latest ? new Date(row.latest).toISOString().slice(0, 19).replace("T", " ") + " UTC" : "unknown"} |`,
    `| HQ executions failed (24 hours) | ${number(failures.rows[0]?.count)} |`,
    `| Directors paused | ${number(agentRow.paused)} of ${number(agentRow.total)} |`,
    `| Background worker last run | ${lastWorker} |`,
    `| Background worker last error | ${worker.last_worker_error || "none"} |`,
    "",
    "Deployment status, runtime error tracking and production metrics are **not connected** to HQ. This is an internal database and worker check, not a production health guarantee.",
  ].join("\n");
  return {
    title: "Platform and execution health",
    summary: `${number(row.count)} migrations applied; ${number(
      failures.rows[0]?.count,
    )} failed executions in 24h; worker last ran ${lastWorker}.`,
    markdown,
    data: {
      migrations: number(row.count),
      failures: number(failures.rows[0]?.count),
      lastWorker,
    },
  };
}

async function complianceTool(): Promise<ToolResult> {
  const snapshot = await legalSnapshot();
  const s = snapshot.summary;
  const openUpdates = snapshot.updates
    .filter((update) => update.reviewStatus === "needs_review")
    .slice(0, 12)
    .map(
      (update) =>
        `| ${update.title.slice(0, 70)} | ${update.developmentType.replaceAll("_", " ")} | ${update.effectiveDate || "not recorded"} | ${update.riskLevel} |`,
    )
    .join("\n");
  const markdown = [
    "| Measure | Recorded value |",
    "| --- | --- |",
    `| Regulatory sources | ${s.sources} (${s.checked24h} checked in 24h, ${s.failedSources} failed, ${s.neverChecked} never checked) |`,
    `| Regulatory changes awaiting review | ${s.updatesNeedingReview} |`,
    `| Updates with effective dates in 90 days | ${s.upcomingEffective} |`,
    `| Compliance checklist reviewed | ${s.checklistReviewed} of ${s.checklistTotal} |`,
    `| Open risks (high or critical) | ${s.openRisks} (${s.highRisks}) |`,
    `| Escalated risks | ${s.escalatedRisks} |`,
    `| Policies needing review / missing | ${s.policiesReviewRequired} / ${s.policiesMissing} |`,
    `| Vendors with missing documentation | ${s.vendorsMissingDocuments} |`,
    `| Open privacy requests | ${s.privacyOpen} |`,
    `| Accessibility reviews open | ${s.accessibilityOpen} |`,
    "",
    openUpdates
      ? `### Regulatory records awaiting review\n\n| Record | Type | Effective | Risk |\n| --- | --- | --- | --- |\n${openUpdates}`
      : "No regulatory records are awaiting review.",
    "",
    "Source changes are content-change detections, not legal characterisations. This is not legal advice and does not establish compliance. A qualified attorney must review material questions.",
  ].join("\n");
  return {
    title: "Compliance position from stored records",
    summary: `${s.sources} sources, ${s.updatesNeedingReview} changes awaiting review, ${s.openRisks} open risks (${s.highRisks} high), ${s.checklistReviewed}/${s.checklistTotal} checklist items reviewed. Not legal advice.`,
    markdown,
    data: s as unknown as Record<string, unknown>,
  };
}

async function supportTool(): Promise<ToolResult> {
  const snapshot = await supportSnapshot();
  if (!snapshot.connected)
    return {
      title: "Support queue unavailable",
      summary: snapshot.note,
      markdown: snapshot.note,
      data: {},
    };
  const statusRows = Object.entries(snapshot.counts)
    .map(([status, count]) => `| ${status.replaceAll("_", " ")} | ${count} |`)
    .join("\n");
  const markdown = [
    "| Measure | Recorded value |",
    "| --- | --- |",
    `| Open tickets | ${snapshot.open} |`,
    `| Escalated | ${snapshot.escalated} |`,
    `| SLA resolve breached | ${snapshot.breached} |`,
    `| Created (7 days) | ${snapshot.created7d} |`,
    `| Closed (7 days) | ${snapshot.resolved7d} |`,
    `| Oldest open ticket | ${snapshot.oldestOpenAt ? snapshot.oldestOpenAt.slice(0, 10) : "none"} |`,
    "",
    "### By status",
    "",
    "| Status | Count |",
    "| --- | --- |",
    statusRows || "| none | 0 |",
    "",
    "Customer identities, emails and message bodies are not read. Resolution-time metrics require a completed-ticket export that is not connected.",
  ].join("\n");
  return {
    title: "Support queue position",
    summary: `${snapshot.open} open tickets, ${snapshot.escalated} escalated, ${snapshot.breached} breached SLA. Aggregates only.`,
    markdown,
    data: { open: snapshot.open, escalated: snapshot.escalated, breached: snapshot.breached },
  };
}

async function financeTool(): Promise<ToolResult> {
  const snapshot = await financeSnapshot();
  const mrr =
    snapshot.revenue.mrrCents === null
      ? "not connected"
      : `$${(snapshot.revenue.mrrCents / 100).toFixed(2)}`;
  const markdown = [
    "| Measure | Recorded value |",
    "| --- | --- |",
    `| Reconciled MRR | ${mrr} |`,
    `| Active paid subscriptions | ${snapshot.revenue.activePaidSubscriptions} |`,
    `| Reconciled snapshots | ${snapshot.revenue.reconciledSnapshots} of ${snapshot.revenue.totalSnapshots} |`,
    `| Last reconciliation | ${snapshot.revenue.reconciledAt || "never"} |`,
    `| Active accounts | ${snapshot.accounts.total ?? "unavailable"} |`,
    `| AI requests this month | ${snapshot.aiUsage.monthRequests} |`,
    `| AI tokens this month | ${snapshot.aiUsage.monthInputTokens + snapshot.aiUsage.monthOutputTokens} |`,
    `| AI cost this month | $0.00 (free tier; paid usage blocked) |`,
    "",
    `**Expenses:** ${snapshot.expenses.note}`,
    "",
    `**Revenue source:** ${snapshot.revenue.source}. ${snapshot.revenue.note}`,
  ].join("\n");
  return {
    title: "Financial position from reconciled records",
    summary: `MRR ${mrr}; ${snapshot.revenue.activePaidSubscriptions} active paid subscriptions; AI cost $0. Expenses not connected.`,
    markdown,
    data: {
      mrrCents: snapshot.revenue.mrrCents,
      activePaid: snapshot.revenue.activePaidSubscriptions,
      aiRequests: snapshot.aiUsage.monthRequests,
    },
  };
}
