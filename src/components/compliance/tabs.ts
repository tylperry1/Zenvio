import type { AdminTab } from "@/lib/admin-views";

/** Compliance Center views. Each is a real URL so it can be bookmarked. */
export type ComplianceSection =
  | "overview"
  | "legal"
  | "privacy"
  | "consent"
  | "accessibility"
  | "security"
  | "communications"
  | "billing"
  | "requests"
  | "incidents"
  | "subprocessors"
  | "evidence";

export const complianceViews: AdminTab<ComplianceSection>[] = [
  { id: "overview", label: "Overview", href: "/admin/compliance", note: "Self-assessed status across every area" },
  { id: "legal", label: "Legal documents", href: "/admin/compliance?tab=legal", note: "Published versions and their review state" },
  { id: "privacy", label: "Privacy", href: "/admin/compliance?tab=privacy", note: "Disclosure coverage and request volume" },
  { id: "consent", label: "Consent", href: "/admin/compliance?tab=consent", note: "Analytics choices and recorded acceptances" },
  { id: "accessibility", label: "Accessibility", href: "/admin/compliance?tab=accessibility", note: "Findings, status and evidence" },
  { id: "security", label: "Security", href: "/admin/compliance?tab=security", note: "Controls, owners and review dates" },
  { id: "communications", label: "Communications", href: "/admin/compliance?tab=communications", note: "SMS and email consent, including known gaps" },
  { id: "billing", label: "Billing", href: "/admin/compliance?tab=billing", note: "Published prices against the Terms table" },
  { id: "requests", label: "Data requests", href: "/admin/compliance?tab=requests", note: "Privacy requests and their outcomes" },
  { id: "incidents", label: "Incidents", href: "/admin/compliance?tab=incidents", note: "Incident record and notification decisions" },
  { id: "subprocessors", label: "Subprocessors", href: "/admin/compliance?tab=subprocessors", note: "Providers listed in the published document" },
  { id: "evidence", label: "Evidence", href: "/admin/compliance?tab=evidence", note: "References supporting each assessment" },
];

export const COMPLIANCE_STATUSES = [
  "not_assessed",
  "needs_attention",
  "in_progress",
  "ready_for_legal_review",
  "reviewed",
] as const;

export type ComplianceStatus = (typeof COMPLIANCE_STATUSES)[number];

export const STATUS_LABEL: Record<ComplianceStatus, string> = {
  not_assessed: "Not assessed",
  needs_attention: "Needs attention",
  in_progress: "In progress",
  ready_for_legal_review: "Ready for legal review",
  reviewed: "Reviewed and approved",
};

export const STATUS_TONE: Record<ComplianceStatus, "neutral" | "warning" | "info" | "success" | "danger"> = {
  not_assessed: "neutral",
  needs_attention: "danger",
  in_progress: "warning",
  ready_for_legal_review: "info",
  reviewed: "success",
};

export const INCIDENT_STATUSES = ["open", "investigating", "contained", "resolved"] as const;
export const INCIDENT_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export const FINDING_STATUSES = ["open", "in_progress", "fixed", "wont_fix", "not_applicable"] as const;
export const FINDING_SEVERITIES = ["low", "medium", "high", "critical"] as const;

/** Requested view, falling back to the overview. Unknown values never throw. */
export function resolveComplianceView(requested?: string) {
  return complianceViews.find((view) => view.id === requested) ?? complianceViews[0];
}
