import type {
  DepartmentDetail,
  DepartmentPerformance,
  FinanceSnapshot,
  HqActivity,
  HqAgent,
  HqApproval,
  HqDocument,
  HqMemory,
  HqMessage,
  HqObjective,
  HqProject,
  HqReport,
  HqTask,
  HqTaskDetail,
  HqThread,
  OfficeState,
  Overview,
} from "@/lib/hq/store";
import type { GatewayStatus } from "@/lib/hq/gateway";
import type { HqSettings } from "@/lib/hq/config";
import type {
  ComplianceRisk,
  LegalSnapshot,
  RegulatoryUpdate,
} from "@/lib/hq/legal";
import type {
  KnowledgeSnapshot,
  ObjectiveWithProgress,
  Prospect,
  Campaign,
  SalesSnapshot,
  SupportSnapshot,
  SystemHealth,
  HqDecision,
} from "@/lib/hq/company";
import type { DepartmentDefinition, DirectorDefinition } from "@/lib/hq/registry";

export type {
  DepartmentDetail,
  DepartmentPerformance,
  FinanceSnapshot,
  HqActivity,
  HqAgent,
  HqApproval,
  HqDocument,
  HqMemory,
  HqMessage,
  HqObjective,
  HqProject,
  HqReport,
  HqSettings,
  HqTask,
  HqTaskDetail,
  HqThread,
  GatewayStatus,
  OfficeState,
  Overview,
};

export type HqView =
  | "overview"
  | "office"
  | "departments"
  | "department"
  | "projects"
  | "tasks"
  | "communications"
  | "finance"
  | "performance"
  | "approvals"
  | "settings"
  | "objectives"
  | "knowledge"
  | "decisions"
  | "legal"
  | "risks"
  | "sales"
  | "support"
  | "briefing"
  | "providers"
  | "permissions"
  | "health"
  | "audit";

export type OverviewPayload = {
  view: "overview";
  overview: Overview;
  gateway: GatewayStatus;
};

export type OfficePayload = {
  view: "office";
  office: OfficeState;
  gateway: GatewayStatus;
};

export type DepartmentsPayload = {
  view: "departments";
  agents: HqAgent[];
  objectives: HqObjective[];
};

export type DepartmentPayload = {
  view: "department";
  department: DepartmentDetail;
  gateway: GatewayStatus;
};

export type ProjectsPayload = {
  view: "projects";
  projects: HqProject[];
  agents: HqAgent[];
};

export type TasksPayload = {
  view: "tasks";
  tasks: HqTask[];
  agents: HqAgent[];
};

export type CommunicationsPayload = {
  view: "communications";
  threads: HqThread[];
  agents: HqAgent[];
  messages: HqMessage[];
};

export type MemoryPayload = { view: "memory"; memory: HqMemory[] };
export type DocumentsPayload = { view: "documents"; documents: HqDocument[] };
export type ApprovalsPayload = { view: "approvals"; approvals: HqApproval[] };
export type AuditEntry = {
  id: string;
  actor: string;
  action: string;
  target: string;
  detail: Record<string, unknown>;
  createdAt: string | null;
};

export type FinancePayload = {
  view: "finance";
  finance: FinanceSnapshot;
  gateway: GatewayStatus;
  reports: HqReport[];
};

export type PerformancePayload = {
  view: "performance";
  performance: { windowDays: number; generatedAt: string; departments: DepartmentPerformance[]; reports: { kind: string; generatedAt: string | null; title: string }[] };
  reports: HqReport[];
  activity: HqActivity[];
};

export type SettingsPayload = {
  view: "settings";
  settings: HqSettings;
  gateway: GatewayStatus;
  audit: AuditEntry[];
  agents: HqAgent[];
  memory: HqMemory[];
  office: OfficeState;
};

export type TaskDetailPayload = { view: "task"; detail: HqTaskDetail };

export type ObjectivesPayload = {
  view: "objectives";
  objectives: ObjectiveWithProgress[];
  agents: HqAgent[];
};

export type KnowledgePayload = { view: "knowledge" } & KnowledgeSnapshot;

export type DecisionsPayload = {
  view: "decisions";
  decisions: HqDecision[];
  projects: HqProject[];
  approvals: HqApproval[];
};

export type LegalPayload = {
  view: "legal";
  legal: LegalSnapshot;
  gateway: GatewayStatus;
};

export type SalesPayload = {
  view: "sales";
  sales: SalesSnapshot;
  agents: HqAgent[];
};

export type SupportPayload = {
  view: "support";
  support: SupportSnapshot;
  agents: HqAgent[];
};

export type BriefingPayload = {
  view: "briefing";
  reports: HqReport[];
  activity: HqActivity[];
  agents: HqAgent[];
  gateway: GatewayStatus;
};

export type ProviderModelRow = {
  provider: "gemini" | "groq";
  model: string;
  status: "available" | "unverified" | "unavailable" | "retired";
  contextWindow: number | null;
  ownedBy: string | null;
  checkedAt: string | null;
};

export type ProvidersPayload = {
  view: "providers";
  settings: HqSettings;
  gateway: GatewayStatus;
  audit: AuditEntry[];
  models: ProviderModelRow[];
  retiredModels: string[];
};

export type PermissionsPayload = {
  view: "permissions";
  settings: HqSettings;
  departments: readonly DepartmentDefinition[];
  directors: readonly DirectorDefinition[];
  tools: { key: string; label: string; department: string | null; description: string; mutates: boolean }[];
  capabilities: readonly string[];
};

export type HealthPayload = {
  view: "health";
  health: SystemHealth;
  gateway: GatewayStatus;
  settings: HqSettings;
};

export type {
  Campaign,
  ComplianceRisk,
  HqDecision,
  LegalSnapshot,
  Prospect,
  RegulatoryUpdate,
};
