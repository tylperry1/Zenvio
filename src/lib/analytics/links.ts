import type { Pool, PoolClient } from "pg";
import { getPool } from "@/lib/db";
import { classifyUserAgent, isBotUserAgent, referrerHost } from "./schema";
import { utcDay } from "./range";

/**
 * Tracked links: creation validation, redirect resolution, click storage and
 * conversion attribution.
 *
 * A tracked link must never be the reason a booking link or Smart Card stops
 * working, so resolution returns the destination even when click recording
 * fails, and recording never throws.
 */

type Db = Pick<Pool, "query"> | Pick<PoolClient, "query">;

/** Slugs that would shadow a real route or look like an internal identifier. */
const RESERVED = new Set([
  "admin", "api", "app", "l", "link", "links", "go", "r", "s", "book", "c", "p",
  "sign", "sign-in", "sign-up", "pricing", "login", "logout", "support", "help",
  "terms", "privacy", "portal", "profile", "profiles", "purchase", "shop", "review",
  "cancel", "reschedule", "marketplace", "demo", "maintenance", "nfc", "qr",
]);

export type TrackedLink = {
  id: string;
  slug: string;
  name: string;
  destination: string;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  notes: string;
  enabled: boolean;
  expires_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type DestinationCheck = { ok: true; value: string } | { ok: false; reason: string };

/**
 * Only https destinations and same-site paths are accepted. Private networks,
 * credentials in the URL and non-web schemes are rejected so a link can never be
 * used as an open redirect to something malicious.
 */
export function checkDestination(input: unknown): DestinationCheck {
  if (typeof input !== "string") return { ok: false, reason: "Destination is required." };
  const value = input.trim();
  if (!value || value.length > 2048) return { ok: false, reason: "Destination is too long." };
  // Internal paths are allowed (e.g. /pricing) but never protocol-relative URLs.
  if (value.startsWith("/")) {
    if (value.startsWith("//") || value.startsWith("/l/")) return { ok: false, reason: "That destination is not allowed." };
    return { ok: true, value };
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: "Enter a full https URL or an internal path." };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "Only https destinations are allowed." };
  if (url.username || url.password) return { ok: false, reason: "Remove credentials from the destination." };
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(":")
  )
    return { ok: false, reason: "Private network destinations are not allowed." };
  return { ok: true, value: url.toString() };
}

export function checkSlug(input: unknown): { ok: true; value: string } | { ok: false; reason: string } {
  if (typeof input !== "string") return { ok: false, reason: "Slug is required." };
  const slug = input.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(slug))
    return { ok: false, reason: "Use 2–64 lowercase letters, numbers or dashes." };
  if (RESERVED.has(slug) || slug.startsWith("l-") || slug.startsWith("r-"))
    return { ok: false, reason: "That slug is reserved. Choose another." };
  return { ok: true, value: slug };
}

export function checkName(input: unknown): { ok: true; value: string } | { ok: false; reason: string } {
  if (typeof input !== "string" || !input.trim()) return { ok: false, reason: "Give the link a name." };
  return { ok: true, value: input.trim().slice(0, 80) };
}

/** Suggested slug from a name, for the create form's default. */
export function suggestSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/** The row a redirect may use: enabled and not expired. */
export async function resolveLink(slug: string, db: Db = getPool()): Promise<TrackedLink | null> {
  const { rows } = await db.query<TrackedLink>(
    `select id,slug,name,destination,source,medium,campaign,notes,enabled,expires_at::text,created_by,created_at::text,updated_at::text
       from private.tracked_links
      where slug=$1 and enabled and (expires_at is null or expires_at > now())`,
    [slug],
  );
  return rows[0] ?? null;
}

export async function listLinks(db: Db = getPool()): Promise<TrackedLink[]> {
  const { rows } = await db.query<TrackedLink>(
    `select id,slug,name,destination,source,medium,campaign,notes,enabled,expires_at::text,created_by,created_at::text,updated_at::text
       from private.tracked_links order by created_at desc limit 500`,
  );
  return rows;
}

export type LinkInput = {
  slug: string;
  name: string;
  destination: string;
  source?: string | null;
  medium?: string | null;
  campaign?: string | null;
  notes?: string | null;
  expiresAt?: Date | null;
};

export async function createLink(input: LinkInput, actorId: string, db: Db = getPool()): Promise<TrackedLink> {
  const { rows } = await db.query<TrackedLink>(
    `insert into private.tracked_links(slug,name,destination,source,medium,campaign,notes,expires_at,created_by)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9)
     returning id,slug,name,destination,source,medium,campaign,notes,enabled,expires_at::text,created_by,created_at::text,updated_at::text`,
    [input.slug, input.name, input.destination, input.source ?? null, input.medium ?? null, input.campaign ?? null, input.notes ?? "", input.expiresAt ?? null, actorId],
  );
  await audit(db, actorId, "analytics.link_created", { slug: input.slug, destination: input.destination });
  return rows[0];
}

/**
 * Updates a link and records the previous destination in the audit log, which
 * is what makes a silent destination swap detectable later.
 */
