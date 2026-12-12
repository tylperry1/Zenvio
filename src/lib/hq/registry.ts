/**
 * Zenvio HQ organization registry.
 *
 * The five directors are fixed product identities. This module is pure so the
 * organization, tool allowlists and status vocabulary can be tested without a
 * database or a provider. The database stores the long-form instructions; this
 * file is the authoritative constitution the runtime enforces.
 */

export const departmentSlugs = [
  "marketing",
  "operations",
  "technology",
  "finance",
  "legal",
] as const;

export type DepartmentSlug = (typeof departmentSlugs)[number];

export type AgentStatus =
  | "idle"
  | "working"
  | "researching"
  | "reviewing"
  | "waiting"
  | "awaiting_approval"
  | "blocked"
  | "offline";

export type DepartmentDefinition = {
  slug: DepartmentSlug;
  name: string;
  mission: string;
  accent: string;
  room: string;
  sort: number;
};

export type DirectorDefinition = {
  department: DepartmentSlug;
  /** Stable id used in seeds, messages and tests. */
  id: string;
  name: string;
  title: string;
  initials: string;
  avatarTone: "cobalt" | "teal" | "violet" | "amber" | "rose";
  jobDescription: string;
  /** Internal tools this director may invoke. Nothing else is reachable. */
  tools: readonly string[];
  /** Ready-made requests shown in the director's communication panel. */
  suggestions: readonly string[];
  /** Performance measures reported from recorded executions. */
  measures: readonly string[];
};

export const departments: readonly DepartmentDefinition[] = [
  {
    slug: "marketing",
    name: "Marketing",
    mission:
      "Grow Zenvio’s user base and paying customers through measurable acquisition work.",
    accent: "#365cff",
    room: "North studio",
    sort: 1,
  },
  {
    slug: "operations",
    name: "Operations",
    mission:
      "Keep Zenvio operating efficiently and keep company objectives moving.",
    accent: "#14b8a6",
    room: "East studio",
    sort: 2,
  },
  {
    slug: "technology",
    name: "Technology",
    mission:
      "Maintain, improve and secure the Zenvio platform without unapproved production changes.",
    accent: "#8b5cf6",
    room: "West studio",
    sort: 3,
  },
  {
    slug: "finance",
    name: "Finance",
    mission:
      "Maintain visibility into financial health using connected records only.",
    accent: "#c98a1c",
    room: "South studio",
    sort: 4,
  },
  {
    slug: "legal",
    name: "Legal & Compliance",
    mission:
      "Identify, track and reduce legal and regulatory risk while distinguishing requirements, guidance and proposals.",
    accent: "#d9455f",
    room: "Legal suite",
    sort: 5,
  },
] as const;

