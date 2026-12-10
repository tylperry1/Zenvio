import { Panel } from "@/components/ds";
import { usd } from "@/lib/format";
import { linksReport } from "@/lib/analytics/reports";
import type { DateRange } from "@/lib/analytics/range";
import { BreakdownTable, MetricGrid, SectionNote, SplitPanels, TrendChart } from "./ui";
import { LinkManager } from "./link-manager";

export async function LinksSection({ range, query }: { range: DateRange; query: { link?: string } }) {
  const report = await linksReport(range);
  const selected = query.link ? report.links.find((link) => link.slug === query.link) : null;
  const asMetric = (value: number | null, definition: string) => ({ value, change: null, definition });
  return (
    <>
      <SectionNote>{report.note}</SectionNote>
      <MetricGrid
        metrics={[
          { label: "Tracked clicks", metric: asMetric(report.totals.clicks, "Human click events through /l/{slug}, bots excluded.") },
          { label: "Unique visitors", metric: asMetric(report.totals.uniqueVisitors, "Distinct first-party visitor ids across tracked links.") },
          { label: "Bot & preview hits", metric: asMetric(report.totals.botClicks, "Crawler and link-preview requests, stored but never counted as clicks.") },
          { label: "Registrations", metric: asMetric(report.totals.registrations, "Accounts attributed to a tracked link by first or last touch.") },
          { label: "Bookings", metric: asMetric(report.totals.bookings, "Appointments attributed to a tracked link.") },
          { label: "Attributed revenue", metric: asMetric(null, "Shown only when a verified payment record is linked to a conversion."), format: (n) => usd(n) },
        ]}
      />
      <Panel title="Click trend" description="Human clicks and unique visitors per day.">
        <TrendChart
          data={report.trend}
          label="Daily tracked clicks"
          series={[
            { key: "clicks", label: "Clicks", color: "#365cff" },
            { key: "uniqueVisitors", label: "Unique visitors", color: "#0f9d76" },
          ]}
        />
      </Panel>
      {selected && (
        <Panel title={`Link · ${selected.name}`} description={`/l/${selected.slug} → ${selected.destination}`}>
          <p className="an-note">
            {selected.clicks.toLocaleString()} clicks · {selected.uniqueVisitors.toLocaleString()} unique visitors ·{" "}
            {selected.botClicks.toLocaleString()} bot hits · {selected.registrations} registrations · {selected.bookings} bookings
          </p>
        </Panel>
      )}
      <LinkManager links={report.links} />
      <SplitPanels>
        <Panel title="Campaigns" description="Clicks, unique visitors and attributed registrations per campaign.">
          <div className="ds-table-wrap">
            <table className="ds-table">
              <thead>
                <tr>
                  <th scope="col">Campaign</th>
                  <th scope="col" className="an-num">
                    Clicks
                  </th>
                  <th scope="col" className="an-num">
                    Unique
                  </th>
                  <th scope="col" className="an-num">
                    Registrations
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.campaigns.length ? (
                  report.campaigns.map((campaign) => (
                    <tr key={campaign.campaign}>
                      <td>{campaign.campaign}</td>
                      <td className="an-num">{campaign.clicks}</td>
                      <td className="an-num">{campaign.uniqueVisitors}</td>
                      <td className="an-num">{campaign.registrations}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4}>No tracked clicks in this period.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Conversions" description="Distinct people attributed to a link who completed each step.">
          <div className="ds-table-wrap">
            <table className="ds-table">
              <thead>
                <tr>
                  <th scope="col">Step</th>
                  <th scope="col" className="an-num">
                    People
                  </th>
                  <th scope="col" className="an-num">
                    Of clicks
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.conversions.map((row) => (
                  <tr key={row.event}>
                    <td>{row.label}</td>
                    <td className="an-num">{row.count}</td>
                    <td className="an-num">{row.rate === null ? "—" : `${row.rate}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </SplitPanels>
      <SplitPanels>
        <Panel title="Sources" description="Tagged source carried by the link.">
          <BreakdownTable rows={report.sources} heading="Source" />
        </Panel>
        <Panel title="Devices">
          <BreakdownTable rows={report.devices} heading="Device" />
        </Panel>
      </SplitPanels>
      <SplitPanels>
        <Panel title="Referrers" description="Where the click came from, host only.">
          <BreakdownTable rows={report.referrers} heading="Referrer" />
        </Panel>
        <Panel title="Countries" description="From the hosting CDN when available.">
          <BreakdownTable rows={report.countries} heading="Country" />
        </Panel>
      </SplitPanels>
    </>
  );
}
