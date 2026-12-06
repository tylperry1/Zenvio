import type { Pool, PoolClient } from "pg";
import { getPool } from "@/lib/db";
import {
  classifyUserAgent,
  eventCatalog,
  isBotUserAgent,
  referrerHost,
  type AnalyticsEventInput,
} from "./schema";
import { utcDay } from "./range";

/**
 * Event ingestion and daily rollups.
 *
 * Every write path here is best-effort: analytics must never break a booking, a
 * registration or a redirect, so the public entry points swallow their own
 * failures and report them as system events instead.
 */

type Db = Pick<Pool, "query"> | Pick<PoolClient, "query">;

export type RequestMeta = {
  userAgent: string | null;
  country: string | null;
  referrer: string | null;
  ownHost: string | null;
  userId?: string | null;
  businessId?: string | null;
};

const DIMENSIONS = ["source", "medium", "campaign", "referrer", "device", "browser", "os", "country"] as const;
const VISITOR_DIMENSIONS = new Set(["total", "page", "source", "device"]);

export type DimensionRow = { day: string; eventName: string; dimension: string; value: string; isBot: boolean; events: number };

/** The rollup rows one event contributes to. Empty values are never reported. */
export function dimensionsFor(event: AnalyticsEventInput, isBot: boolean): DimensionRow[] {
  const day = utcDay(event.occurredAt);
  const rows: DimensionRow[] = [{ day, eventName: event.name, dimension: "total", value: "", isBot, events: 1 }];
  const add = (dimension: string, value: string | null | undefined) => {
    if (value) rows.push({ day, eventName: event.name, dimension, value, isBot, events: 1 });
  };
  add("page", event.path);
  if (event.name === "page_view") add("landing", event.path);
  for (const dimension of DIMENSIONS) add(dimension, event[dimension as keyof AnalyticsEventInput] as string | null);
  return rows;
}

/**
 * Stores a validated client batch and its rollups in one transaction.
 * Duplicate event ids (a retried beacon) are ignored, so counts stay exact.
 */
export async function ingestClientBatch(events: AnalyticsEventInput[], meta: RequestMeta, db: Db = getPool()) {
  if (!events.length) return { stored: 0 };
  const bot = isBotUserAgent(meta.userAgent);
  const device = classifyUserAgent(meta.userAgent);
  const referrer = referrerHost(meta.referrer, meta.ownHost);
  const values: unknown[] = [];
  const tuples: string[] = [];
  for (const event of events) {
    const start = values.length;
    tuples.push(`($${start + 1},$${start + 2},$${start + 3},$${start + 4},$${start + 5},$${start + 6},$${start + 7},$${start + 8},$${start + 9},$${start + 10},$${start + 11},$${start + 12},$${start + 13},$${start + 14},$${start + 15},$${start + 16},$${start + 17},$${start + 18},$${start + 19})`);
    values.push(
      event.eventId,
      event.name,
      event.occurredAt,
      "client",
      event.visitorId,
      event.sessionId,
      meta.userId ?? null,
      meta.businessId ?? null,
      event.path,
      referrer,
      event.source,
      event.medium,
      event.campaign,
      device.device,
      device.browser,
      device.os,
      meta.country,
      JSON.stringify(event.properties ?? {}),
      bot,
    );
  }
  const client = "connect" in db ? await (db as Pool).connect() : null;
  const runner: Db = client ?? db;
  try {
    if (client) await client.query("begin");
    const inserted = await runner.query<{
    name: string;
    occurred_at: Date;
    visitor_id: string | null;
    session_id: string | null;
    path: string | null;
    source: string | null;
    medium: string | null;
    campaign: string | null;
    referrer_host: string | null;
    device: string | null;
    browser: string | null;
    os: string | null;
    country: string | null;
    is_bot: boolean;
  }>(
    `insert into private.analytics_events
       (event_id,name,occurred_at,source_kind,visitor_id,session_id,user_id,business_id,path,referrer_host,source,medium,campaign,device,browser,os,country,properties,is_bot)
     values ${tuples.join(",")}
     on conflict (event_id) do nothing
     returning name,occurred_at,visitor_id,session_id,path,source,medium,campaign,referrer_host,device,browser,os,country,is_bot`,
      values,
    );
    if (inserted.rows.length) {
      await writeRollups(
        inserted.rows.map((row) => ({
          name: row.name,
          occurredAt: row.occurred_at,
          visitorId: row.visitor_id,
          sessionId: row.session_id,
          path: row.path,
          source: row.source,
          medium: row.medium,
          campaign: row.campaign,
          referrer: row.referrer_host,
          device: row.device,
          browser: row.browser,
          os: row.os,
          country: row.country,
          isBot: row.is_bot,
        })),
        runner,
      );
    }
    if (client) await client.query("commit");
    return { stored: inserted.rows.length };
  } catch (error) {
    if (client) await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client?.release();
  }
}