export const directors: readonly DirectorDefinition[] = [
  {
    department: "marketing",
    id: "marketing-director",
    name: "Mara Ellison",
    title: "Director of Marketing",
    initials: "ME",
    avatarTone: "cobalt",
    jobDescription:
      "Runs Zenvio marketing: strategy, organic growth, content, campaigns, market and prospect research, and acquisition reporting.",
    tools: ["growth_snapshot", "draft_document", "record_memory", "request_handoff"],
    suggestions: [
      "Draft a 4-week campaign plan for our next launch.",
      "Write three social posts for this week.",
      "Which acquisition experiments should we run next?",
      "Summarise marketing performance for the last 30 days.",
    ],
    measures: [
      "Objectives completed",
      "Deliverables produced",
      "Handoffs requested",
      "Acquisition data connected",
    ],
  },
  {
    department: "operations",
    id: "operations-director",
    name: "Owen Reyes",
    title: "Director of Operations",
    initials: "OR",
    avatarTone: "teal",
    jobDescription:
      "Runs daily operations, project coordination, customer-success processes, internal process improvement and cross-department follow-through.",
    tools: ["workload_report", "support_snapshot", "draft_document", "record_memory", "request_handoff"],
    suggestions: [
      "Review our outstanding tasks and flag what is stuck.",
      "List the process gaps in our onboarding flow.",
      "Draft an operating procedure for support handoffs.",
      "Summarise this week's operational risks.",
    ],
    measures: [
      "Task completion rate",
      "Blocked work cleared",
      "Average execution time",
      "Cross-department follow-through",
    ],
  },
  {
    department: "technology",
    id: "technology-director",
    name: "Theo Vance",
    title: "Director of Technology",
    initials: "TV",
    avatarTone: "violet",
    jobDescription:
      "Owns technical architecture, engineering planning, code and quality review, security review, infrastructure health and release readiness. Production changes require CEO approval.",
    tools: ["platform_health", "draft_document", "record_memory", "request_handoff"],
    suggestions: [
      "Review platform health and list the top three risks.",
      "Prepare an implementation plan for the next release.",
      "Analyse the latest reported bug and propose a fix plan.",
      "Which technical tasks are blocked right now?",
    ],
    measures: [
      "Reviews completed",
      "Failed executions",
      "Average execution time",
      "Release items awaiting approval",
    ],
  },
  {
    department: "finance",
    id: "finance-director",
    name: "Faye Lindqvist",
    title: "Director of Finance",
    initials: "FL",
    avatarTone: "amber",
    jobDescription:
      "Owns revenue analysis, subscription analytics, expense visibility, forecasting and profitability reporting from connected financial records only.",
    tools: ["finance_snapshot", "draft_document", "record_memory", "request_handoff"],
    suggestions: [
      "Prepare a monthly expense and revenue summary.",
      "Which spending trends should worry us?",
      "Summarise subscription revenue from connected records.",
      "Flag any budget concerns for this month.",
    ],
    measures: [
      "Financial reports produced",
      "Reconciled revenue visibility",
      "AI usage cost exposure",
      "Missing financial integrations",
    ],
  },
  {
    department: "legal",
    id: "legal-director",
    name: "Nadia Cross",
    title: "Director of Legal & Compliance",
    initials: "NC",
    avatarTone: "rose",
    jobDescription:
      "Runs legal operations and compliance: regulatory monitoring, policy review, privacy requests, accessibility evidence, vendor reviews and risk escalation. Not a licensed attorney and not a publisher of legal policy.",
    tools: ["compliance_snapshot", "draft_document", "record_memory", "request_handoff"],
    suggestions: [
      "Review our open compliance items.",
      "Summarise the latest regulatory changes that affect us.",
      "Which policies are overdue for review?",
      "List our highest legal risks and owners.",
    ],
    measures: [
      "Regulatory sources verified",
      "Open compliance risks",
      "Overdue policy reviews",
      "Remediation tasks completed",
    ],
  },
] as const;

/** Internal tools that mutate nothing outside HQ. */
export const toolCatalog = {
  growth_snapshot: {
    label: "Growth snapshot",
    department: "marketing",
    description:
      "Counts Zenvio accounts and connected growth records.",
    mutates: false,
  },
  workload_report: {
    label: "Workload report",
    department: "operations",
    description:
      "Reads task, project and approval state to identify blocked or stale work.",
    mutates: false,
  },
  platform_health: {
    label: "Platform health",
    department: "technology",
    description:
      "Reads migration state, worker heartbeat and HQ execution failures.",
    mutates: false,
  },
  finance_snapshot: {
    label: "Finance snapshot",
    department: "finance",
    description:
      "Reads reconciled subscription revenue snapshots and account counts.",
    mutates: false,
  },
  compliance_snapshot: {
    label: "Compliance snapshot",
    department: "legal",
    description:
      "Reads regulatory checks, checklist status, policy reviews, privacy requests, vendors and the risk register.",
    mutates: false,
  },
  support_snapshot: {
    label: "Support snapshot",
    department: "operations",
    description:
      "Reads private support queue aggregates without customer identities or message bodies.",
    mutates: false,
  },
  draft_document: {
    label: "Draft deliverable",
    department: null,
    description: "Saves the director’s written deliverable to HQ documents.",
    mutates: true,
  },
  record_memory: {
    label: "Record memory",
    department: null,
    description: "Writes a scoped memory record for future executions.",
    mutates: true,
  },
  request_handoff: {
    label: "Request handoff",
    department: null,
    description: "Creates a dependent task for another department.",
    mutates: true,
  },
} as const satisfies Record<
  string,
  { label: string; department: DepartmentSlug | null; description: string; mutates: boolean }
