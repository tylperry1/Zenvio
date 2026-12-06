import { Panel } from "@/components/ds";
import { acquisitionReport } from "@/lib/analytics/reports";
import type { DateRange } from "@/lib/analytics/range";
import { BarList, BreakdownTable, SectionNote, SplitPanels } from "./ui";

export async function AcquisitionSection({ range }: { range: DateRange }) {
  const report = await acquisitionReport(range);
  return (
    <>
      <SectionNote>{report.note}</SectionNote>
      <Panel title="Traffic channels" description="Unique visitors per channel; the direct remainder is included so the totals reconcile.">
        <BarList rows={report.channels} heading="Visitors by channel" />
      </Panel>
      <SplitPanels>
        <Panel title="Tagged sources" description="utm_source values recorded on the landing URL.">
          <BreakdownTable rows={report.sources} heading="Source" empty="No tagged traffic in this period." />
        </Panel>
        <Panel title="Mediums" description="utm_medium values, e.g. organic, cpc, email.">
          <BreakdownTable rows={report.mediums} heading="Medium" empty="No medium tags in this period." />
        </Panel>
      </SplitPanels>
      <Panel
        title="Campaigns"
        description="Reach is measured from page views. Registrations and businesses count only accounts linked to a visitor id seen on that campaign."
      >
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Campaign</th>
                <th scope="col">Source</th>
                <th scope="col" className="an-num">
                  Visitors
                </th>
                <th scope="col" className="an-num">
                  Registrations
                </th>
                <th scope="col" className="an-num">
                  Businesses
                </th>
              </tr>
            </thead>
            <tbody>
              {report.campaigns.length ? (
                report.campaigns.map((campaign) => (
                  <tr key={campaign.campaign}>
                    <td>{campaign.campaign}</td>
                    <td>{campaign.source ?? "—"}</td>
                    <td className="an-num">{campaign.visitors.toLocaleString()}</td>
                    <td className="an-num">{campaign.signups.toLocaleString()}</td>
                    <td className="an-num">{campaign.businesses.toLocaleString()}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5}>No campaigns recorded in this period.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel
        title="Landing page conversion"
        description="Signups are counted only where a visitor id was linked to the new account. A dash means attribution was not established, not that conversion was zero."
      >
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Landing page</th>
                <th scope="col" className="an-num">
                  Visitors
                </th>
                <th scope="col" className="an-num">
                  Signups
                </th>
                <th scope="col" className="an-num">
                  Rate
                </th>
              </tr>
            </thead>
            <tbody>
              {report.landingSignups.length ? (
                report.landingSignups.map((row) => (
                  <tr key={row.landing}>
                    <td>{row.landing}</td>
                    <td className="an-num">{row.visitors.toLocaleString()}</td>
                    <td className="an-num">{row.signups.toLocaleString()}</td>
                    <td className="an-num">{row.rate === null ? "—" : `${row.rate}%`}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4}>No landing pages recorded in this period.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
