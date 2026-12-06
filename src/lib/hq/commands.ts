/**
 * Natural-language command routing for the CEO interface.
 *
 * Pure functions: the command input resolves a department, intent and priority
 * deterministically so the same text always produces the same assignment. No
 * model is consulted to decide who owns the work.
 */
import { department, departmentSlugs, type DepartmentSlug } from "./registry";
import { detectRestrictedAction, type RestrictedAction } from "./policy";

export class HqCommandError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type CommandIntent = "assign" | "question";

export type ParsedCommand = {
  department: DepartmentSlug;
  intent: CommandIntent;
  title: string;
  detail: string;
  priority: 1 | 2 | 3 | 4;
  restricted: RestrictedAction | null;
  addressed: boolean;
};

const addressAliases: Record<DepartmentSlug, string[]> = {
  marketing: ["marketing", "growth", "mara", "acquisition"],
  operations: ["operations", "ops", "owen", "customer success"],
  technology: ["technology", "tech", "engineering", "theo", "development", "dev"],
  finance: ["finance", "financial", "faye", "accounting", "billing"],
  legal: ["legal", "compliance", "nadia", "privacy", "regulatory", "policy"],
};

const intentKeywords: Record<DepartmentSlug, RegExp> = {
  marketing: /\b(marketing|campaign|seo|content|social|prospect|lead|acquisition|growth|landing page|competitor|market research|brand|email sequence|conversion|newsletter|launch plan|positioning)\b/i,
  operations: /\b(operations|operational|process|onboarding|support|coordination|customer success|bottleneck|workflow|project|sla|escalation|capacity|handoff|intake)\b/i,
  technology: /\b(technology|technical|engineering|code|bug|defect|architecture|security|deploy|release|test|qa|refactor|database|performance|infrastructure|api|patch|dependency|audit the (platform|code|repo))\b/i,
  finance: /\b(finance|financial|revenue|mrr|arr|expense|cost|budget|forecast|profit|margin|stripe|subscription revenue|burn|pricing model|unit economics)\b/i,
  legal: /\b(legal|compliance|regulatory|regulation|privacy|gdpr|ccpa|cpra|terms|policy|policies|contract|dpa|data processing|accessibility|wcag|consent|vendor|risk register|effective date)\b/i,
};

const questionStart =
  /^(what|how|why|when|who|which|where|is|are|do|does|did|can|could|should|would|status of|summari[sz]e)\b/i;

function normalized(text: string) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

/** Explicitly addressed department at the start: "Marketing, …". */
function addressedDepartment(value: string): DepartmentSlug | null {
  for (const slug of departmentSlugs) {
    for (const alias of addressAliases[slug]) {
      const pattern = new RegExp(`^${alias}\\b\\s*[,:–—-]\\s*`, "i");
      if (pattern.test(value)) return slug;
    }
  }
  return null;
}

function scoredDepartment(value: string): DepartmentSlug | null {
  let best: { slug: DepartmentSlug; score: number } | null = null;
  for (const slug of departmentSlugs) {
    const score = (value.match(intentKeywords[slug]) || []).length;
    if (score > 0 && (!best || score > best.score)) best = { slug, score };
  }
  return best?.slug ?? null;
}

export function parseCommand(input: string): ParsedCommand {
  const value = normalized(input);
  if (value.length < 4)
    throw new HqCommandError("Write a command for one of the five directors.");
  if (value.length > 4000)
    throw new HqCommandError("Keep the command under 4,000 characters.");

  const addressed = addressedDepartment(value);
  const detected = addressed || scoredDepartment(value);
  if (!detected)
    throw new HqCommandError(
      `Name the department that owns this work: ${departmentSlugs
        .map((slug) => department(slug).name)
        .join(", ")}.`,
    );

  const restricted = detectRestrictedAction(value);
  const intent: CommandIntent =
    /\?\s*$/.test(value) || questionStart.test(value) ? "question" : "assign";

  const firstSentence = value.split(/(?<=[.!?])\s/)[0] || value;
  let title = firstSentence.replace(/^[a-z]/, (c) => c.toUpperCase());
  if (title.length > 92) title = title.slice(0, 89).trimEnd() + "…";

  const priority: ParsedCommand["priority"] = /\b(urgent|critical|asap|immediately|now)\b/i.test(
    value,
  )
    ? 1
    : /\bhigh priority|important|priority|top priority\b/i.test(value)
      ? 2
      : /\b(low priority|whenever|someday|backlog|no rush)\b/i.test(value)
        ? 4
        : 3;

  return {
    department: detected,
    intent,
    title,
    detail: value,
    priority: restricted ? Math.min(priority, 2) as ParsedCommand["priority"] : priority,
    restricted,
    addressed: Boolean(addressed),
  };
}

/** The CEO inbox thread for a director. Stable key used by messages. */
export function directThreadKey(slug: DepartmentSlug) {
  return `director:${slug}`;
}

/** The shared conference-room thread. */
export const conferenceThreadKey = "conference";
export const inboxThreadKey = "ceo-inbox";

/**
 * Parse a director handoff line from a deliverable, e.g.
 * "HANDOFF: technology — the landing page needs engineering."
 * Returns null when absent or when the target is the sender.
 */
export function parseHandoff(
  text: string,
  from: DepartmentSlug,
): { to: DepartmentSlug; reason: string } | null {
  const match = String(text || "").match(
    /HANDOFF:\s*(marketing|operations|tech(?:nology)?|finance|legal|compliance|ops|growth)\s*[—–:-]\s*([^\n]{3,300})/i,
  );
  if (!match) return null;
  const raw = match[1].toLowerCase();
  const to: DepartmentSlug =
    raw === "tech" || raw === "technology"
      ? "technology"
      : raw === "ops" || raw === "operations"
        ? "operations"
        : raw === "growth" || raw === "marketing"
          ? "marketing"
          : raw === "legal" || raw === "compliance"
            ? "legal"
            : "finance";
  if (to === from) return null;
  return { to, reason: match[2].trim() };
}
