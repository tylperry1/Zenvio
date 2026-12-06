/**
 * Seasonal branding storage.
 *
 * One configuration row, one theme table, and asset blobs for custom themes.
 * Reads are memoised for a few seconds because the root layout asks on every
 * request; writes invalidate the memo immediately so an administrator sees the
 * change on their next page load. Anything database-related degrades to the
 * default branding rather than breaking a page.
 */
import { getPool } from "@/lib/db";
import {
  BUILTIN_THEMES,
  DEFAULT_STATE,
  DEFAULT_TIMEZONE,
  resolveBranding,
  type BrandMode,
  type BrandingState,
  type ScheduleRule,
  type SeasonalTheme,
  type ThemeKind,
} from "./engine";

export type BrandingConfig = {
  mode: BrandMode;
  manualTheme: string | null;
  manualExpiresAt: string | null;
  timezone: string;
  updatedAt: string | null;
};

export type HistoryEntry = {
  id: string;
  theme: string;
  previous_theme: string | null;
  action: string;
  source: string | null;
  actor_id: string | null;
  detail: Record<string, unknown>;
  created_at: string;
};

const CACHE_MS = 8000;
let cache: { at: number; state: BrandingState } | null = null;

export function invalidateBrandingCache() {
  cache = null;
}

function rowToTheme(row: Record<string, unknown>): SeasonalTheme {
  return {
    slug: String(row.slug),
    label: String(row.label),
    description: String(row.description ?? ""),
    kind: (row.kind as ThemeKind) ?? "builtin",
    enabled: Boolean(row.enabled),
    priority: Number(row.priority ?? 50),
    accent: String(row.accent ?? "#365cff"),
    startsOn: (row.starts_on as string | null) ?? null,
    endsOn: (row.ends_on as string | null) ?? null,
    startsAt: row.one_off_starts_at ? new Date(String(row.one_off_starts_at)).toISOString() : null,
    endsAt: row.one_off_ends_at ? new Date(String(row.one_off_ends_at)).toISOString() : null,
    startTime: (row.start_time as string | null) ?? null,
    endTime: (row.end_time as string | null) ?? null,
    startsOnRule: (row.starts_on_rule as ScheduleRule | null) ?? null,
    endsOnRule: (row.ends_on_rule as ScheduleRule | null) ?? null,
    version: Number(row.version ?? 1),
  };
}

export type LoadedBranding = { state: BrandingState; config: BrandingConfig; source: "database" | "fallback" };

export async function loadBranding(): Promise<LoadedBranding> {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return { state: cache.state, config: configOf(cache.state), source: cache.state.updatedAt ? "database" : "fallback" };
  }
  const fallback: LoadedBranding = {
    state: DEFAULT_STATE,
    config: configOf(DEFAULT_STATE),
    source: "fallback",
  };
  try {
    const pool = getPool();
    const [settings, themes] = await Promise.all([
      pool.query(
        "select mode, manual_theme, manual_expires_at, timezone, updated_at from private.seasonal_branding where id=1",
      ),
      pool.query(
        `select slug, label, description, kind, enabled, priority, accent, starts_on, ends_on,
                one_off_starts_at, one_off_ends_at, start_time, end_time,
                starts_on_rule, ends_on_rule, version
           from private.seasonal_themes
          order by priority desc, label`,
      ),
    ]);
    const row = settings.rows[0];
    if (!row) return fallback;
    const state: BrandingState = {
      mode: (row.mode as BrandMode) ?? "off",
      manualTheme: row.manual_theme ?? null,
      manualExpiresAt: row.manual_expires_at ? new Date(row.manual_expires_at).toISOString() : null,
      timezone: row.timezone || DEFAULT_TIMEZONE,
      themes: themes.rows.length ? themes.rows.map(rowToTheme) : BUILTIN_THEMES,
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
    cache = { at: Date.now(), state };
    return { state, config: configOf(state), source: "database" };
  } catch {
    return fallback;
  }
}

/** The theme that should be showing right now, with the same fallbacks as pages. */
export async function activeTheme(now = new Date()): Promise<SeasonalTheme | null> {
  try {
    const { state } = await loadBranding();
    return resolveBranding(state, now).theme;
  } catch {
    return null;
  }
}

function configOf(state: BrandingState): BrandingConfig {
  return {
    mode: state.mode,
    manualTheme: state.manualTheme,
    manualExpiresAt: state.manualExpiresAt,
    timezone: state.timezone,
    updatedAt: state.updatedAt,
  };
}

export async function saveConfig(
  input: { mode: BrandMode; manualTheme: string | null; manualExpiresAt: string | null; timezone: string },
  actorId: string | null,
  previous?: { mode: BrandMode; manualTheme: string | null },
): Promise<BrandingConfig> {
  const pool = getPool();
  await pool.query(
    `insert into private.seasonal_branding(id, mode, manual_theme, manual_expires_at, timezone, updated_at)
     values(1,$1,$2,$3,$4,now())
     on conflict (id) do update set mode=excluded.mode, manual_theme=excluded.manual_theme,
       manual_expires_at=excluded.manual_expires_at, timezone=excluded.timezone, updated_at=now()`,
    [input.mode, input.manualTheme, input.manualExpiresAt, input.timezone],
  );
  await logHistory({
    theme: input.manualTheme ?? (input.mode === "off" ? "default" : "automatic"),
    previousTheme: previous?.manualTheme ?? previous?.mode ?? null,
    action: input.mode === "off" ? "restore_default" : input.mode === "manual" ? "manual_override" : "automatic",
    source: "admin",
    actorId,
    detail: { mode: input.mode, timezone: input.timezone, expiresAt: input.manualExpiresAt },
  });
  invalidateBrandingCache();
  return (await loadBranding()).config;
}

