"use client";
import Link from "next/link";
import { useState } from "react";
import { hqPost } from "./client";
import type { FinancePayload } from "./types";
import { HqMarkdown } from "./markdown";
import {
  HqBadge,
  HqEmpty,
  HqFlash,
  HqHeading,
  HqKpi,
  HqPanel,
  HqTime,
  money,
} from "./ui";
import { Icon } from "../icons";

export function FinanceView({
  data,
  reload,
}: {
  data: FinancePayload;
  reload: () => Promise<void>;
}) {
  const { finance, gateway, reports } = data;
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const currency = finance.revenue.currencies[0] || "USD";

  async function generate(kind: "monthly" | "weekly") {
    setPending(kind);
    setError(null);
    setNotice(null);
    try {
      await hqPost({ action: "report", kind });
      setNotice(`${kind[0].toUpperCase()}${kind.slice(1)} report generated from recorded data.`);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The report could not be generated.");
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <HqHeading
        eyebrow="Finance center"
        title="Financial position"
        description="Revenue comes from Stripe-reconciled subscription snapshots. Expenses have no connected source, so HQ reports that gap instead of estimating."
        actions={
          <>
            <button
              type="button"
              className="hq-button subtle"
              disabled={pending !== null}
              onClick={() => void generate("weekly")}
            >
              {pending === "weekly" ? "Generating…" : "Weekly report"}
            </button>
            <button
              type="button"
              className="hq-button primary"
              disabled={pending !== null}
              onClick={() => void generate("monthly")}
            >
              <Icon name="file" size={15} />
              {pending === "monthly" ? "Generating…" : "Monthly report"}
            </button>
          </>
        }
      />

      <HqFlash error={error} notice={notice} onDismiss={() => { setError(null); setNotice(null); }} />

      <div className="hq-kpis">
        <HqKpi
          label="Reconciled MRR"
          value={finance.revenue.connected ? money(finance.revenue.mrrCents, currency) : "Not connected"}
          detail={
            finance.revenue.connected
              ? `${finance.revenue.reconciledSnapshots} reconciled snapshots`
              : "No reconciled subscription snapshots"
          }
          icon="card"
          tone={finance.revenue.connected ? "success" : "warning"}
        />
        <HqKpi
          label="Active paid subscriptions"
          value={finance.revenue.activePaidSubscriptions}
          detail="Snapshots with positive reconciled MRR"
          icon="users"
        />
        <HqKpi
          label="Active accounts"
          value={finance.accounts.total ?? "Unavailable"}
          detail="Recorded in Zenvio accounts"
          icon="team"
        />
        <HqKpi
          label="AI cost this month"
          value="$0.00"
          detail={`${finance.aiUsage.monthRequests} free requests · ${(
            finance.aiUsage.monthInputTokens + finance.aiUsage.monthOutputTokens
          ).toLocaleString()} tokens`}
          icon="sparkles"
          tone="success"
        />
        <HqKpi
          label="Operating expenses"
          value="Not connected"
          detail="No expense or infrastructure cost source"
          icon="alert"
          tone="warning"
        />
      </div>

      {!finance.revenue.connected && (
        <div className="hq-banner warning">
          <div>
            <b>Revenue is not connected in this environment.</b>
            <p>{finance.revenue.note}</p>
          </div>
        </div>
      )}

      <div className="hq-columns">
        <HqPanel
          title="Recorded data sources"
          description="Every figure names its source. Nothing is inferred."
        >
          <dl className="hq-dl">
            <div>
              <dt>Revenue source</dt>
              <dd>
                {finance.revenue.source}{" "}
                <HqBadge tone={finance.revenue.connected ? "success" : "warning"}>
                  {finance.revenue.connected ? "connected" : "no rows"}
                </HqBadge>
              </dd>
            </div>
            <div>
              <dt>Last reconciliation</dt>
              <dd>
                <HqTime value={finance.revenue.reconciledAt} />
              </dd>
            </div>
            <div>
              <dt>Currencies</dt>
              <dd>{finance.revenue.currencies.join(", ") || "None recorded"}</dd>
            </div>
            <div>
              <dt>Expenses</dt>
              <dd>{finance.expenses.note}</dd>
            </div>
            <div>
              <dt>Finance deliverables</dt>
              <dd>{finance.hqActivity.documents}</dd>
            </div>
            <div>
              <dt>Financial reports</dt>
              <dd>{finance.hqActivity.reports}</dd>
            </div>
          </dl>
          <p className="hq-muted">
            Finance Director:{" "}
            <Link href="/hq/departments/finance" className="hq-link">
              open workspace
            </Link>
          </p>
        </HqPanel>

        <HqPanel
          title="AI usage and quota"
          description="Free-tier usage only. Paid inference is blocked."
        >
          <dl className="hq-dl">
            <div>
              <dt>Gateway state</dt>
              <dd>
                <HqBadge tone={gateway.ready ? "success" : "warning"} dot>
                  {gateway.ready ? "Ready" : "Unavailable"}
                </HqBadge>
              </dd>
            </div>
            <div>
              <dt>Today</dt>
              <dd>
                {gateway.usedToday.requests} / {gateway.limits.dailyRequests} requests ·{" "}
                {gateway.usedToday.tokens.toLocaleString()} /{" "}
                {gateway.limits.dailyTokens.toLocaleString()} tokens
              </dd>
            </div>
            <div>
              <dt>This month</dt>
              <dd>
                {finance.aiUsage.monthRequests} requests · {finance.aiUsage.monthFailures}{" "}
                failures · $0.00
              </dd>
            </div>
            <div>
              <dt>Spend ceiling</dt>
              <dd>$0.00 (hard-coded policy)</dd>
            </div>
          </dl>
          {finance.aiUsage.byProvider.length ? (
            <div className="hq-table-wrap">
              <table className="hq-table">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Model</th>
                    <th>Requests</th>
                    <th>Tokens</th>
                  </tr>
                </thead>
                <tbody>
                  {finance.aiUsage.byProvider.map((row) => (
                    <tr key={`${row.provider}-${row.model}`}>
                      <td>{row.provider}</td>
                      <td>{row.model}</td>
                      <td>{row.requests}</td>
                      <td>{row.tokens.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <HqEmpty icon="spark" title="No AI usage recorded this month" />
          )}
        </HqPanel>
      </div>

      <HqPanel
        title="Finance reports"
        description="Generated deterministically from recorded rows."
      >
        {reports.length ? (
          <div className="hq-deliverables">
            {reports.map((report) => (
              <details className="hq-report" key={report.id}>
                <summary>
                  {report.title} · {report.periodStart}
                  <small>
                    <HqTime value={report.generatedAt} />
                  </small>
                </summary>
                <HqMarkdown source={report.bodyMd} />
              </details>
            ))}
          </div>
        ) : (
          <HqEmpty icon="file" title="No finance reports yet">
            Generate a monthly or weekly report. It will record the MRR position, the
            missing expense integration and AI usage at $0.
          </HqEmpty>
        )}
      </HqPanel>

      <HqPanel
        title="Finance authority"
        description="What this department can and cannot do."
      >
        <div className="hq-split">
          <div>
            <h3>Allowed</h3>
            <ul className="hq-rules">
              <li>Read reconciled revenue and account records.</li>
              <li>Prepare forecasts, clearly labelled as projections.</li>
              <li>Report AI usage and quota consumption.</li>
              <li>Produce monthly and weekly financial briefings.</li>
            </ul>
          </div>
          <div>
            <h3>Prohibited</h3>
            <ul className="hq-rules danger">
              <li>Initiating payments, refunds or transfers.</li>
              <li>Changing prices, entitlements or Stripe configuration.</li>
              <li>Inventing transactions, revenue or expenses.</li>
              <li>Approving its own spend — there is no spend to approve.</li>
            </ul>
          </div>
        </div>
      </HqPanel>
    </>
  );
}
