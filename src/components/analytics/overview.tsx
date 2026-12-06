import { Panel } from "@/components/ds";
import { usd } from "@/components/ds";
import { overviewReport } from "@/lib/analytics/reports";
import type { DateRange } from "@/lib/analytics/range";
import { MetricGrid, SectionNote, TrendChart } from "./ui";

export async function OverviewSection({ range }: { range: DateRange }) {
  const report = await overviewReport(range);
  const { metrics } = report;
  return (
    <>
      <SectionNote>{report.comparisonNote}</SectionNote>
      <MetricGrid
        metrics={[
          { label: "Unique visitors", metric: metrics.visitors },
          { label: "Sessions", metric: metrics.sessions },
          { label: "Page views", metric: metrics.pageViews },
          { label: "New registrations", metric: metrics.signups },
          { label: "Verified registrations", metric: metrics.verifiedSignups },
          { label: "Active businesses", metric: metrics.activeBusinesses },
          { label: "Active users", metric: metrics.activeUsers },
          { label: "Published booking pages", metric: metrics.publishedBookingPages },
          { label: "Appointments", metric: metrics.appointments },
          { label: "Completed appointments", metric: metrics.completedAppointments },
          { label: "Paying businesses", metric: metrics.payingBusinesses },
          { label: "Monthly recurring revenue", metric: metrics.mrrCents, format: (n) => usd(n) },
        ]}
      />
      <Panel
        title="Daily trend"
        description="Visitors are daily uniques: someone returning on three days counts three times in this chart, once in the totals above."
      >
        <TrendChart
          data={report.trend}
          label="Daily visitors, page views, signups and appointments"
          series={[
            { key: "visitors", label: "Visitors", color: "#365cff" },
            { key: "pageViews", label: "Page views", color: "#8b5cf6" },
            { key: "signups", label: "Registrations", color: "#0f9d76" },
            { key: "appointments", label: "Appointments", color: "#d97706" },
          ]}
        />
      </Panel>
      <Panel title="How these numbers are calculated" description="Every metric above is defined here, in the same words used in its tooltip.">
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Metric</th>
                <th scope="col">Definition</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(metrics).map(([key, metric]) => (
                <tr key={key}>
                  <td>{key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}</td>
                  <td>{metric.definition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
