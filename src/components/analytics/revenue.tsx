import { Notice, Panel } from "@/components/ds";
import { usd } from "@/lib/format";
import { revenueReport } from "@/lib/analytics/reports";
import type { DateRange } from "@/lib/analytics/range";
import { MetricGrid, SectionNote } from "./ui";

export async function RevenueSection({ range }: { range: DateRange }) {
  const report = await revenueReport(range);
  const asMetric = (value: number | null, definition: string) => ({ value, change: null, definition });
  return (
    <>
      <Notice tone="info">
        Paid checkout remains gated. These figures are read from stored subscription records and billing events; nothing on
        this page can change a subscription, price or Stripe object.
      </Notice>
      <SectionNote>{report.note}</SectionNote>
      <MetricGrid
        metrics={[
          { label: "Monthly recurring revenue", metric: asMetric(report.mrrCents, "Sum of the stored monthly amount on active subscriptions."), format: (n) => usd(n) },
          { label: "Annual recurring revenue", metric: asMetric(report.arrCents, "MRR × 12. Not cash collected."), format: (n) => usd(n) },
          { label: "Paying businesses", metric: asMetric(report.payingBusinesses, "Subscriptions with a Stripe id that are active, trialing or past due.") },
          { label: "Average revenue per business", metric: asMetric(report.arpbCents, "MRR divided by paying businesses."), format: (n) => usd(n) },
          { label: "New subscriptions", metric: asMetric(report.newSubscriptions, "Activation events recorded in the period.") },
          { label: "Cancellations", metric: asMetric(report.cancellations, "Cancellation events recorded in the period.") },
          { label: "Upgrades", metric: asMetric(report.upgrades, "Upgrade events recorded in the period.") },
          { label: "Downgrades", metric: asMetric(report.downgrades, "Downgrade events recorded in the period.") },
          { label: "Failed payments", metric: asMetric(report.failedPayments, "Payment failure events recorded in the period.") },
        ]}
      />
      <Panel title="Revenue by plan" description="Active subscription records grouped by plan.">
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Plan</th>
                <th scope="col" className="an-num">
                  Businesses
                </th>
                <th scope="col" className="an-num">
                  Monthly amount
                </th>
              </tr>
            </thead>
            <tbody>
              {report.byPlan.length ? (
                report.byPlan.map((plan) => (
                  <tr key={plan.plan}>
                    <td>{plan.plan}</td>
                    <td className="an-num">{plan.businesses}</td>
                    <td className="an-num">{usd(plan.mrrCents)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={3}>No active subscriptions are recorded.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Not reported" description="Deliberately blank rather than estimated.">
        <ul className="an-note">
          <li>
            <strong>Monthly vs annual mix</strong> — the subscription record does not store the billing interval, so the split
            cannot be computed from verified data yet.
          </li>
          <li>
            <strong>Churn and free-to-paid</strong> — need a longer verified billing history than the platform holds.
          </li>
          <li>
            <strong>Coupon usage</strong> — available from Stripe only when billing is live; not claimed from local records.
          </li>
          <li>
            <strong>Cash collected vs invoiced</strong> — this page shows recurring revenue, not cash. Stripe payout data is the
            source for cash and is not duplicated here.
          </li>
        </ul>
      </Panel>
    </>
  );
}
