import type { ReactNode } from "react";
import { Badge, Notice } from "@/components/ds";
import { STATUS_LABEL, STATUS_TONE, type ComplianceStatus } from "./tabs";

export function StatusBadge({ status }: { status: ComplianceStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function SeverityBadge({ severity }: { severity: string }) {
  const tone =
    severity === "critical" || severity === "high" ? "danger" : severity === "medium" ? "warning" : "neutral";
  return <Badge tone={tone as "danger" | "warning" | "neutral"}>{severity}</Badge>;
}

/** A panel whose table could not be read (no database, migration not applied). */
export function Unavailable({ title, error }: { title: string; error: string }) {
  return (
    <div className="cp-unavailable" role="status">
      <b>{title} is not available in this environment.</b>
      <p>
        Nothing is estimated or shown in its place. Apply migration 110 and configure the database to see this panel.
      </p>
      <code>{error}</code>
    </div>
  );
}

export function SelfAssessedNotice() {
  return (
    <Notice tone="warning">
      <b>Self-assessed, not certified.</b> Statuses on this page are recorded by a person with a review date. The
      console never labels Zenvio compliant, and <b>Reviewed and approved</b> means an internal reviewer signed off —
      not that counsel or a regulator has.
    </Notice>
  );
}

export function SectionNote({ children }: { children: ReactNode }) {
  return <p className="cp-note">{children}</p>;
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