type RollupInput = {
  name: string;
  occurredAt: Date;
  visitorId: string | null;
  sessionId: string | null;
  path: string | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  referrer: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  country: string | null;
  isBot: boolean;
};

/** Writes/updates the pre-aggregated daily dimensions and dedupe tables. */
export async function writeRollups(rows: RollupInput[], db: Db = getPool()) {
  const grouped = new Map<string, DimensionRow>();
  const visitors = new Map<string, { day: string; visitorId: string; eventName: string; dimension: string; value: string }>();
  const sessions = new Map<string, { day: string; sessionId: string }>();
  for (const row of rows) {
    for (const dimension of dimensionsFor({ ...row, eventId: "", properties: {} } as AnalyticsEventInput, row.isBot)) {
      const key = `${dimension.day}|${dimension.eventName}|${dimension.dimension}|${dimension.value}|${dimension.isBot}`;
      const existing = grouped.get(key);
      if (existing) existing.events += 1;
      else grouped.set(key, { ...dimension });
      if (!dimension.isBot && VISITOR_DIMENSIONS.has(dimension.dimension) && row.visitorId) {
        visitors.set(`${dimension.day}|${row.visitorId}|${dimension.eventName}|${dimension.dimension}|${dimension.value}`, {
          day: dimension.day,
          visitorId: row.visitorId,
          eventName: dimension.eventName,
          dimension: dimension.dimension,
          value: dimension.value,
        });
      }
    }
    // Sessions are a person-level count, so they are only recorded once per day.
    if (!row.isBot && row.sessionId && row.name === "page_view") {
      sessions.set(`${utcDay(row.occurredAt)}|${row.sessionId}`, { day: utcDay(row.occurredAt), sessionId: row.sessionId });
    }
  }
  const list = [...grouped.values()];
  if (list.length) {
    await db.query(
      `insert into private.analytics_daily(day,event_name,dimension,value,is_bot,events)
       select * from unnest($1::date[],$2::text[],$3::text[],$4::text[],$5::bool[],$6::int[])
       on conflict (day,event_name,dimension,value,is_bot)
       do update set events = private.analytics_daily.events + excluded.events`,
      [
        list.map((r) => r.day),
        list.map((r) => r.eventName),
        list.map((r) => r.dimension),
        list.map((r) => r.value),
        list.map((r) => r.isBot),
        list.map((r) => r.events),
      ],
    );
  }
  const visitorRows = [...visitors.entries()];
  if (visitorRows.length) {
    const newlySeen = await db.query<{ day: string; event_name: string; dimension: string; value: string }>(
      `insert into private.analytics_visitor_days(day,visitor_id,event_name,dimension,value)
       select * from unnest($1::date[],$2::text[],$3::text[],$4::text[],$5::text[])
       on conflict do nothing
       returning day::text,event_name,dimension,value`,
      [
        visitorRows.map(([, v]) => v.day),
        visitorRows.map(([, v]) => v.visitorId),
        visitorRows.map(([, v]) => v.eventName),
        visitorRows.map(([, v]) => v.dimension),
        visitorRows.map(([, v]) => v.value),
      ],
    );
    if (newlySeen.rows.length) {
      await db.query(
        `update private.analytics_daily d set visitors = d.visitors + v.added
           from (select day,event_name,dimension,value,count(*)::int added
                   from unnest($1::date[],$2::text[],$3::text[],$4::text[]) as t(day,event_name,dimension,value)
                  group by 1,2,3,4) v
          where d.day=v.day and d.event_name=v.event_name and d.dimension=v.dimension and d.value=v.value and d.is_bot=false`,
        [
          newlySeen.rows.map((r) => r.day),
          newlySeen.rows.map((r) => r.event_name),
          newlySeen.rows.map((r) => r.dimension),
          newlySeen.rows.map((r) => r.value),
        ],
      );
    }
  }
  const sessionRows = [...sessions.values()];
  if (sessionRows.length) {
    const fresh = await db.query<{ day: string }>(
      `insert into private.analytics_session_days(day,session_id)
       select * from unnest($1::date[],$2::text[])
       on conflict do nothing
       returning day::text`,
      [sessionRows.map((s) => s.day), sessionRows.map((s) => s.sessionId)],
    );
    if (fresh.rows.length) {
      const counts = new Map<string, number>();
      for (const row of fresh.rows) counts.set(row.day, (counts.get(row.day) ?? 0) + 1);
      await db.query(
        `update private.analytics_daily d set sessions = d.sessions + v.added
           from (select day,added from unnest($1::date[],$2::int[]) as t(day,added)) v
          where d.day=v.day and d.event_name='page_view' and d.dimension='total' and d.value='' and d.is_bot=false`,
        [[...counts.keys()], [...counts.values()]],
      );
    }
  }
}

