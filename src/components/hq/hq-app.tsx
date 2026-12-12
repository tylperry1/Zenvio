"use client";
import { useHqData } from "./client";
import type {
  ApprovalsPayload,
  BriefingPayload,
  CommunicationsPayload,
  DecisionsPayload,
  DepartmentPayload,
  DepartmentsPayload,
  FinancePayload,
  HealthPayload,
  HqView,
  KnowledgePayload,
  LegalPayload,
  ObjectivesPayload,
  OfficePayload,
  OverviewPayload,
  PerformancePayload,
  PermissionsPayload,
  ProjectsPayload,
  ProvidersPayload,
  SalesPayload,
  SettingsPayload,
  SupportPayload,
  TasksPayload,
  AuditEntry,
} from "./types";
import { HqFlash, HqPanel, HqSkeleton } from "./ui";
import { CommandCenter } from "./command-center";
import { OfficeView } from "./office-view";
import { DepartmentsView } from "./departments-view";
import { DepartmentWorkspace } from "./department-workspace";
import { ProjectsView } from "./projects-view";
import { TasksView } from "./tasks-view";
import { CommunicationsView } from "./communications-view";
import { FinanceView } from "./finance-view";
import { PerformanceView } from "./performance-view";
import { ApprovalsView } from "./approvals-view";
import { SettingsView } from "./settings-view";
import { ObjectivesView } from "./objectives-view";
import { KnowledgeView } from "./knowledge-view";
import { DecisionsView } from "./decisions-view";
import { LegalView } from "./legal-view";
import { RisksView } from "./risks-view";
import { SalesView } from "./sales-view";
import { SupportView } from "./support-view";
import { BriefingView } from "./briefing-view";
import { ProvidersView } from "./providers-view";
import { PermissionsView } from "./permissions-view";
import { HealthView } from "./health-view";
import { AuditView } from "./audit-view";

export function HqApp({
  view,
  department,
}: {
  view: HqView;
  department?: string;
}) {
  const params = view === "department" ? { department } : {};
  const { data, error, loading, reload } = useHqData<Record<string, unknown>>(
    view,
    params,
    view === "settings" ? 30000 : 20000,
  );

  if (!data && loading)
    return (
      <div className="hq-page">
        <HqSkeleton lines={7} />
        <HqSkeleton lines={4} />
      </div>
    );

  if (!data)
    return (
      <div className="hq-page">
        <HqPanel title="HQ could not load" description="Nothing was changed.">
          <HqFlash error={error || "HQ is unavailable right now."} />
          <button type="button" className="hq-button" onClick={() => void reload()}>
            Try again
          </button>
        </HqPanel>
      </div>
    );

  return (
    <div className="hq-page">
      {error && <HqFlash error={`Live refresh failed: ${error}`} />}
      {view === "overview" && (
        <CommandCenter data={data as unknown as OverviewPayload} reload={reload} />
      )}
      {view === "office" && (
        <OfficeView data={data as unknown as OfficePayload} />
      )}
      {view === "departments" && (
        <DepartmentsView data={data as unknown as DepartmentsPayload} />
      )}
      {view === "department" && (
        <DepartmentWorkspace
          data={data as unknown as DepartmentPayload}
          reload={reload}
        />
      )}
      {view === "projects" && (
        <ProjectsView data={data as unknown as ProjectsPayload} />
      )}
      {view === "tasks" && (
        <TasksView data={data as unknown as TasksPayload} reload={reload} />
      )}
      {view === "communications" && (
        <CommunicationsView data={data as unknown as CommunicationsPayload} reload={reload} />
      )}
      {view === "finance" && (
        <FinanceView data={data as unknown as FinancePayload} reload={reload} />
      )}
      {view === "performance" && (
        <PerformanceView data={data as unknown as PerformancePayload} reload={reload} />
      )}
      {view === "approvals" && (
        <ApprovalsView data={data as unknown as ApprovalsPayload} reload={reload} />
      )}
      {view === "settings" && (
        <SettingsView data={data as unknown as SettingsPayload} reload={reload} />
      )}
      {view === "objectives" && (
        <ObjectivesView data={data as unknown as ObjectivesPayload} reload={reload} />
      )}
      {view === "knowledge" && (
        <KnowledgeView data={data as unknown as KnowledgePayload} />
      )}
      {view === "decisions" && (
        <DecisionsView data={data as unknown as DecisionsPayload} reload={reload} />
      )}
      {view === "legal" && (
        <LegalView data={data as unknown as LegalPayload} reload={reload} />
      )}
      {view === "risks" && (
        <RisksView data={data as unknown as LegalPayload} reload={reload} />
      )}
      {view === "sales" && (
        <SalesView data={data as unknown as SalesPayload} reload={reload} />
      )}
      {view === "support" && (
        <SupportView data={data as unknown as SupportPayload} />
      )}
      {view === "briefing" && (
        <BriefingView data={data as unknown as BriefingPayload} reload={reload} />
      )}
      {view === "providers" && (
        <ProvidersView data={data as unknown as ProvidersPayload} reload={reload} />
      )}
      {view === "permissions" && (
        <PermissionsView data={data as unknown as PermissionsPayload} />
      )}
      {view === "health" && (
        <HealthView data={data as unknown as HealthPayload} reload={reload} />
      )}
      {view === "audit" && (
        <AuditView audit={(data as unknown as { audit: AuditEntry[] }).audit} />
      )}
    </div>
  );
}
