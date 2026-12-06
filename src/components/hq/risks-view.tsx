"use client";
import Link from "next/link";
import type { LegalPayload } from "./types";
import { HqBadge, HqHeading, HqKpi, HqStatus } from "./ui";
import { RiskRegister } from "./legal-view";

export function RisksView({
  data,
  reload,
}: {
  data: LegalPayload;
  reload: () => Promise<void>;
}) {
  const { legal } = data;
  const open = legal.risks.filter((risk) => risk.status !== "closed");
  const critical = open.filter((risk) => risk.severity === "critical").length;

  return (
    <>
      <HqHeading
        eyebrow="Governance"
        title="Risk register"
        description="Compliance and legal risks with severity, likelihood, owner and evidence. High and critical risks escalate to the CEO automatically."
        actions={
          <HqStatus
            status="idle"
            label={`${open.length} open`}
            tone={critical ? "danger" : open.length ? "warning" : "success"}
          />
        }
      />
      <div className="hq-kpis">
        <HqKpi label="Open risks" value={open.length} detail="Not accepted or closed" icon="shield" />
        <HqKpi label="Critical" value={critical} detail="Immediate CEO attention" icon="shield" tone={critical ? "danger" : "neutral"} />
        <HqKpi label="Escalated" value={legal.summary.escalatedRisks} detail="High or critical" icon="activity" />
        <HqKpi label="Accepted" value={legal.risks.filter((risk) => risk.status === "accepted").length} detail="Knowingly retained" icon="file" />
      </div>
      <RiskRegister risks={legal.risks} reload={reload} />
      <p className="hq-muted">
        This register records identified risk; it does not establish legal compliance.{" "}
        <Link className="hq-link" href="/hq/legal">Open the compliance center</Link>
      </p>
    </>
  );
}
