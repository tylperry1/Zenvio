/**
 * Report date ranges. All analytics days are UTC calendar days so two admins in
 * different time zones see the same totals for the same selection.
 *
 * Pure module; unit tested.
 */

export type RangePreset = "today" | "7d" | "28d" | "30d" | "90d" | "custom";

export type DateRange = {
  /** Inclusive first day, YYYY-MM-DD (UTC). */
  from: string;
  /** inclusive last day, YYYY-MM-DD (UTC). */
  to: string;
  /** Number of days covered. */
  days: number;
  /** Same-length window immediately before `from`, for period comparisons. */
  previous: { from: string; to: string };
  preset: RangePreset;
  timezone: "UTC";
};

export const RANGE_PRESETS: { id: RangePreset; label: string; days: number }[] = [
  { id: "today", label: "Today", days: 1 },
  { id: "7d", label: "7 days", days: 7 },
  { id: "28d", label: "28 days", days: 28 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
];

const DAY = 86_400_000;
export const MAX_RANGE_DAYS = 366;

export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(day: string, delta: number): string {
  const base = new Date(`${day}T00:00:00.000Z`).getTime();
  return utcDay(new Date(base + delta * DAY));
}

function isDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime());
}

/**
 * Resolves a selection from query parameters. Unknown or invalid input falls
 * back to the last 30 days rather than erroring, and a custom range is clamped
 * to a year so one request cannot ask for the entire history.
 */
export function resolveRange(
  params: { preset?: string | null; from?: string | null; to?: string | null },
  now = new Date(),
): DateRange {
  const today = utcDay(now);
  const preset = params.preset as RangePreset | undefined;
  if (isDay(params.from) && isDay(params.to) && params.from <= params.to) {
    let from = params.from;
    let to = params.to;
    const span = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;
    if (span > MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));
    if (to > today) to = today; // never report a future window
    const days = Math.max(1, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1);
    return {
      from,
      to,
      days,
      previous: { from: addDays(from, -days), to: addDays(from, -1) },
      preset: "custom",
      timezone: "UTC",
    };
  }
  const known = RANGE_PRESETS.find((p) => p.id === preset);
  const days = known?.days ?? 30;
  const to = today;
  const from = addDays(to, -(days - 1));
  return {
    from,
    to,
    days,
    previous: { from: addDays(from, -days), to: addDays(from, -1) },
    preset: known?.id ?? "30d",
    timezone: "UTC",
  };
}

/** Every UTC day in the range, oldest first, for zero-filled charts. */
export function daySeries(range: Pick<DateRange, "from" | "to">): string[] {
  const out: string[] = [];
  let day = range.from;
  for (let guard = 0; guard <= MAX_RANGE_DAYS; guard += 1) {
    out.push(day);
    if (day >= range.to) break;
    day = addDays(day, 1);
  }
  return out;
}

/** Percentage change, or null when there is no previous value to compare against. */
export function change(current: number, previous: number): number | null {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function formatChange(value: number | null): string {
  if (value === null) return "No prior data";
  if (value === 0) return "No change";
  return `${value > 0 ? "+" : ""}${value.toLocaleString()}%`;
}

/** Whole days between two instants, used for "time to first booking". */
export function daysBetween(from: Date | string, to: Date | string): number {
  const a = typeof from === "string" ? Date.parse(from) : from.getTime();
  const b = typeof to === "string" ? Date.parse(to) : to.getTime();
  return Math.max(0, Math.round((b - a) / DAY));
}
