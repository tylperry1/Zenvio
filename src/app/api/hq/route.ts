import { NextRequest } from "next/server";
import { requireHqCeo } from "@/lib/hq/auth";
import { readSettings, writeSettings } from "@/lib/hq/config";
import { HqCommandError } from "@/lib/hq/commands";
import { detectRestrictedAction, HqPolicyError } from "@/lib/hq/policy";
import { allowHqRequest } from "@/lib/hq/rate-limit";
import { isDepartmentSlug, taskStatuses } from "@/lib/hq/registry";
import {
  cancelTask,
  createCommand,
  createTask,
  decideApproval,
  addMemory,
  correctMemory,
  markThreadRead,
  postConferenceMessage,
  retryTask,
  runTaskNow,
  runWorker,
  sendCeoMessage,
  setAgentPaused,
  setDepartmentPaused,
  setEmergencyStop,
  setWorkforce,
} from "@/lib/hq/runtime";
import { ApiError, body, failure, integer, sameOrigin, string, uuid } from "@/lib/server";
import {
  auditLog,
  departmentDetail,
  financeSnapshot,
  listActivity,
  listAgents,
  listApprovals,
  listDocuments,
  listMemory,
  listObjectives,
  listProjects,
  listReports,
  listTasks,
  listThreadMessages,
  listThreads,
  officeState,
  overview,
  performanceSnapshot,
  taskDetail,
} from "@/lib/hq/store";
import { gatewayStatus, testProviderConnection } from "@/lib/hq/gateway";
import {
  askDirector,
  companyBriefing,
  isCompanyRequest,
} from "@/lib/hq/conversation";
import { listProviderModels, refreshProviderModels } from "@/lib/hq/models";
import { retiredModelIds } from "@/lib/hq/provider-models";
import { generateReport, type ReportKind } from "@/lib/hq/reports";
import {
  addDecision,
  addKeyResult,
  createCampaign,
  createObjective,
  createProspect,
  knowledgeSnapshot,
  listDecisions,
  objectivesWithProgress,
  salesSnapshot,
  supportSnapshot,
  systemHealth,
  updateCampaign,
  updateKeyResult,
  updateProspect,
} from "@/lib/hq/company";
import {
  addPrivacyRequest,
  createComplianceRisk,
  legalSnapshot,
  requestLegalPublication,
  reviewRegulatoryUpdate,
  runRegulatoryMonitor,
  updateAccessibilityReview,
  updateComplianceItem,
  updateComplianceRisk,
  updateLegalDocument,
  updatePrivacyRequest,
  updateVendor,
} from "@/lib/hq/legal";
import { ceoOnlyCapabilities } from "@/lib/hq/policy";
import { departments, directors, toolCatalog } from "@/lib/hq/registry";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function hqFailure(error: unknown) {
  if (error instanceof HqPolicyError)
    return Response.json(
      { error: error.message, code: error.code },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  if (error instanceof HqCommandError)
    return Response.json(
      { error: error.message },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  return failure(error);
}

const json = (data: unknown) =>
  Response.json(data, { headers: { "Cache-Control": "no-store" } });

function department(value: unknown) {
  const raw = string(value, "department", 30);
  if (!isDepartmentSlug(raw))
    throw new ApiError("Choose Marketing, Operations, Technology or Finance.");
  return raw;
}

function optionalDate(value: unknown, label: string) {
  if (value === null || value === undefined || value === "") return null;
  const raw = string(value, label, 10, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new ApiError(`${label} must be YYYY-MM-DD.`);
  return raw;
}

function decimal(value: unknown, label: string, min: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max)
    throw new ApiError(`${label} must be between ${min} and ${max}.`);
  return parsed;
}

function level(value: unknown, label: string, allowed: string[]) {
  if (typeof value !== "string" || !allowed.includes(value))
    throw new ApiError(`Choose a valid ${label}.`);
  return value;
}

const reportKinds: ReportKind[] = [
  "daily",
  "weekly",
  "monthly",
  "compliance_weekly",
  "compliance_monthly",
  "regulatory_change",
  "effective_dates",
  "policy_review",
  "remediation_progress",
];

function threadKey(value: unknown) {
  const raw = string(value, "conversation", 40);
  if (raw === "conference" || raw === "ceo-inbox") return raw;
  if (raw.startsWith("director:") && isDepartmentSlug(raw.slice(9))) return raw;
  throw new ApiError("That conversation does not exist.");
}

export async function GET(request: NextRequest) {
  try {
    await requireHqCeo();
    const query = request.nextUrl.searchParams;
    const view = query.get("view") || "overview";
    const limit = (min: number, fallback: number) => {
      const raw = Number(query.get("limit") || fallback);
      return Number.isFinite(raw) ? Math.min(200, Math.max(min, Math.trunc(raw))) : fallback;
    };

    switch (view) {
      case "overview": {
        const [data, gateway] = await Promise.all([overview(), gatewayStatus()]);
        return json({ view, overview: data, gateway });
      }
      case "office": {
        const [rooms, gateway] = await Promise.all([officeState(), gatewayStatus()]);
        return json({ view, office: rooms, gateway });
      }
      case "departments": {
        const [agents, objectives] = await Promise.all([listAgents(), listObjectives(20)]);
        return json({ view, agents, objectives });
      }
      case "department": {
        const slug = department(query.get("department"));
        const [detail, gateway] = await Promise.all([
          departmentDetail(slug),
          gatewayStatus(),
        ]);
        if (!detail) throw new ApiError("That department is not available.", 404);
        return json({ view, department: detail, gateway });
      }
      case "projects": {
        const [projects, agents] = await Promise.all([listProjects(), listAgents()]);
        return json({ view, projects, agents });
      }
      case "tasks": {
        const slug = query.get("department");
        const status = query.get("status");
        const [tasks, agents] = await Promise.all([
          listTasks({
            department: slug && isDepartmentSlug(slug) ? slug : undefined,
            status:
              status && (taskStatuses as readonly string[]).includes(status)
                ? (status as (typeof taskStatuses)[number])
                : undefined,
            limit: limit(1, 100),
          }),
          listAgents(),
        ]);
        return json({ view, tasks, agents });
      }
      case "communications": {
        const [threads, agents, messages] = await Promise.all([
          listThreads(),
          listAgents(),
          listThreadMessages(threadKey(query.get("thread") || "conference")),
        ]);
        return json({ view, threads, agents, messages });
      }
      case "memory": {
        const memory = await listMemory(query.get("q") || undefined, limit(1, 100));
        return json({ view, memory });
      }
      case "documents": {
        const documents = await listDocuments({ limit: limit(1, 40) });
        return json({ view, documents });
      }
      case "approvals": {
        const approvals = await listApprovals();
        return json({ view, approvals });
      }
      case "task": {
        const detail = await taskDetail(uuid(query.get("id")));
        if (!detail) throw new ApiError("That task does not exist.", 404);
        return json({ view, detail });
      }
      case "finance": {
        const [finance, gateway, reports] = await Promise.all([
          financeSnapshot(),
          gatewayStatus(),
          listReports(6),
        ]);
        return json({ view, finance, gateway, reports });
      }
      case "performance": {
        const [performance, reports, activity] = await Promise.all([
          performanceSnapshot(30),
          listReports(12),
          listActivity(20),
        ]);
        return json({ view, performance, reports, activity });
      }
      case "settings": {
        const [settings, gateway, audit, agents, memory, office] = await Promise.all([
          readSettings(),
          gatewayStatus(),
          auditLog(40),
          listAgents(),
          listMemory(undefined, 60),
          officeState(),
        ]);
        return json({ view, settings, gateway, audit, agents, memory, office });
      }
      case "audit": {
        const audit = await auditLog(limit(1, 50));
        return json({ view, audit });
      }
      case "objectives": {
        const [objectives, agents] = await Promise.all([
          objectivesWithProgress(60),
          listAgents(),
        ]);
        return json({ view, objectives, agents });
      }
      case "knowledge": {
        const knowledge = await knowledgeSnapshot();
        return json({ view, ...knowledge });
      }
      case "decisions": {
        const [decisions, projects, approvals] = await Promise.all([
          listDecisions(100),
          listProjects(),
          listApprovals(),
        ]);
        return json({ view, decisions, projects, approvals });
      }
      case "legal": {
        const [legal, gateway] = await Promise.all([legalSnapshot(), gatewayStatus()]);
        return json({ view, legal, gateway });
      }
      case "risks": {
        const [legal, gateway] = await Promise.all([legalSnapshot(), gatewayStatus()]);
        return json({ view, legal, gateway });
      }
      case "sales": {
        const [sales, agents] = await Promise.all([salesSnapshot(), listAgents()]);
        return json({ view, sales, agents });
      }
      case "support": {
        const [support, agents] = await Promise.all([supportSnapshot(), listAgents()]);
        return json({ view, support, agents });
      }
      case "briefing": {
        const [reports, activity, agents, gateway] = await Promise.all([
          listReports(30),
          listActivity(30),
          listAgents(),
          gatewayStatus(),
        ]);
        return json({ view, reports, activity, agents, gateway });
      }
      case "providers": {
        const [settings, gateway, audit, models] = await Promise.all([
          readSettings(),
          gatewayStatus(),
          auditLog(20),
          listProviderModels(),
        ]);
        return json({ view, settings, gateway, audit, models, retiredModels: retiredModelIds });
      }
      case "permissions": {
        const settings = await readSettings();
        return json({
          view,
          settings,
          departments,
          directors,
          tools: Object.entries(toolCatalog).map(([key, tool]) => ({ key, ...tool })),
          capabilities: ceoOnlyCapabilities,
        });
      }
      case "health": {
        const [health, gateway, settings] = await Promise.all([
          systemHealth(),
          gatewayStatus(),
          readSettings(),
        ]);
        return json({ view, health, gateway, settings });
      }
      default:
        throw new ApiError("Unknown HQ view.", 404);
    }
  } catch (error) {
    return hqFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    const ceo = await requireHqCeo();
    const actor = ceo.email;
    const input = await body(request);
    const action = string(input.action, "action", 40);
    if (!(await allowHqRequest(actor, action)))
      throw new ApiError(
        "Too many HQ actions in one minute. Wait a moment and try again.",
        429,
      );

    switch (action) {
      case "command": {
        const text = string(input.text, "command", 4000, 4);
        // "CEO, ..." is a company-wide request: answer from recorded state.
        if (isCompanyRequest(text)) {
          const briefing = await companyBriefing(actor);
          return json({
            ok: true,
            result: { kind: "briefing", text: briefing.text, messageId: briefing.id },
          });
        }
        const result = await createCommand(text, actor);
        // The console waits for the director when the owner asked for an answer.
        const execution =
          input.awaitResult === true ? await runTaskNow(result.taskId) : null;
        return json({ ok: true, result, execution });
      }
      case "ask-director": {
        const slug = department(input.department);
        const text = string(input.body, "message", 4000, 1);
        const requestId =
          input.requestId === undefined || input.requestId === null
            ? null
            : string(input.requestId, "request id", 64, 8);
        const result = await askDirector({ department: slug, body: text, actor, requestId });
        return json({ ok: true, result });
      }
      case "message": {
        const slug = department(input.department);
        const text = string(input.body, "message", 4000, 1);
        const result = await sendCeoMessage(slug, text, actor);
        return json({ ok: true, ...result });
      }
      case "mark-read": {
        await markThreadRead(threadKey(input.threadKey));
        return json({ ok: true });
      }
      case "conference-message": {
        const text = string(input.body, "message", 4000, 1);
        const sent = await postConferenceMessage(text, actor);
        return json({ ok: true, ...sent });
      }
      case "task-create": {
        const slug = department(input.department);
        const title = string(input.title, "task title", 300, 3);
        const description = string(input.description, "task detail", 8000, 0);
        const priority = integer(input.priority ?? 3, "priority", 1, 4);
        const restricted = detectRestrictedAction(`${title}\n${description}`);
        const created = await createTask({
          department: slug,
          title,
          description,
          priority: priority as 1 | 2 | 3 | 4,
          kind: "objective",
          executionMode:
            input.executionMode === "deterministic" ? "deterministic" : "ai",
          restrictedAction: restricted?.key || null,
          requiresApproval: Boolean(restricted),
          createdBy: actor,
        });
        return json({ ok: true, ...created, restricted: restricted?.key || null });
      }
      case "task-cancel": {
        await cancelTask(uuid(input.taskId), actor);
        return json({ ok: true });
      }
      case "task-retry": {
        await retryTask(uuid(input.taskId), actor);
        return json({ ok: true });
      }
      case "approval": {
        const decisions = ["approved", "rejected", "changes_requested", "deferred"] as const;
        const decision = decisions.find((value) => value === input.decision) ?? null;
        if (!decision) throw new ApiError("Choose approve, reject, request changes or defer.");
        const note = string(input.note, "decision note", 2000, 5);
        await decideApproval({
          approvalId: uuid(input.approvalId),
          decision,
          note,
          actor,
        });
        return json({ ok: true });
      }
      case "memory-add": {
        const scope = string(input.scope, "memory scope", 20);
        if (!["company", "department", "agent", "project", "decision", "procedure"].includes(scope))
          throw new ApiError("Choose a valid memory scope.");
        const created = await addMemory({
          scope: scope as "company" | "department" | "project" | "decision" | "procedure" | "agent",
          title: string(input.title, "memory title", 200),
          content: string(input.content, "memory content", 8000),
          department: input.department ? department(input.department) : null,
          pinned: input.pinned === true,
          category: string(input.category ?? "general", "memory category", 40, 0),
          status:
            input.status === "recommendation" ? "recommendation" : "approved",
          createdBy: actor,
        });
        return json({ ok: true, ...created });
      }
      case "memory-correct": {
        const corrected = await correctMemory(
          uuid(input.memoryId),
          string(input.content, "corrected memory", 8000),
          actor,
        );
        return json({ ok: true, ...corrected });
      }
      case "settings": {
        if (!input.patch || typeof input.patch !== "object" || Array.isArray(input.patch))
          throw new ApiError("Send a settings patch.");
        const patch = input.patch as Record<string, unknown>;
        const allowed = [
          "workforce_status",
          "emergency_stop",
          "ai_enabled",
          "provider_primary",
          "provider_secondary",
          "model_primary",
          "model_secondary",
          "daily_request_limit",
          "daily_token_limit",
          "per_task_token_limit",
          "worker_batch_size",
        ];
        for (const key of Object.keys(patch))
          if (!allowed.includes(key)) throw new ApiError("Unknown setting.");
        const updated = await writeSettings(patch as never, actor);
        return json({ ok: true, settings: updated });
      }
      case "workforce": {
        const status = input.status === "active" ? "active" : input.status === "paused" ? "paused" : null;
        if (!status) throw new ApiError("Choose resume or pause.");
        await setWorkforce(status, actor);
        return json({ ok: true });
      }
      case "emergency-stop": {
        if (typeof input.active !== "boolean") throw new ApiError("Send an emergency stop state.");
        await setEmergencyStop(input.active, actor);
        return json({ ok: true });
      }
      case "agent-pause": {
        if (typeof input.paused !== "boolean") throw new ApiError("Send a paused state.");
        await setAgentPaused(uuid(input.agentId), input.paused, actor);
        return json({ ok: true });
      }
      case "department-pause": {
        if (typeof input.paused !== "boolean") throw new ApiError("Send a paused state.");
        await setDepartmentPaused(department(input.department), input.paused, actor);
        return json({ ok: true });
      }
      case "report": {
        const kind = reportKinds.find((value) => value === input.kind);
        if (!kind) throw new ApiError("Choose a valid briefing or compliance report.");
        const report = await generateReport(kind, actor);
        return json({ ok: true, report });
      }
      case "decision-add": {
        const created = await addDecision({
          title: string(input.title, "decision title", 200, 4),
          decision: string(input.decision, "decision", 4000, 4),
          reason: string(input.reason, "reason", 2000, 3),
          departments: Array.isArray(input.departments)
            ? input.departments.map((value) => department(value))
            : [],
          projectId: input.projectId ? uuid(input.projectId) : null,
          evidence: string(input.evidence ?? "", "evidence", 2000, 0),
          actor,
        });
        return json({ ok: true, ...created });
      }
      case "objective-create": {
        const created = await createObjective({
          title: string(input.title, "objective title", 200, 4),
          detail: string(input.detail ?? "", "objective detail", 4000, 0),
          department: department(input.department),
          priority: integer(input.priority ?? 3, "priority", 1, 4),
          targetDate: optionalDate(input.targetDate, "target date"),
          actor,
        });
        return json({ ok: true, ...created });
      }
      case "kr-add": {
        const baseline =
          input.baseline === null || input.baseline === undefined || input.baseline === ""
            ? null
            : decimal(input.baseline, "baseline", -1000000000, 1000000000);
        const current =
          input.current === null || input.current === undefined || input.current === ""
            ? null
            : decimal(input.current, "current value", -1000000000, 1000000000);
        const created = await addKeyResult({
          objectiveId: uuid(input.objectiveId),
          title: string(input.title, "key result", 200, 3),
          metricKey: string(input.metricKey ?? "", "metric key", 80, 0),
          baseline,
          current,
          target: decimal(input.target, "target", -1000000000, 1000000000),
          unit: string(input.unit ?? "", "unit", 40, 0),
          evidence: string(input.evidence ?? "", "evidence", 2000, 0),
          actor,
        });
        return json({ ok: true, ...created });
      }
      case "kr-update": {
        await updateKeyResult({
          id: uuid(input.id),
          current: decimal(input.current, "current value", -1000000000, 1000000000),
          evidence: string(input.evidence, "evidence", 2000, 3),
          status:
            input.status === undefined
              ? undefined
              : level(input.status, "key result status", [
                  "on_track",
                  "at_risk",
                  "off_track",
                  "achieved",
                ]),
          actor,
        });
        return json({ ok: true });
      }
      case "prospect-create": {
        const created = await createProspect({
          businessName: string(input.businessName, "business name", 200, 2),
          website: string(input.website ?? "", "website", 300, 0),
          industry: string(input.industry ?? "", "industry", 120, 0),
          location: string(input.location ?? "", "location", 160, 0),
          source: string(input.source ?? "research", "source", 80, 0),
          stage: level(input.stage ?? "researching", "prospect stage", [
            "researching",
            "qualified",
            "outreach_draft",
            "contacted",
            "registered",
            "first_appointment",
            "disqualified",
          ]),
          score: integer(input.score ?? 0, "score", 0, 100),
          contactNote: string(input.contactNote ?? "", "contact note", 1000, 0),
          actor,
        });
        return json({ ok: true, ...created });
      }
      case "prospect-update": {
        await updateProspect({
          id: uuid(input.id),
          stage: level(input.stage, "prospect stage", [
            "researching",
            "qualified",
            "outreach_draft",
            "contacted",
            "registered",
            "first_appointment",
            "disqualified",
          ]),
          score:
            input.score === undefined ? undefined : integer(input.score, "score", 0, 100),
          notes: input.notes === undefined ? undefined : string(input.notes, "notes", 4000, 0),
          nextFollowUp: optionalDate(input.nextFollowUp, "follow-up date"),
          actor,
        });
        return json({ ok: true });
      }
      case "campaign-create": {
        const created = await createCampaign({
          name: string(input.name, "campaign name", 200, 3),
          channel: string(input.channel ?? "organic", "channel", 60, 0),
          objective: string(input.objective ?? "", "objective", 2000, 0),
          startDate: optionalDate(input.startDate, "start date"),
          endDate: optionalDate(input.endDate, "end date"),
          actor,
        });
        return json({ ok: true, ...created });
      }
      case "campaign-update": {
        await updateCampaign({
          id: uuid(input.id),
          status: level(input.status, "campaign status", [
            "planned",
            "draft",
            "awaiting_approval",
            "approved",
            "active",
            "paused",
            "completed",
            "cancelled",
          ]),
          actor,
        });
        return json({ ok: true });
      }
      case "compliance-item": {
        await updateComplianceItem({
          id: uuid(input.id),
          status: level(input.status, "compliance status", [
            "not_reviewed",
            "in_progress",
            "needs_attention",
            "evidence_required",
            "ready_for_legal_review",
            "reviewed",
            "not_applicable",
          ]),
          evidence: string(input.evidence ?? "", "evidence", 4000, 0),
          remediation:
            input.remediation === undefined
              ? undefined
              : string(input.remediation, "remediation", 2000, 0),
          reviewDate: optionalDate(input.reviewDate, "review date"),
          actor,
        });
        return json({ ok: true });
      }
      case "risk-add": {
        const created = await createComplianceRisk({
          title: string(input.title, "risk title", 200, 4),
          description: string(input.description ?? "", "risk description", 4000, 0),
          category: string(input.category ?? "compliance", "category", 80, 0),
          jurisdiction: string(input.jurisdiction ?? "United States", "jurisdiction", 120, 0),
          affectedFeature: string(input.affectedFeature ?? "", "affected feature", 200, 0),
          severity: level(input.severity ?? "medium", "severity", [
            "low",
            "medium",
            "high",
            "critical",
          ]),
          likelihood: level(input.likelihood ?? "possible", "likelihood", [
            "unlikely",
            "possible",
            "likely",
          ]),
          impact: string(input.impact ?? "", "business impact", 2000, 0),
          evidence: string(input.evidence ?? "", "evidence", 4000, 0),
          mitigation: string(input.mitigation ?? "", "mitigation", 4000, 0),
          ownerDepartment: input.ownerDepartment ? department(input.ownerDepartment) : null,
          dueDate: optionalDate(input.dueDate, "due date"),
          actor,
        });
        return json({ ok: true, ...created });
      }
      case "risk-update": {
        await updateComplianceRisk({
          id: uuid(input.id),
          status: level(input.status, "risk status", [
            "open",
            "mitigating",
            "accepted",
            "closed",
          ]),
          mitigation:
            input.mitigation === undefined
              ? undefined
              : string(input.mitigation, "mitigation", 4000, 0),
          escalated: typeof input.escalated === "boolean" ? input.escalated : undefined,
          actor,
        });
        return json({ ok: true });
      }
      case "legal-doc-update": {
        await updateLegalDocument({
          id: uuid(input.id),
          nextReviewAt: optionalDate(input.nextReviewAt, "next review date"),
          notes:
            input.notes === undefined
              ? undefined
              : string(input.notes, "notes", 4000, 0),
          evidence:
            input.evidence === undefined
              ? undefined
              : string(input.evidence, "evidence", 4000, 0),
          actor,
        });
        return json({ ok: true });
      }
      case "legal-publish": {
        const requested = await requestLegalPublication({
          documentId: uuid(input.id),
          note: string(input.note, "publication note", 2000, 5),
          actor,
        });
        return json({ ok: true, ...requested });
      }
      case "regulatory-review": {
        await reviewRegulatoryUpdate({
          id: uuid(input.id),
          reviewStatus: level(input.reviewStatus, "review status", [
            "in_review",
            "reviewed",
            "dismissed",
          ]) as "in_review" | "reviewed" | "dismissed",
          developmentType:
            input.developmentType === undefined
              ? undefined
              : level(input.developmentType, "development type", [
                  "enacted",
                  "proposed",
                  "final_rule",
                  "guidance",
                  "enforcement",
                  "court",
                  "industry",
                  "source_change",
                ]),
          effectiveDate: optionalDate(input.effectiveDate, "effective date"),
          transitionDate: optionalDate(input.transitionDate, "transition date"),
          riskLevel:
            input.riskLevel === undefined
              ? undefined
              : level(input.riskLevel, "risk level", ["low", "medium", "high", "critical"]),
          applicability:
            input.applicability === undefined
              ? undefined
              : string(input.applicability, "applicability", 4000, 0),
          recommendedAction:
            input.recommendedAction === undefined
              ? undefined
              : string(input.recommendedAction, "recommended action", 4000, 0),
          responsibleDepartment: input.responsibleDepartment
            ? department(input.responsibleDepartment)
            : null,
          actor,
        });
        return json({ ok: true });
      }
      case "monitor": {
        const result = await runRegulatoryMonitor({
          limit: integer(input.limit ?? 2, "limit", 1, 5),
          actor,
        });
        return json({ ok: true, result });
      }
      case "privacy-add": {
        const created = await addPrivacyRequest({
          reference: string(input.reference, "request reference", 80, 3),
          requestType: level(input.requestType, "request type", [
            "access",
            "deletion",
            "correction",
            "consent",
            "incident",
          ]),
          jurisdiction: string(input.jurisdiction ?? "United States", "jurisdiction", 120, 0),
          dueAt: optionalDate(input.dueAt, "due date"),
          notes: string(input.notes ?? "", "notes", 4000, 0),
          actor,
        });
        return json({ ok: true, ...created });
      }
      case "privacy-update": {
        await updatePrivacyRequest({
          id: uuid(input.id),
          status: level(input.status, "request status", [
            "received",
            "verifying",
            "in_progress",
            "completed",
            "denied",
          ]),
          notes:
            input.notes === undefined
              ? undefined
              : string(input.notes, "notes", 4000, 0),
          evidence:
            input.evidence === undefined
              ? undefined
              : string(input.evidence, "evidence", 4000, 0),
          actor,
        });
        return json({ ok: true });
      }
      case "vendor-update": {
        await updateVendor({
          id: uuid(input.id),
          dpaStatus: level(input.dpaStatus, "DPA status", [
            "signed",
            "pending",
            "missing",
            "not_required",
            "unknown",
          ]),
          securityDocumentation: string(
            input.securityDocumentation ?? "unverified",
            "security documentation",
            40,
            0,
          ),
          privacyDocumentation: string(
            input.privacyDocumentation ?? "unverified",
            "privacy documentation",
            40,
            0,
          ),
          agreementStatus: level(input.agreementStatus, "agreement status", [
            "signed",
            "pending",
            "missing",
            "unknown",
          ]),
          reviewAt: optionalDate(input.reviewAt, "review date"),
          notes: string(input.notes ?? "", "notes", 4000, 0),
          actor,
        });
        return json({ ok: true });
      }
      case "accessibility-update": {
        await updateAccessibilityReview({
          id: uuid(input.id),
          status: level(input.status, "review status", [
            "not_started",
            "in_progress",
            "findings_open",
            "remediated",
            "verified",
          ]),
          findings:
            input.findings === undefined
              ? undefined
              : string(input.findings, "findings", 8000, 0),
          evidence:
            input.evidence === undefined
              ? undefined
              : string(input.evidence, "evidence", 8000, 0),
          nextReviewAt: optionalDate(input.nextReviewAt, "next review date"),
          actor,
        });
        return json({ ok: true });
      }
      case "provider-test": {
        const provider =
          input.provider === "groq" ? "groq" : input.provider === "gemini" ? "gemini" : null;
        if (!provider) throw new ApiError("Choose Gemini or Groq.");
        const model = input.model === undefined ? undefined : string(input.model, "model", 120);
        const result = await testProviderConnection(provider, actor, model);
        return json({ ok: true, result });
      }
      case "models-refresh": {
        const provider =
          input.provider === "groq" ? "groq" : input.provider === "gemini" ? "gemini" : null;
        if (!provider) throw new ApiError("Choose Gemini or Groq.");
        const result = await refreshProviderModels(provider, actor);
        return json({ ok: true, result });
      }
      case "model-activate": {
        const provider =
          input.provider === "groq" ? "groq" : input.provider === "gemini" ? "gemini" : null;
        if (!provider) throw new ApiError("Choose Gemini or Groq.");
        const model = string(input.model, "model", 120);
        const updated = await writeSettings(
          { provider_primary: provider, model_primary: model },
          actor,
        );
        return json({ ok: true, settings: updated });
      }
      case "worker": {
        const result = await runWorker({ limit: 3, trigger: "ceo" });
        return json({ ok: true, result });
      }
      default:
        throw new ApiError("Unknown HQ action.");
    }
  } catch (error) {
    return hqFailure(error);
  }
}
