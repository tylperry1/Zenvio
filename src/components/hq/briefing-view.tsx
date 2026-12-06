"use client";
import Link from "next/link";
import { useState } from "react";
import { hqPost } from "./client";
import type { BriefingPayload } from "./types";
import { HqMarkdown } from "./markdown";
import {
  HqEmpty,
  HqFlash,
  HqHeading,
  HqPanel,
  HqStatus,
  HqTime,
  useAction,
} from "./ui";

const reports = [
  ["daily", "Daily briefing"],
  ["weekly", "Weekly report"],
  ["monthly", "Monthly report"],
  ["compliance_weekly", "Weekly compliance"],
  ["compliance_monthly", "Monthly compliance"],
  ["regulatory_change", "Regulatory change"],
  ["effective_dates", "Effective dates"],
  ["policy_review", "Policy review"],
  ["remediation_progress", "Remediation"],
] as const;

export function BriefingView({
  data,
  reload,
}: {
  data: BriefingPayload;
  reload: () => Promise<void>;
}) {
  const { reports: items, activity, gateway } = data;
  const action = useAction();
  const [pending, setPending] = useState<string | null>(null);

  async function generate(kind: string) {
    setPending(kind);
    await action.run(
      kind,
      async () => {
        await hqPost({ action: "report", kind });
        await reload();
      },
      "Report generated from recorded data.",
    );
    setPending(null);
  }

  return (
    <>
      <HqHeading
        eyebrow="CEO briefing"
        title="Executive briefings"
        description="Daily, weekly and monthly briefs assembled from recorded rows. No model writes these, so no number can be invented."
        actions={
          <HqStatus
            status={gateway.ready ? "idle" : "waiting"}
            label={gateway.ready ? "Free AI ready" : "AI capacity unavailable"}
            tone={gateway.ready ? "success" : "warning"}
          />
        }
      />

      <HqPanel
        title="Generate a brief"
        description="Reports are deterministic. Compliance reports include stored regulatory, policy and risk records and cite their sources."
      >
        <div className="hq-chip-row">
          {reports.map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              className="hq-button sm"
              disabled={pending !== null}
              onClick={() => void generate(kind)}
            >
              {pending === kind ? "Generating…" : label}
            </button>
          ))}
        </div>
        <HqFlash error={action.error} notice={action.notice} />
        <p className="hq-muted">
          Briefs are deduplicated by period. Generating the same period again replaces the
          stored body and preserves the generated timestamp.
        </p>
      </HqPanel>

      <div className="hq-columns">
        <HqPanel title="Stored briefings" description="Newest first.">
          {items.length ? (
            items.map((report) => (
              <details className="hq-report" key={report.id}>
                <summary>
                  <span>{report.title}</span>
                  <small>
                    {report.kind.replaceAll("_", " ")} · {report.periodStart} ·{" "}
                    <HqTime value={report.generatedAt} />
                  </small>
                </summary>
                <HqMarkdown source={report.bodyMd} />
              </details>
            ))
          ) : (
            <HqEmpty icon="file" title="No briefings recorded">
              The scheduled worker records a daily brief once per UTC day. You can also
              generate one above.
            </HqEmpty>
          )}
        </HqPanel>

        <HqPanel
          title="Company activity"
          description="Every entry is a recorded action."
          actions={<Link className="hq-link" href="/hq/audit">Audit history</Link>}
        >
          {activity.length ? (
            <ul className="hq-timeline">
              {activity.map((entry) => (
                <li key={entry.id} className="hq-timeline-item">
                  <span className="hq-timeline-dot" aria-hidden="true" />
                  <div>
                    <p>{entry.summary}</p>
                    <small>
                      {entry.actorRole} · <HqTime value={entry.createdAt} />
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <HqEmpty icon="spark" title="No activity recorded yet" />
          )}
        </HqPanel>
      </div>
    </>
  );
}
