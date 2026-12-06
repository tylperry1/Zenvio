import Link from "next/link";
import { Badge, Panel } from "@/components/ds";
import { customerReport } from "@/lib/analytics/reports";
import type { DateRange } from "@/lib/analytics/range";
import { MetricGrid, SectionNote, SplitPanels } from "./ui";

export async function CustomersSection({ range }: { range: DateRange }) {
  const report = await customerReport(range);
  const t = report.totals;
  const asMetric = (value: number | null, definition: string) => ({ value, change: null, definition });
  return (
    <>
      <SectionNote>{report.note}</SectionNote>
      <MetricGrid
        metrics={[
          { label: "New businesses", metric: asMetric(t.newBusinesses, "Workspaces created in the period.") },
          { label: "Total businesses", metric: asMetric(t.totalBusinesses, "Every registered workspace.") },
          { label: "Verified", metric: asMetric(t.verifiedBusinesses, "Workspaces whose owner has a verified email.") },
          { label: "Active (30 days)", metric: asMetric(t.activeBusinesses, "Signed in at least once in the last 30 days.") },
          { label: "Inactive (30 days)", metric: asMetric(t.inactiveBusinesses, "No sign-in in 30 days or ever.") },
          { label: "Published booking pages", metric: asMetric(t.withPublishedPages, "Workspaces with at least one active booking page.") },
          { label: "Receiving appointments", metric: asMetric(t.receivingAppointments, "Workspaces that received an appointment in the period.") },
          { label: "No recent activity", metric: asMetric(t.noRecentActivity, "No sign-in and no booking in 30 days.") },
        ]}
      />
      <SplitPanels>
        <Panel title="Retention cohorts" description="Weekly signup cohorts and the share that signed in again after 7, 30 and 90 days. History before the platform's session records is not implied.">
          <div className="ds-table-wrap">
            <table className="ds-table">
              <thead>
                <tr>
                  <th scope="col">Cohort week</th>
                  <th scope="col" className="an-num">
                    Businesses
                  </th>
                  <th scope="col" className="an-num">
                    7-day
                  </th>
                  <th scope="col" className="an-num">
                    30-day
                  </th>
                  <th scope="col" className="an-num">
                    90-day
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.retention.length ? (
                  report.retention.map((cohort) => (
                    <tr key={cohort.cohort}>
                      <td>{cohort.cohort}</td>
                      <td className="an-num">{cohort.size}</td>
                      <td className="an-num">{cohort.d7 === null ? "—" : `${cohort.d7}%`}</td>
                      <td className="an-num">{cohort.d30 === null ? "—" : `${cohort.d30}%`}</td>
                      <td className="an-num">{cohort.d90 === null ? "—" : `${cohort.d90}%`}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5}>No cohorts have been recorded yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Time to first booking" description="Median days between workspace creation and its first appointment, for bookings made in the period.">
          <p className="an-note" style={{ fontSize: 28, color: "var(--text-primary)", fontWeight: 700 }}>
            {report.timeToFirstBooking.medianDays === null ? "Not yet measurable" : `${report.timeToFirstBooking.medianDays} days`}
          </p>
          <p className="an-note">
            Based on {report.timeToFirstBooking.sample.toLocaleString()} workspace{report.timeToFirstBooking.sample === 1 ? "" : "s"} whose
            first booking fell in this period.
          </p>
        </Panel>
      </SplitPanels>
      <Panel
        title="Customer health"
        description="Advisory flags from transparent criteria. Nothing here emails a customer or changes a subscription."
      >
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Workspace</th>
                <th scope="col">Last sign-in</th>
                <th scope="col" className="an-num">
                  Appointments (30d)
                </th>
                <th scope="col" className="an-num">
                  Active pages
                </th>
                <th scope="col">Signals</th>
              </tr>
            </thead>
            <tbody>
              {report.health.map((row) => (
                <tr key={row.businessId}>
                  <td>
                    <Link href={`/admin?view=accounts&q=${encodeURIComponent(row.slug)}`}>{row.name}</Link>
                  </td>
                  <td>{row.lastSignIn ? new Date(row.lastSignIn).toLocaleDateString() : "Never"}</td>
                  <td className="an-num">{row.appointments30d}</td>
                  <td className="an-num">{row.publishedPages}</td>
                  <td>
                    {row.issues.length ? (
                      <span style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {row.issues.map((issue) => (
                          <Badge key={issue} tone={issue === "No sign-in for 30+ days" ? "warning" : "neutral"}>
                            {issue}
                          </Badge>
                        ))}
                      </span>
                    ) : (
                      <span className="an-note">Healthy</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
