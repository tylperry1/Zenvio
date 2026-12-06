/**
 * Seasonal branding resolver.
 *
 * Pure date/priority logic: given the stored configuration and "now", decide
 * which Zenvio theme the whole product should display. It is deliberately free
 * of database and React imports so the scheduler can be tested directly, and
 * so the same answer is produced by the server render, the manifest and the
 * admin console.
 *
 * Nothing here invents artwork: a theme only selects an asset family and the
 * decorations that were drawn around the original logo.
 */

export type BrandMode = "scheduled" | "manual" | "off";

export type ThemeKind = "builtin" | "custom";

/** Movable holidays are computed, never stored as a fixed date. */
export type ScheduleRule = "thanksgiving" | "easter" | "easter-14" | "easter+1";

export type SeasonalTheme = {
  slug: string;
  label: string;
  description: string;
  kind: ThemeKind;
  enabled: boolean;
  priority: number;
  accent: string;
  startsOn: string | null;
  endsOn: string | null;
  /** Optional one-off absolute window; takes precedence over the annual dates. */
  startsAt: string | null;
  endsAt: string | null;
  startTime: string | null;
  endTime: string | null;
  startsOnRule: ScheduleRule | null;
  endsOnRule: ScheduleRule | null;
  version: number;
};

export type BrandingState = {
  mode: BrandMode;
  manualTheme: string | null;
  manualExpiresAt: string | null;
  timezone: string;
  themes: SeasonalTheme[];
  updatedAt: string | null;
};

export type Resolution = {
  theme: SeasonalTheme | null;
  reason: "manual" | "manual-expired" | "schedule" | "default";
  /** Themes that were also eligible when several overlapped. */
  candidates: string[];
  /** Human-readable explanation of why another eligible theme lost. */
  conflict: string | null;
};

const MONTH_DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const RULES: ScheduleRule[] = ["thanksgiving", "easter", "easter-14", "easter+1"];

export const DEFAULT_TIMEZONE = "America/New_York";

/** The seeded themes; also the fallback when the database is unreachable. */
export const BUILTIN_THEMES: SeasonalTheme[] = [
  theme("newyear", "New Year's", "Fireworks, gold accents and scattered confetti.", 95, "12-27", "01-05"),
  theme("christmas", "Christmas", "A Santa hat, snowflakes and a soft snowline.", 90, "12-01", "12-26"),
  theme("valentines", "Valentine's Day", "Hearts and a blush ribbon beside the mark.", 85, "02-01", "02-14"),
  theme("halloween", "Halloween", "A pumpkin, a web corner and small bats.", 80, "10-15", "10-31"),
  theme("thanksgiving", "Thanksgiving", "Amber leaves and a small harvest cluster.", 75, "11-01", null, "thanksgiving"),
  theme("independence", "Independence Day", "Stars and a red, white and blue ribbon.", 70, "07-01", "07-05"),
  theme("easter", "Easter", "Blossom, leaf sprig and pastel eggs.", 60, null, null, "easter+1", "easter-14"),
  theme("summer", "Summer", "Sun rays and two pale-blue waves.", 20, "06-01", "08-31"),
  theme("spring", "Spring", "Fresh flowers and grass along the edge.", 15, "03-01", "05-31"),
  theme("autumn", "Fall / Autumn", "Warm autumn leaves at the corners.", 10, "09-01", "10-31"),
];

function theme(
  slug: string,
  label: string,
  description: string,
  priority: number,
  startsOn: string | null,
  endsOn: string | null,
  endsOnRule: ScheduleRule | null = null,
  startsOnRule: ScheduleRule | null = null,
): SeasonalTheme {
  return {
    slug,
    label,
    description,
    kind: "builtin",
    enabled: true,
    priority,
    accent: "#365cff",
    startsOn,
    endsOn,
    startsAt: null,
    endsAt: null,
    startTime: null,
    endTime: null,
    startsOnRule,
    endsOnRule,
    version: 1,
  };
}

export const DEFAULT_STATE: BrandingState = {
  mode: "off",
  manualTheme: null,
  manualExpiresAt: null,
  timezone: DEFAULT_TIMEZONE,
  themes: BUILTIN_THEMES,
  updatedAt: null,
};

export function validTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function validMonthDay(value: string | null | undefined): value is string {
  return typeof value === "string" && MONTH_DAY.test(value);
}

export function validClock(value: string | null | undefined): value is string {
  return typeof value === "string" && CLOCK.test(value);
}