export type ThemeInput = {
  slug: string;
  label: string;
  description: string;
  enabled: boolean;
  priority: number;
  accent: string;
  startsOn: string | null;
  endsOn: string | null;
  startTime: string | null;
  endTime: string | null;
  startsOnRule: ScheduleRule | null;
  endsOnRule: ScheduleRule | null;
  startsAt: string | null;
  endsAt: string | null;
};

export async function upsertTheme(input: ThemeInput, actorId: string | null): Promise<void> {
  const pool = getPool();
  await pool.query(
    `insert into private.seasonal_themes
       (slug, label, icon_prefix, description, kind, enabled, priority, accent, starts_on, ends_on,
        start_time, end_time, starts_on_rule, ends_on_rule, one_off_starts_at, one_off_ends_at, version, updated_at)
     values($1,$2,$1,$3,'custom',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,1,now())
     on conflict (slug) do update set
       label=excluded.label, description=excluded.description, enabled=excluded.enabled,
       priority=excluded.priority, accent=excluded.accent, starts_on=excluded.starts_on,
       ends_on=excluded.ends_on, start_time=excluded.start_time, end_time=excluded.end_time,
       starts_on_rule=excluded.starts_on_rule, ends_on_rule=excluded.ends_on_rule,
       one_off_starts_at=excluded.one_off_starts_at, one_off_ends_at=excluded.one_off_ends_at,
       version=private.seasonal_themes.version+1, updated_at=now()`,
    [
      input.slug,
      input.label,
      input.description,
      input.enabled,
      input.priority,
      input.accent,
      input.startsOn,
      input.endsOn,
      input.startTime,
      input.endTime,
      input.startsOnRule,
      input.endsOnRule,
      input.startsAt,
      input.endsAt,
    ],
  );
  await logHistory({
    theme: input.slug,
    previousTheme: null,
    action: "theme_saved",
    source: "admin",
    actorId,
    detail: { priority: input.priority, enabled: input.enabled, window: [input.startsOn, input.endsOn] },
  });
  invalidateBrandingCache();
}

export async function deleteCustomTheme(slug: string, actorId: string | null): Promise<void> {
  const pool = getPool();
  const { rowCount } = await pool.query("delete from private.seasonal_themes where slug=$1 and kind='custom'", [slug]);
  if (!rowCount) throw new Error("Only custom themes can be deleted.");
  await logHistory({ theme: slug, previousTheme: null, action: "theme_deleted", source: "admin", actorId, detail: {} });
  invalidateBrandingCache();
}

export type StoredAsset = {
  theme_slug: string;
  kind: "icon_overlay" | "wordmark_overlay";
  content_type: string;
  width: number | null;
  height: number | null;
  version: number;
  data: Buffer;
};

export async function saveThemeAsset(
  input: { slug: string; kind: StoredAsset["kind"]; contentType: string; width: number; height: number; data: Buffer },
  actorId: string | null,
): Promise<number> {
  const pool = getPool();
  const { rows } = await pool.query(
    `insert into private.seasonal_theme_assets(theme_slug, kind, content_type, width, height, bytes, version, data, updated_at)
     values($1,$2,$3,$4,$5,$6,1,$7,now())
     on conflict (theme_slug, kind) do update set content_type=excluded.content_type, width=excluded.width,
       height=excluded.height, bytes=excluded.bytes, data=excluded.data,
       version=private.seasonal_theme_assets.version+1, updated_at=now()
     returning version`,
    [input.slug, input.kind, input.contentType, input.width, input.height, input.data.length, input.data],
  );
  await pool.query("update private.seasonal_themes set version=version+1, updated_at=now() where slug=$1", [input.slug]);
  await logHistory({
    theme: input.slug,
    previousTheme: null,
    action: "asset_uploaded",
    source: "admin",
    actorId,
    detail: { kind: input.kind, bytes: input.data.length, width: input.width, height: input.height },
  });
  invalidateBrandingCache();
  return Number(rows[0]?.version ?? 1);
}

export async function readThemeAsset(slug: string, kind: StoredAsset["kind"]): Promise<StoredAsset | null> {
  try {
    const { rows } = await getPool().query(
      "select theme_slug, kind, content_type, width, height, version, data from private.seasonal_theme_assets where theme_slug=$1 and kind=$2",
      [slug, kind],
    );
    return (rows[0] as StoredAsset | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function readThemeVersion(slug: string): Promise<number | null> {
  try {
    const { rows } = await getPool().query("select version from private.seasonal_themes where slug=$1", [slug]);
    return rows[0] ? Number(rows[0].version) : null;
  } catch {
    return null;
  }
}

export async function logHistory(entry: {
  theme: string;
  previousTheme: string | null;
  action: string;
  source: string;
  actorId: string | null;
  detail: Record<string, unknown>;
}): Promise<void> {
  try {
    await getPool().query(
      `insert into private.seasonal_branding_history(theme, previous_theme, action, source, actor_id, detail)
       values($1,$2,$3,$4,$5,$6)`,
      [entry.theme, entry.previousTheme, entry.action, entry.source, entry.actorId, JSON.stringify(entry.detail)],
    );
  } catch {
    // History is important but never worth failing a branding write for.
  }
}

export async function brandingHistory(limit = 40): Promise<HistoryEntry[]> {
  try {
    const { rows } = await getPool().query(
      `select id, theme, previous_theme, action, source, actor_id, detail, created_at
         from private.seasonal_branding_history order by created_at desc limit $1`,
      [Math.min(Math.max(limit, 1), 200)],
    );
    return rows as HistoryEntry[];
  } catch {
    return [];
  }
}