/**
 * Records a trusted server-side event. Never throws: callers are business
 * workflows where analytics is strictly secondary.
 */
export async function recordServerEvent(input: {
  name: string;
  userId?: string | null;
  businessId?: string | null;
  occurredAt?: Date;
  properties?: Record<string, string | number | boolean>;
  db?: Db;
}): Promise<void> {
  const definition = eventCatalog[input.name];
  if (!definition || definition.kind === "client") return;
  try {
    const occurredAt = input.occurredAt ?? new Date();
    const properties = sanitizeProperties(definition.properties, input.properties ?? {});
    const db = input.db ?? getPool();
    await db.query(
      `insert into private.analytics_events(event_id,name,occurred_at,source_kind,user_id,business_id,properties)
       values(gen_random_uuid(),$1,$2,'server',$3,$4,$5)
       on conflict (event_id) do nothing`,
      [input.name, occurredAt, input.userId ?? null, input.businessId ?? null, JSON.stringify(properties)],
    );
    await writeRollups(
      [
        {
          name: input.name,
          occurredAt,
          visitorId: null,
          sessionId: null,
          path: null,
          source: null,
          medium: null,
          campaign: null,
          referrer: null,
          device: null,
          browser: null,
          os: null,
          country: null,
          isBot: false,
        },
      ],
      db,
    );
  } catch {
    /* analytics is best-effort by design */
  }
}

function sanitizeProperties(
  allowed: Record<string, "string" | "int" | "bool">,
  input: Record<string, unknown>,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(input)) {
    const type = allowed[key];
    if (!type) continue;
    if (type === "string" && typeof value === "string") out[key] = value.slice(0, 120);
    if (type === "int" && Number.isInteger(value)) out[key] = value as number;
    if (type === "bool" && typeof value === "boolean") out[key] = value;
  }
  return out;
}

/** Operational event for System Health; deduped by key when one is supplied. */
export async function recordSystemEvent(input: {
  kind: string;
  severity: "critical" | "high" | "medium" | "low";
  route?: string;
  statusCode?: number | null;
  durationMs?: number | null;
  detail?: Record<string, unknown>;
  dedupeKey?: string | null;
  db?: Db;
}): Promise<void> {
  try {
    const db = input.db ?? getPool();
    await db.query(
      `insert into private.system_events(kind,severity,route,status_code,duration_ms,detail,dedupe_key)
       values($1,$2,$3,$4,$5,$6,$7)
       on conflict (dedupe_key) do nothing`,
      [
        input.kind.slice(0, 60),
        input.severity,
        (input.route ?? "").slice(0, 200),
        input.statusCode ?? null,
        input.durationMs ?? null,
        JSON.stringify(input.detail ?? {}),
        input.dedupeKey ?? null,
      ],
    );
  } catch {
    /* never let diagnostics break a request */
  }
}
