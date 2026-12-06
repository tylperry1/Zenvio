import Link from "next/link";
import { Badge, BarChart, EmptyState, Panel } from "@/components/ds";
import { formatChange } from "@/lib/analytics/range";
import type { BreakdownRow, Metric } from "@/lib/analytics/types";
import { RANGE_PRESETS } from "@/lib/analytics/range";

/** Shared analytics chrome: range picker, metric cards, tables and bars. */

export function RangeNav({ tab, preset, from, to }: { tab: string; preset: string; from: string; to: string }) {
  const base = tab === "overview" ? "/admin/analytics" : `/admin/analytics?tab=${tab}`;
  const separator = base.includes("?") ? "&" : "?";
  return (
    <div className="an-range">
      <div className="an-range-presets" role="group" aria-label="Date range">
        {RANGE_PRESETS.map((option) => (
          <Link
            key={option.id}
            href={`${base}${separator}preset=${option.id}`}
            aria-current={preset === option.id ? "true" : undefined}
          >
            {option.label}
          </Link>
        ))}
      </div>
      <form className="an-range-custom" method="get" action="/admin/analytics">
        {tab !== "overview" && <input type="hidden" name="tab" value={tab} />}
        <label>
          <span>From</span>
          <input type="date" name="from" defaultValue={from} max={to} />
        </label>
        <label>
          <span>To</span>
          <input type="date" name="to" defaultValue={to} max={new Date().toISOString().slice(0, 10)} />
        </label>
        <button className="ds-btn ds-btn-secondary" type="submit">
          Apply
        </button>
      </form>
      <span className="an-range-note">
        UTC days · {from} → {to}
      </span>
    </div>
  );
}

export function MetricGrid({ metrics }: { metrics: { label: string; metric: Metric; format?: (n: number) => string }[] }) {
  return (
    <div className="an-metrics">
      {metrics.map(({ label, metric, format }) => {
        const positive = (metric.change ?? 0) > 0;
        const negative = (metric.change ?? 0) < 0;
        return (
          <article className="an-metric" key={label}>
            <span className="an-metric-label">{label}</span>
            <strong>{metric.value === null ? "Not tracked" : (format ?? ((n: number) => n.toLocaleString()))(metric.value)}</strong>
            <span className={`an-metric-change ${positive ? "up" : negative ? "down" : ""}`} title={metric.definition}>
              {metric.value === null ? metric.definition : formatChange(metric.change)}
            </span>
            <p>{metric.definition}</p>
          </article>
        );
      })}
    </div>
  );
}

export function TrendChart({
  data,
  label,
  series,
}: {
  data: { day: string; [key: string]: number | string }[];
  label: string;
  series: { key: string; label: string; color: string }[];
}) {
  if (!data.length)
    return (
      <EmptyState title="No traffic yet">
        Page views appear here once the tracker records a visit.
      </EmptyState>
    );
  const width = 680;
  const height = 240;
  const pad = { left: 40, right: 12, top: 16, bottom: 28 };
  const max = Math.max(1, ...data.flatMap((point) => series.map((s) => Number(point[s.key] ?? 0))));
  const x = (index: number) => pad.left + (index * (width - pad.left - pad.right)) / Math.max(1, data.length - 1);
  const y = (value: number) => height - pad.bottom - (value / max) * (height - pad.top - pad.bottom);
  return (
    <figure className="an-trend" aria-label={label}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img">
        {[0, 0.25, 0.5, 0.75, 1].map((step) => (
          <g key={step}>
            <line x1={pad.left} x2={width - pad.right} y1={y(max * step)} y2={y(max * step)} stroke="var(--border)" />
            <text x={4} y={y(max * step) + 3} fontSize="10" fill="var(--text-tertiary)">
              {Math.round(max * step).toLocaleString()}
            </text>
          </g>
        ))}
        {series.map((line) => (
          <polyline
            key={line.key}
            fill="none"
            stroke={line.color}
            strokeWidth="2.4"
            points={data.map((point, index) => `${x(index)},${y(Number(point[line.key] ?? 0))}`).join(" ")}
          />
        ))}
        {data.map((point, index) =>
          index === 0 || index === Math.floor(data.length / 2) || index === data.length - 1 ? (
            <text key={point.day} x={x(index)} y={height - 8} fontSize="10" textAnchor="middle" fill="var(--text-tertiary)">
              {new Date(`${point.day}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: "UTC" })}
            </text>
          ) : null,
        )}
      </svg>
      <figcaption>
        {series.map((line) => (
          <span key={line.key}>
            <i style={{ background: line.color }} /> {line.label}
          </span>
        ))}
      </figcaption>
      <details>
        <summary>View chart data</summary>
        <BreakdownTable
          rows={data.map((point) => ({
            label: point.day,
            value: Number(point[series[0].key] ?? 0),
            extra: series.slice(1).map((line) => Number(point[line.key] ?? 0)).join(" · "),
          }))}
          heading={label}
        />
      </details>
    </figure>
  );
}

export function BreakdownTable({
  rows,
  heading,
  empty = "No data in this period.",
  extraHeading,
}: {
  rows: (BreakdownRow & { extra?: string })[];
  heading: string;
  empty?: string;
  extraHeading?: string;
}) {
  if (!rows.length) return <p className="an-empty-note">{empty}</p>;
  return (
    <div className="ds-table-wrap">
      <table className="ds-table">
        <thead>
          <tr>
            <th scope="col">{heading}</th>
            <th scope="col" className="an-num">
              Count
            </th>
            {rows[0].share !== undefined && (
              <th scope="col" className="an-num">
                Share
              </th>
            )}
            {extraHeading && <th scope="col">{extraHeading}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td>{row.label}</td>
              <td className="an-num">{row.value.toLocaleString()}</td>
              {row.share !== undefined && <td className="an-num">{row.share}%</td>}
              {extraHeading && <td>{row.extra}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BarList({ rows, heading, empty }: { rows: BreakdownRow[]; heading: string; empty?: string }) {
  if (!rows.length) return <p className="an-empty-note">{empty ?? "No data in this period."}</p>;
  return (
    <BarChart
      label={heading}
      data={rows.map((row) => ({ label: row.label, value: row.value }))}
    />
  );
}

export function SplitPanels({ children }: { children: React.ReactNode }) {
  return <div className="an-split">{children}</div>;
}

export function SectionNote({ children }: { children: React.ReactNode }) {
  return <p className="an-note">{children}</p>;
}

export function RangeBadge({ days }: { days: number }) {
  return <Badge tone="neutral">{days === 1 ? "Today" : `Last ${days} days`}</Badge>;
}

export function ErrorPanel({ message }: { message: string }) {
  return (
    <Panel title="This report could not load" description="The analytics database did not answer. Nothing was estimated.">
      <p className="an-note">{message}</p>
    </Panel>
  );
}