>;

export type ToolKey = keyof typeof toolCatalog;

export const statusMeta: Record<
  AgentStatus,
  { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger"; detail: string }
> = {
  idle: { label: "Idle", tone: "neutral", detail: "Available for assignment." },
  working: { label: "Working", tone: "info", detail: "Executing an assignment." },
  researching: { label: "Researching", tone: "info", detail: "Reading company records." },
  reviewing: { label: "Reviewing", tone: "info", detail: "Reviewing a deliverable." },
  waiting: { label: "Waiting", tone: "warning", detail: "Queued behind free AI capacity." },
  awaiting_approval: {
    label: "Awaiting approval",
    tone: "warning",
    detail: "A restricted action needs the CEO.",
  },
  blocked: { label: "Blocked", tone: "danger", detail: "An obstacle needs the CEO." },
  offline: { label: "Offline", tone: "neutral", detail: "Director is paused." },
};

export const taskStatuses = [
  "draft",
  "queued",
  "assigned",
  "running",
  "reviewing",
  "awaiting_approval",
  "blocked",
  "completed",
  "failed",
  "cancelled",
] as const;

export type TaskStatus = (typeof taskStatuses)[number];

export const taskStatusMeta: Record<
  TaskStatus,
  { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }
> = {
  draft: { label: "Draft", tone: "neutral" },
  queued: { label: "Queued", tone: "neutral" },
  assigned: { label: "Assigned", tone: "info" },
  running: { label: "Running", tone: "info" },
  reviewing: { label: "Reviewing", tone: "info" },
  awaiting_approval: { label: "Awaiting approval", tone: "warning" },
  blocked: { label: "Blocked", tone: "danger" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const priorityMeta: Record<number, string> = {
  1: "Urgent",
  2: "High",
  3: "Normal",
  4: "Low",
};

export function isDepartmentSlug(value: unknown): value is DepartmentSlug {
  return (
    typeof value === "string" &&
    (departmentSlugs as readonly string[]).includes(value)
  );
}

export function department(slug: DepartmentSlug): DepartmentDefinition {
  const found = departments.find((d) => d.slug === slug);
  if (!found) throw new Error("Unknown HQ department");
  return found;
}

export function director(slug: DepartmentSlug): DirectorDefinition {
  const found = directors.find((d) => d.department === slug);
  if (!found) throw new Error("Unknown HQ director");
  return found;
}

export function suggestionsFor(slug: DepartmentSlug): string[] {
  return [...director(slug).suggestions];
}

export function isToolForDepartment(tool: string, slug: DepartmentSlug): boolean {  const entry = (toolCatalog as Record<string, { department: DepartmentSlug | null }>)[
    tool
  ];
  if (!entry) return false;
  if (entry.department === null) return director(slug).tools.includes(tool as ToolKey);
  return entry.department === slug;
}

export function executableToolFor(slug: DepartmentSlug): ToolKey {
  const map: Record<DepartmentSlug, ToolKey> = {
    marketing: "growth_snapshot",
    operations: "support_snapshot",
    technology: "platform_health",
    finance: "finance_snapshot",
    legal: "compliance_snapshot",
  };
  return map[slug];
}

/** Exactly five directors, one per department. Enforced here and in the schema. */
export function organizationIsValid(): boolean {
  return (
    departments.length === 5 &&
    directors.length === 5 &&
    new Set(directors.map((d) => d.department)).size === 5 &&
    directors.every((d) => department(d.department).slug === d.department)
  );
}
