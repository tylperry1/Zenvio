import { Panel } from "@/components/ds";
import { websiteReport } from "@/lib/analytics/reports";
import type { DateRange } from "@/lib/analytics/range";
import { BarList, BreakdownTable, MetricGrid, SectionNote, SplitPanels, TrendChart } from "./ui";

export async function WebsiteSection({ range }: { range: DateRange }) {
  const report = await websiteReport(range);
  const asMetric = (value: number | null, definition: string) => ({ value, change: null, definition });
  return (
    <>
      <SectionNote>
        Bots, link-preview fetchers and automated clients are excluded from every figure below. Visitors are a first-party
        cookie/local identifier; no fingerprinting, IP storage or cross-site signal is used.
      </SectionNote>
      <MetricGrid
        metrics={[
          { label: "Page views", metric: asMetric(report.totals.pageViews, "Tracked views of public Zenvio pages.") },
          { label: "Unique visitors", metric: asMetric(report.totals.visitors, "Distinct visitor identifiers over the range.") },
          { label: "Sessions", metric: asMetric(report.totals.sessions, "Distinct browser sessions with a tracked view.") },
          { label: "New visitors", metric: asMetric(report.totals.newVisitors, "Visitors seen for the first time in this range.") },
          { label: "Returning visitors", metric: asMetric(report.totals.returningVisitors, "Visitors first seen before this range.") },
        ]}
      />
      <Panel title="Traffic trend" description="Daily page views and unique visitors.">
        <TrendChart
          data={report.trend}
          label="Daily page views and visitors"
          series={[
            { key: "pageViews", label: "Page views", color: "#365cff" },
            { key: "visitors", label: "Visitors", color: "#0f9d76" },
          ]}
        />
      </Panel>
      <SplitPanels>
        <Panel title="Most visited pages" description="Path only; query strings can contain personal data and are never stored.">
          <BreakdownTable rows={report.pages} heading="Page" />
        </Panel>
        <Panel title="Top landing pages" description="The first page of a visit.">
          <BreakdownTable rows={report.landingPages} heading="Landing page" />
        </Panel>
      </SplitPanels>
      <SplitPanels>
        <Panel title="Referring sites" description="External host only, never the full referring URL.">
          <BreakdownTable rows={report.referrers} heading="Referrer" empty="No external referrers recorded." />
        </Panel>
        <Panel title="Devices" description="Coarse category from the user agent string.">
          <BarList rows={report.devices} heading="Visitors by device" />
        </Panel>
      </SplitPanels>
      <SplitPanels>
        <Panel title="Browsers">
          <BarList rows={report.browsers} heading="Visitors by browser" />
        </Panel>
        <Panel title="Operating systems">
          <BarList rows={report.operatingSystems} heading="Visitors by operating system" />
        </Panel>
      </SplitPanels>
      <Panel title="Countries" description="Supplied by the hosting CDN when it provides one. Nothing is looked up from an IP address.">
        <BreakdownTable rows={report.countries} heading="Country" empty="No country data was provided for this period." />
      </Panel>
    </>
  );
}