export async function updateLink(
  id: string,
  changes: Partial<Omit<LinkInput, "slug">> & { enabled?: boolean },
  actorId: string,
  db: Db = getPool(),
): Promise<TrackedLink | null> {
  const current = (
    await db.query<TrackedLink>("select * from private.tracked_links where id=$1", [id])
  ).rows[0];
  if (!current) return null;
  const { rows } = await db.query<TrackedLink>(
    `update private.tracked_links set
       name=coalesce($2,name), destination=coalesce($3,destination),
       source=coalesce($4,source), medium=coalesce($5,medium), campaign=coalesce($6,campaign),
       notes=coalesce($7,notes), enabled=coalesce($8,enabled), expires_at=$9, updated_at=now()
     where id=$1
     returning id,slug,name,destination,source,medium,campaign,notes,enabled,expires_at::text,created_by,created_at::text,updated_at::text`,
    [
      id,
      changes.name ?? null,
      changes.destination ?? null,
      changes.source ?? null,
      changes.medium ?? null,
      changes.campaign ?? null,
      changes.notes ?? null,
      changes.enabled ?? null,
      changes.expiresAt === undefined ? current.expires_at : changes.expiresAt,
    ],
  );
  if (changes.destination && changes.destination !== current.destination) {
    await audit(db, actorId, "analytics.link_destination_changed", {
      slug: current.slug,
      from: current.destination,
      to: changes.destination,
    });
  }
  if (changes.enabled !== undefined && changes.enabled !== current.enabled) {
    await audit(db, actorId, "analytics.link_" + (changes.enabled ? "enabled" : "disabled"), { slug: current.slug });
  }
  return rows[0] ?? null;
}

async function audit(db: Db, actorId: string, action: string, details: Record<string, unknown>) {
  await db.query("insert into private.admin_audit_log(actor_id,action,details) values($1,$2,$3)", [
    actorId,
    action,
    JSON.stringify(details),
  ]);
}

export type ClickMeta = { userAgent: string | null; country: string | null; referrer: string | null; ownHost: string | null; ip: string };

/**
 * Stores one click and the visitor's first/last touched link. Bot traffic is
 * stored but flagged, never silently dropped and never attributed.
 */
export async function recordLinkClick(
  link: TrackedLink,
  visitorId: string | null,
  sessionId: string | null,
  meta: ClickMeta,
  query: { source?: string | null; medium?: string | null; campaign?: string | null } = {},
  db: Db = getPool(),
): Promise<void> {
  try {
    const bot = isBotUserAgent(meta.userAgent);
    const device = classifyUserAgent(meta.userAgent);
    const referrer = referrerHost(meta.referrer, meta.ownHost);
    await db.query(
      `insert into private.tracked_link_clicks
         (link_id,visitor_id,session_id,referrer_host,source,medium,campaign,device,browser,os,country,destination,is_bot)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        link.id,
        visitorId,
        sessionId,
        referrer,
        query.source ?? link.source,
        query.medium ?? link.medium,
        query.campaign ?? link.campaign,
        device.device,
        device.browser,
        device.os,
        meta.country,
        link.destination,
        bot,
      ],
    );
    if (bot || !visitorId) return;
    await db.query(
      `insert into private.link_visitor_days(link_id,day,visitor_id) values($1,$2,$3)
       on conflict (link_id,day,visitor_id) do update set clicks = private.link_visitor_days.clicks + 1`,
      [link.id, utcDay(new Date()), visitorId],
    );
    await db.query(
      `insert into private.link_attribution(visitor_id,first_link_id,last_link_id,first_seen_at,last_click_at)
       values($1,$2,$2,now(),now())
       on conflict (visitor_id) do update set last_link_id=excluded.last_link_id, last_click_at=now()`,
      [visitorId, link.id],
    );
  } catch {
    /* a click log must never break the redirect */
  }
}

/**
 * Attributes a downstream conversion to the links this visitor arrived through.
 * Both first and last touch are stored; the unique key makes a repeated
 * registration or booking event a no-op rather than a double conversion.
 */
export async function attributeConversion(
  input: { eventName: string; visitorId: string | null; userId?: string | null; businessId?: string | null },
  db: Db = getPool(),
): Promise<void> {
  if (!input.visitorId) return;
  try {
    const { rows } = await db.query<{ first_link_id: string | null; last_link_id: string | null }>(
      "select first_link_id,last_link_id from private.link_attribution where visitor_id=$1",
      [input.visitorId],
    );
    const attribution = rows[0];
    if (!attribution) return;
    const subject = input.userId ?? input.businessId ?? input.visitorId;
    for (const [touch, linkId] of [
      ["first", attribution.first_link_id],
      ["last", attribution.last_link_id],
    ] as const) {
      if (!linkId) continue;
      await db.query(
        `insert into private.link_conversions(link_id,event_name,touch,subject_key,user_id,business_id)
         values($1,$2,$3,$4,$5,$6) on conflict do nothing`,
        [linkId, input.eventName, touch, subject, input.userId ?? null, input.businessId ?? null],
      );
    }
  } catch {
    /* attribution is advisory; never block the conversion itself */
  }
}
