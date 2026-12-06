import { Panel } from "@/components/ds";
import { productReport } from "@/lib/analytics/reports";
import type { DateRange } from "@/lib/analytics/range";
import { BarList, MetricGrid, SectionNote, SplitPanels } from "./ui";

export async function ProductSection({ range }: { range: DateRange }) {
  const report = await productReport(range);
  const asMetric = (value: number | null, definition: string) => ({ value, change: null, definition });
  return (
    <>
      <SectionNote>{report.note}</SectionNote>
      <MetricGrid
        metrics={[
          {
            label: "Monthly active businesses",
            metric: asMetric(report.monthlyActiveBusinesses, "Businesses that emitted at least one tracked feature event in the last 30 days."),
          },
          {
            label: "Feature adoption",
            metric: asMetric(report.adoptionRate, "Monthly active businesses as a share of all registered businesses."),
            format: (n) => `${n}%`,
          },
          {
            label: "Multi-feature businesses",
            metric: asMetric(report.multiFeatureBusinesses, "Businesses that used more than one tracked feature in this period."),
          },
        ]}
      />
      <Panel
        title="Weekly active businesses"
        description="Distinct businesses with at least one feature event in each week."
      >
        <BarList
          rows={report.weeklyActiveBusinesses.map((week) => ({
            label: new Date(`${week.week}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: "UTC" }),
            value: week.businesses,
          }))}
          heading="Weekly active businesses"
          empty="No feature events recorded in this period."
        />
      </Panel>
      <Panel title="Feature usage" description="Only features that exist and emit events are listed. Events with no usage still appear with a zero.">
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Feature event</th>
                <th scope="col">Category</th>
                <th scope="col" className="an-num">
                  Events
                </th>
                <th scope="col" className="an-num">
                  Businesses
                </th>
              </tr>
            </thead>
            <tbody>
              {report.features.map((feature) => (
                <tr key={feature.event}>
                  <td>{feature.label}</td>
                  <td>{feature.category.replaceAll("-", " ")}</td>
                  <td className="an-num">{feature.count.toLocaleString()}</td>
                  <td className="an-num">{feature.businesses.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <SplitPanels>
        <Panel title="Low adoption" description="Features used fewer than three times in the period. Investigate before promoting them.">
          {report.lowAdoption.length ? (
            <ul className="an-note">
              {report.lowAdoption.map((feature) => (
                <li key={feature.event}>
                  {feature.label} — {feature.count} event{feature.count === 1 ? "" : "s"}
                </li>
              ))}
            </ul>
          ) : (
            <p className="an-empty-note">Every instrumented feature was used at least three times.</p>
          )}
        </Panel>
        <Panel title="Instrumentation scope" description="What these numbers can and cannot tell you.">
          <p className="an-note">
            Usage comes from server-side events emitted by the platform&apos;s own workflows. If a workflow does not emit an
            event yet, it is omitted rather than guessed. Counts are events, not minutes of use.
          </p>
        </Panel>
      </SplitPanels>
    </>
  );
}
