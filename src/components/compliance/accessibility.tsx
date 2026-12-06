import Link from "next/link";
import { Panel } from "@/components/ds";
import type { ComplianceSnapshot } from "./data";
import { FindingPanel, ItemReviewForm } from "./controls";
import { SeverityBadge, StatusBadge, Unavailable } from "./ui";

export function AccessibilitySection({ data }: { data: ComplianceSnapshot }) {
  const findings = data.findings;
  const items = data.effective.filter((item) => item.category === "accessibility");
  const open = findings.ok ? findings.rows.filter((row) => row.status === "open" || row.status === "in_progress") : [];

  return (
    <div className="cp-stack">
      <Panel
        title="Findings"
        description="WCAG 2.2 AA is the engineering target. A finding is only fixed when someone verifies the fix; the status is recorded here."
        actions={<Link href="/accessibility">Open the public statement</Link>}
      >
        {!findings.ok ? (
          <Unavailable title="Accessibility findings" error={findings.error} />
        ) : (
          <>
            <p className="cp-note">
              {findings.rows.length === 0
                ? "No findings recorded yet. Run the audit and record what it finds — an empty list is not a pass."
                : `${findings.rows.length} recorded · ${open.length} open or in progress.`}
            </p>
            <FindingPanel findings={findings.rows} />
          </>
        )}
      </Panel>

      <Panel title="Program status" description="The statement, the audit and remediation each need a named owner.">
        <div className="cp-review-list">
          {items.map((item) => (
            <article key={item.id} className="cp-review">
              <header>
                <div>
                  <b>{item.title}</b>
                  <p>{item.detail}</p>
                  {item.fact && <small>{item.fact}</small>}
                </div>
                <StatusBadge status={item.status} />
              </header>
              <ItemReviewForm item={item} />
            </article>
          ))}
        </div>
      </Panel>

      <Panel title="Severity guide" description="Used when recording a finding.">
        <ul className="cp-facts">
          <li>
            <b>Critical</b>
            <span>A task cannot be completed at all with a keyboard or screen reader.</span>
          </li>
          <li>
            <b>High</b>
            <span>A core flow is blocked or unusable for a group of users; no workaround.</span>
          </li>
          <li>
            <b>Medium</b>
            <span>Real barrier with a workaround, or a serious WCAG failure in a secondary flow.</span>
          </li>
          <li>
            <b>Low</b>
            <span>Best-practice or polish issue that does not block completion.</span>
          </li>
        </ul>
        <div className="cp-pad">
          <SeverityBadge severity="high" /> shown on the findings table for quick scanning.
        </div>
      </Panel>
    </div>
  );
}