export function validScheduleRule(value: string | null | undefined): value is ScheduleRule {
  return typeof value === "string" && (RULES as string[]).includes(value);
}

type LocalClock = { year: number; monthDay: string; minutes: number };

/** Local calendar year, MM-DD and minutes-since-midnight in a named zone. */
export function localClock(now: Date, timezone: string): LocalClock {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: validTimezone(timezone) ? timezone : "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
  }
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = Number(get("hour")) % 24;
  return {
    year: Number(get("year")) || now.getUTCFullYear(),
    monthDay: `${get("month")}-${get("day")}`,
    minutes: hour * 60 + Number(get("minute") || 0),
  };
}

/** Anonymous Gregorian computus, returned as MM-DD. */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** US Thanksgiving: fourth Thursday of November. */
export function thanksgivingDay(year: number): string {
  const first = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const offset = (4 - first + 7) % 7;
  return `11-${String(1 + offset + 21).padStart(2, "0")}`;
}

export function ruleMonthDay(rule: ScheduleRule, year: number): string {
  if (rule === "thanksgiving") return thanksgivingDay(year);
  const easter = easterSunday(year);
  if (rule === "easter") return easter;
  const [month, day] = easter.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + (rule === "easter-14" ? -14 : 1));
  return `${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export type Window = { start: string; end: string };

export function annualWindow(theme: SeasonalTheme, year: number): Window | null {
  const start = theme.startsOnRule ? ruleMonthDay(theme.startsOnRule, year) : theme.startsOn;
  const end = theme.endsOnRule ? ruleMonthDay(theme.endsOnRule, year) : theme.endsOn;
  if (!validMonthDay(start) || !validMonthDay(end)) return null;
  return { start, end };
}

export function windowLabel(theme: SeasonalTheme, year = new Date().getUTCFullYear()): string {
  if (theme.startsAt && theme.endsAt) {
    const start = new Date(theme.startsAt);
    const end = new Date(theme.endsAt);
    if (!Number.isNaN(start.valueOf()) && !Number.isNaN(end.valueOf())) {
      const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
      return `${fmt.format(start)} – ${fmt.format(end)} (one-off)`;
    }
  }
  const window = annualWindow(theme, year);
  if (!window) return "No schedule";
  return `${window.start} – ${window.end}`;
}

function parseClock(value: string | null): number | null {
  if (!validClock(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function inAnnualWindow(monthDay: string, window: Window): boolean {
  if (window.start <= window.end) return monthDay >= window.start && monthDay <= window.end;
  return monthDay >= window.start || monthDay <= window.end;
}

/** Is this theme active at the supplied instant? */
export function themeActive(theme: SeasonalTheme, now: Date, timezone: string): boolean {
  if (!theme.enabled) return false;
  if (theme.startsAt || theme.endsAt) {
    const start = theme.startsAt ? Date.parse(theme.startsAt) : Number.NEGATIVE_INFINITY;
    const end = theme.endsAt ? Date.parse(theme.endsAt) : Number.POSITIVE_INFINITY;
    if (Number.isNaN(start) || Number.isNaN(end)) return false;
    return now.getTime() >= start && now.getTime() <= end;
  }
  const clock = localClock(now, timezone);
  const window = annualWindow(theme, clock.year);
  if (!window || !inAnnualWindow(clock.monthDay, window)) return false;
  if (clock.monthDay === window.start) {
    const startMinutes = parseClock(theme.startTime);
    if (startMinutes !== null && clock.minutes < startMinutes) return false;
  }
  if (clock.monthDay === window.end) {
    const endMinutes = parseClock(theme.endTime);
    if (endMinutes !== null && clock.minutes > endMinutes) return false;
  }
  return true;
}

function specificity(theme: SeasonalTheme, year: number): number {
  const window = annualWindow(theme, year);
  if (!window) return Number.MAX_SAFE_INTEGER;
  const [sm, sd] = window.start.split("-").map(Number);
  const [em, ed] = window.end.split("-").map(Number);
  const start = Date.UTC(2001, sm - 1, sd);
  let end = Date.UTC(2001, em - 1, ed);
  if (end < start) end += 366 * 86400000;
  return Math.round((end - start) / 86400000);
}

/**
 * Resolve the winning theme. Manual override wins while it is valid, then the
 * highest-priority eligible schedule. Ties break on the narrower window, then
 * the slug, so the answer is stable across renders and processes.
 */
export function resolveBranding(state: BrandingState, now = new Date()): Resolution {
  if (state.mode === "off") return { theme: null, reason: "default", candidates: [], conflict: null };

  if (state.mode === "manual") {
    const selected = state.themes.find((entry) => entry.slug === state.manualTheme);
    const expires = state.manualExpiresAt ? Date.parse(state.manualExpiresAt) : null;
    const expired = expires !== null && !Number.isNaN(expires) && now.getTime() > expires;
    if (selected && selected.enabled && !expired) {
      return { theme: selected, reason: "manual", candidates: [selected.slug], conflict: null };
    }
    // An expired or disabled override never blocks the calendar: fall through
    // to the schedule so a forgotten override does not freeze branding.
  }

  const eligible = state.themes.filter((entry) => themeActive(entry, now, state.timezone));
  if (eligible.length === 0) {
    return {
      theme: null,
      reason: state.mode === "manual" ? "manual-expired" : "default",
      candidates: [],
      conflict: null,
    };
  }

  const year = localClock(now, state.timezone).year;
  const ranked = [...eligible].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const sa = specificity(a, year);
    const sb = specificity(b, year);
    if (sa !== sb) return sa - sb;
    return a.slug.localeCompare(b.slug);
  });
  const winner = ranked[0];
  const losers = ranked.slice(1);
  return {
    theme: winner,
    reason: "schedule",
    candidates: ranked.map((entry) => entry.slug),
    conflict: losers.length
      ? `${winner.label} (priority ${winner.priority}) overrides ${losers
          .map((entry) => `${entry.label} (priority ${entry.priority})`)
          .join(", ")}.`
      : null,
  };
}

function zonedToUtc(local: { year: number; month: number; day: number; hour?: number; minute?: number }, timezone: string): Date {
  const { year, month, day, hour = 0, minute = 0 } = local;
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: validTimezone(timezone) ? timezone : "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date(guess));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const represented = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"));
  return new Date(guess - (represented - guess));
}

export type Upcoming = {
  at: string;
  themeSlug: string | null;
  label: string;
  reason: Resolution["reason"];
};

/**
 * The next instant the resolved theme changes, found by walking the calendar in
 * the configured zone. Used by the admin console ("next change") and by the
 * reconcile endpoint; correctness never depends on a visitor arriving.
 */
export function nextChange(state: BrandingState, now = new Date(), horizonDays = 400): Upcoming | null {
  const start = resolveBranding(state, now).theme?.slug ?? null;
  const probe = new Date(now.getTime());
  for (let day = 0; day <= horizonDays; day += 1) {
    const clock = localClock(probe, state.timezone);
    const [month, dayOfMonth] = clock.monthDay.split("-").map(Number);
    const candidates: Date[] = [zonedToUtc({ year: clock.year, month, day: dayOfMonth }, state.timezone)];
    for (const theme of state.themes) {
      for (const time of [theme.startTime, theme.endTime]) {
        if (!validClock(time)) continue;
        const [hour, minute] = time.split(":").map(Number);
        candidates.push(zonedToUtc({ year: clock.year, month, day: dayOfMonth, hour, minute }, state.timezone));
      }
    }
    for (const candidate of candidates.sort((a, b) => a.getTime() - b.getTime())) {
      if (candidate.getTime() <= now.getTime()) continue;
      const next = resolveBranding(state, candidate);
      if ((next.theme?.slug ?? null) !== start) {
        return {
          at: candidate.toISOString(),
          themeSlug: next.theme?.slug ?? null,
          label: next.theme?.label ?? "Default Zenvio",
          reason: next.reason,
        };
      }
    }
    probe.setUTCDate(probe.getUTCDate() + 1);
  }
  return null;
}

/** The next few scheduled changes, for the admin "upcoming" list. */
export function upcomingThemes(state: BrandingState, now = new Date(), limit = 4): Upcoming[] {
  const out: Upcoming[] = [];
  let cursor = new Date(now.getTime());
  for (let i = 0; i < limit; i += 1) {
    const change = nextChange(state, cursor, 400);
    if (!change) break;
    out.push(change);
    cursor = new Date(Date.parse(change.at) + 60_000);
  }
  return out;
}

/** Themes whose windows overlap right now, for the conflict indicator. */
export function activeConflicts(state: BrandingState, now = new Date()): string[] {
  const resolution = resolveBranding(state, now);
  return resolution.candidates.length > 1 ? resolution.candidates.slice(1) : [];
}
