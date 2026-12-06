import { Panel } from "@/components/ds";
import { funnelReport } from "@/lib/analytics/reports";
import type { DateRange } from "@/lib/analytics/range";
import { SectionNote } from "./ui";

export async function FunnelsSection({ range }: { range: DateRange }) {
  const report = await funnelReport(range);
  const max = Math.max(1, ...report.stages.map((stage) => stage.count ?? 0));
  return (
    <>
      <SectionNote>{report.note}</SectionNote>
      <Panel title="Visitor to first appointment" description="Each bar is relative to the largest stage in this period.">
        <div className="an-stages">
          {report.stages.map((stage) => (
            <div className="an-stage" key={stage.id}>
              <span>
                {stage.label}
                <br />
                <small>{stage.unit === "visitors" ? "People (visitors)" : "Businesses"}</small>
              </span>
              <span className="an-stage-bar" aria-hidden="true">
                <i style={{ width: `${((stage.count ?? 0) / max) * 100}%` }} />
              </span>
              <span className="an-stage-value">{(stage.count ?? 0).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="Stage detail" description="Conversion and drop-off are measured against the previous stage in the same unit.">
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Stage</th>
                <th scope="col">Unit</th>
                <th scope="col" className="an-num">
                  Count
                </th>
                <th scope="col" className="an-num">
                  Conversion
                </th>
                <th scope="col" className="an-num">
                  Drop-off
                </th>
              </tr>
            </thead>
            <tbody>
              {report.stages.map((stage) => (
                <tr key={stage.id}>
                  <td>{stage.label}</td>
                  <td>{stage.unit === "visitors" ? "Visitors" : "Businesses"}</td>
                  <td className="an-num">{(stage.count ?? 0).toLocaleString()}</td>
                  <td className="an-num">{stage.conversion === null ? "—" : `${stage.conversion}%`}</td>
                  <td className="an-num">{stage.dropOff === null ? "—" : `${stage.dropOff}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Reading this funnel" description="Counting rules, so the numbers are not over-interpreted.">
        <ul className="an-note">
          <li>Stages 1–3 are distinct anonymous visitors who did the action at least once in the range.</li>
          <li>Stages 4–8 are businesses that completed the step in the range, so they are not a subset of stage 3.</li>
          <li>No stage is projected, modelled or back-filled. A zero means no matching record exists.</li>
        </ul>
      </Panel>
    </>
  );
}
