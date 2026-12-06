/**
 * The analytics event catalog.
 *
 * Every event that may be stored is declared here with the exact properties it
 * is allowed to carry and their types. Ingestion rejects anything else, so a
 * compromised or buggy client cannot use the endpoint to write arbitrary data
 * into the platform, and no personal data can leak in through an unnoticed
 * property name.
 *
 * Pure module: no database or Node-only imports, so it can be unit tested and
 * reused by the browser tracker.
 */

export type PropertyType = "string" | "int" | "bool";

export type EventDefinition = {
  /** client = browser tracker, server = trusted server code, both = either. */
  kind: "client" | "server" | "both";
  /** Human label used in the console. */
  label: string;
  /** Category used by Live Activity and product reporting. */
  category:
    | "website"
    | "acquisition"
    | "conversion"
    | "scheduling"
    | "smart-cards"
    | "crm"
    | "calendar"
    | "communications"
    | "team"
    | "billing"
    | "system";
  /** Allowed property names and their types. Empty means no properties. */
  properties: Record<string, PropertyType>;
};

const str = "string" as const;
const int = "int" as const;
const bool = "bool" as const;

/** Names may never be arbitrary strings: only keys of this object are storable. */
export const eventCatalog: Record<string, EventDefinition> = {
  // ---- Website & marketing -------------------------------------------------
  page_view: {
    kind: "both",
    label: "Page view",
    category: "website",
    properties: { title: str, referrer: str },
  },
  cta_click: {
    kind: "client",
    label: "CTA click",
    category: "website",
    properties: { label: str, href: str },
  },
  pricing_view: {
    kind: "client",
    label: "Pricing page viewed",
    category: "conversion",
    properties: { period: str },
  },
  signup_start: {
    kind: "both",
    label: "Signup started",
    category: "conversion",
    properties: { plan: str },
  },
  login_view: {
    kind: "client",
    label: "Login page viewed",
    category: "website",
    properties: {},
  },
  booking_page_view: {
    kind: "client",
    label: "Booking page viewed",
    category: "conversion",
    properties: { host: str },
  },
  smart_card_view: {
    kind: "both",
    label: "Smart Card viewed",
    category: "smart-cards",
    properties: { slug: str },
  },
  outbound_click: {
    kind: "client",
    label: "Outbound link clicked",
    category: "website",
    properties: { host: str },
  },
  engagement: {
    kind: "client",
    label: "Engagement",
    category: "website",
    properties: { kind: str, depth: int },
  },

  // ---- Registration & onboarding ------------------------------------------
  registration_started: {
    kind: "both",
    label: "Registration started",
    category: "conversion",
    properties: { plan: str },
  },
  registration_completed: {
    kind: "server",
    label: "Registration completed",
    category: "conversion",
    properties: { plan: str },
  },
  email_verified: {
    kind: "server",
    label: "Email verified",
    category: "conversion",
    properties: {},
  },
  onboarding_completed: {
    kind: "server",
    label: "Onboarding completed",
    category: "conversion",
    properties: {},
  },

  // ---- Scheduling ----------------------------------------------------------
  booking_page_created: {
    kind: "server",
    label: "Booking page created",
    category: "scheduling",
    properties: {},
  },
  booking_page_published: {
    kind: "server",
    label: "Booking page published",
    category: "scheduling",
    properties: {},
  },
  appointment_created: {
    kind: "server",
    label: "Appointment created",
    category: "scheduling",
    properties: { kind: str, source: str },
  },
  appointment_rescheduled: {
    kind: "server",
    label: "Appointment rescheduled",
    category: "scheduling",
    properties: {},
  },
  appointment_canceled: {
    kind: "server",
    label: "Appointment canceled",
    category: "scheduling",
    properties: {},
  },
  appointment_completed: {
    kind: "server",
    label: "Appointment completed",
    category: "scheduling",
    properties: {},
  },

  // ---- Smart Cards ---------------------------------------------------------
  smart_card_created: {
    kind: "server",
    label: "Smart Card created",
    category: "smart-cards",
    properties: {},
  },
  smart_card_published: {
    kind: "server",
    label: "Smart Card published",
    category: "smart-cards",
    properties: {},
  },
  smart_card_shared: {
    kind: "both",
    label: "Smart Card shared",
    category: "smart-cards",
    properties: { channel: str },
  },
  smart_card_link_click: {
    kind: "client",
    label: "Smart Card link clicked",
    category: "smart-cards",
    properties: { link: str },
  },

  // ---- CRM -----------------------------------------------------------------
  customer_created: {
    kind: "server",
    label: "Customer created",
    category: "crm",
    properties: {},
  },
  customer_updated: {
    kind: "server",
    label: "Customer updated",
    category: "crm",
    properties: {},
  },
  customer_searched: {
    kind: "server",
    label: "Customer searched",
    category: "crm",
    properties: {},
  },
  customer_accessed: {
    kind: "server",
    label: "Customer record opened",
    category: "crm",
    properties: {},
  },

  // ---- Calendar ------------------------------------------------------------
  calendar_connected: {
    kind: "server",
    label: "Calendar connected",
    category: "calendar",
    properties: { provider: str },
  },
  calendar_synced: {
    kind: "server",
    label: "Calendar synchronized",
    category: "calendar",
    properties: { provider: str, events: int },
  },
  calendar_sync_failed: {
    kind: "server",
    label: "Calendar sync failed",
    category: "calendar",
    properties: { provider: str },
  },

  // ---- Communications ------------------------------------------------------
  email_queued: {
    kind: "server",
    label: "Email queued",
    category: "communications",
    properties: { kind: str },
  },
  email_accepted: {
    kind: "server",
    label: "Email accepted by provider",
    category: "communications",
    properties: { kind: str },
  },
  email_delivered: {
    kind: "server",
    label: "Email delivery confirmed",
    category: "communications",
    properties: { kind: str },
  },
  email_failed: {
    kind: "server",
    label: "Email failed",
    category: "communications",
    properties: { kind: str, code: str },
  },
  sms_queued: {
    kind: "server",
    label: "SMS queued",
    category: "communications",
    properties: { kind: str },
  },
  sms_accepted: {
    kind: "server",
    label: "SMS accepted",
    category: "communications",
    properties: { kind: str },
  },
  sms_delivered: {
    kind: "server",
    label: "SMS delivery confirmed",
    category: "communications",
    properties: { kind: str },
  },
  sms_failed: {
    kind: "server",
    label: "SMS failed",
    category: "communications",
    properties: { kind: str, code: str },
  },

  // ---- Team ----------------------------------------------------------------
  team_invited: {
    kind: "server",
    label: "Team member invited",
    category: "team",
    properties: {},
  },
  team_invitation_accepted: {
    kind: "server",
    label: "Invitation accepted",
    category: "team",
    properties: {},
  },
  seat_utilized: {
    kind: "server",
    label: "Seat utilized",
    category: "team",
    properties: { seats: int },
  },

  // ---- Billing -------------------------------------------------------------
  subscription_activated: {
    kind: "server",
    label: "Subscription activated",
    category: "billing",
    properties: { plan: str, interval: str },
  },
  subscription_canceled: {
    kind: "server",
    label: "Subscription canceled",
    category: "billing",
    properties: { plan: str },
  },
  subscription_upgraded: {
    kind: "server",
    label: "Subscription upgraded",
    category: "billing",
    properties: { from: str, to: str },
  },
  subscription_downgraded: {
    kind: "server",
    label: "Subscription downgraded",
    category: "billing",
    properties: { from: str, to: str },
  },
  payment_failed: {
    kind: "server",
    label: "Payment failed",
    category: "billing",
    properties: { plan: str },
  },
  invoice_paid: {
    kind: "server",
    label: "Invoice paid",
    category: "billing",
    properties: { amount_cents: int, currency: str },
  },

  // ---- System --------------------------------------------------------------
  webhook_failed: {
    kind: "server",
    label: "Webhook failed",
    category: "system",
    properties: { provider: str, status: int },
  },
  job_failed: {
    kind: "server",
    label: "Background job failed",
    category: "system",
    properties: { job: str },
  },
};

export type EventName = string;

/** Events that count as an anonymous website page view, for rollups. */
export const PAGE_VIEW_EVENTS = new Set(["page_view", "booking_page_view", "smart_card_view"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{8,64}$/;
const PATH = /^\/[A-Za-z0-9\-._~!$&'()*+,;=:@%/?]*$/;

export type AnalyticsEventInput = {
  eventId: string;
  name: string;
  occurredAt: Date;
  visitorId: string | null;
  sessionId: string | null;
  path: string | null;
  referrer: string | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  properties: Record<string, string | number | boolean>;
};

export type ValidationResult =
  | { ok: true; value: AnalyticsEventInput }
  | { ok: false; reason: string };

const MAX_PROPERTY_STRING = 120;

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  // Strip control characters and collapse whitespace so stored text stays reportable.
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned ? cleaned.slice(0, max) : null;
}

function cleanToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim().toLowerCase().replace(/\s+/g, "-").slice(0, 40);
  return /^[a-z0-9][a-z0-9_.-]{0,39}$/.test(token) ? token : null;
}

function validProperties(definition: EventDefinition, input: unknown): Record<string, string | number | boolean> | null {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(raw)) {
    const type = definition.properties[key];
    if (!type) return null; // property not on the allowlist
    if (type === "string") {
      const text = cleanText(value, MAX_PROPERTY_STRING);
      if (text === null) return null;
      out[key] = text;
    } else if (type === "int") {
      const n = typeof value === "number" ? value : Number(value);
      if (!Number.isInteger(n) || Math.abs(n) > 1_000_000_000) return null;
      out[key] = n;
    } else {
      if (typeof value !== "boolean") return null;
      out[key] = value;
    }
  }
  return out;
}

/** Customer-supplied visitor id: opaque, random, never derived from a device. */
export function validVisitorId(value: unknown): string | null {
  return typeof value === "string" && TOKEN.test(value) ? value : null;
}

/**
 * Validates one client-reported event. Returns a reason instead of throwing so
 * the collector can count rejections without ever failing the caller.
 */
export function validateEvent(raw: unknown, now = new Date()): ValidationResult {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!input) return { ok: false, reason: "not_an_object" };
  const name = typeof input.name === "string" ? input.name : "";
  const definition = eventCatalog[name];
  if (!definition) return { ok: false, reason: "unknown_event" };
  if (definition.kind === "server") return { ok: false, reason: "server_only_event" };
  const eventId = typeof input.eventId === "string" ? input.eventId : "";
  if (!UUID.test(eventId)) return { ok: false, reason: "bad_event_id" };
  const occurredAt =
    input.occurredAt instanceof Date
      ? input.occurredAt
      : typeof input.occurredAt === "string"
        ? new Date(input.occurredAt)
        : null;
  if (!occurredAt || Number.isNaN(occurredAt.getTime())) return { ok: false, reason: "bad_time" };
  // Reject events too far in the past or future: a clock-skewed or replayed
  // beacon must not distort a report window.
  const skew = Math.abs(now.getTime() - occurredAt.getTime());
  if (skew > 1000 * 60 * 60 * 24 * 2) return { ok: false, reason: "out_of_window" };
  const path = typeof input.path === "string" && PATH.test(input.path) ? input.path.slice(0, 300) : null;
  const properties = validProperties(definition, input.properties);
  if (properties === null) return { ok: false, reason: "bad_properties" };
  return {
    ok: true,
    value: {
      eventId,
      name,
      occurredAt,
      visitorId: validVisitorId(input.visitorId),
      sessionId: validVisitorId(input.sessionId),
      path,
      referrer: typeof input.referrer === "string" && input.referrer.length <= 2048 ? input.referrer : null,
      source: cleanToken(input.source),
      medium: cleanToken(input.medium),
      campaign: cleanText(input.campaign, 80)?.toLowerCase() ?? null,
      properties,
    },
  };
}

/** Validates a whole batch; invalid entries are dropped individually. */
export function validateBatch(raw: unknown, now = new Date()) {
  const list = Array.isArray(raw) ? raw : [];
  const accepted: AnalyticsEventInput[] = [];
  const rejected: string[] = [];
  for (const item of list.slice(0, 20)) {
    const result = validateEvent(item, now);
    if (result.ok) accepted.push(result.value);
    else rejected.push(result.reason);
  }
  if (list.length > 20) rejected.push("batch_too_large");
  return { accepted, rejected };
}

// ---------------------------------------------------------------------------
// User agent classification (no fingerprinting: only the coarse buckets below)
// ---------------------------------------------------------------------------
const BOTS = [
  /bot\b/i,
  /crawler/i,
  /spider/i,
  /slurp/i,
  /facebookexternalhit/i,
  /facebookcatalog/i,
  /linkedinbot/i,
  /twitterbot/i,
  /whatsapp/i,
  /telegrambot/i,
  /discordbot/i,
  /slackbot/i,
  /embedly/i,
  /quora link preview/i,
  /pinterest\/0/i,
  /vkshare/i,
  /applebot/i,
  /googlebot/i,
  /bingpreview/i,
  /headlesschrome/i,
  /python-requests/i,
  /curl\//i,
  /wget\//i,
  /axios\//i,
  /node-fetch/i,
  /go-http-client/i,
  /okhttp/i,
  /phantomjs/i,
  /lighthouse/i,
  /pagespeed/i,
  /preview/i,
];

/** True for crawlers, link-preview fetchers and obvious automation. */
export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent || userAgent.trim().length < 8) return true;
  return BOTS.some((pattern) => pattern.test(userAgent));
}

export type DeviceInfo = { device: "desktop" | "tablet" | "mobile" | "unknown"; browser: string; os: string };

export function classifyUserAgent(userAgent: string | null | undefined): DeviceInfo {
  const ua = userAgent || "";
  const device: DeviceInfo["device"] = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)
    ? "tablet"
    : /Mobi|iPhone|iPod|Android|Windows Phone|BlackBerry/i.test(ua)
      ? "mobile"
      : ua
        ? "desktop"
        : "unknown";
  const browser = /Edg\//i.test(ua)
    ? "edge"
    : /OPR\/|Opera/i.test(ua)
      ? "opera"
      : /SamsungBrowser/i.test(ua)
        ? "samsung"
        : /Firefox\//i.test(ua)
          ? "firefox"
          : /Chrome\/|CriOS/i.test(ua)
            ? "chrome"
            : /Safari\//i.test(ua)
              ? "safari"
              : "other";
  const os = /Windows NT/i.test(ua)
    ? "windows"
    : /iPhone|iPad|iPod/i.test(ua)
      ? "ios"
      : /Mac OS X/i.test(ua)
        ? "macos"
        : /Android/i.test(ua)
          ? "android"
          : /Linux/i.test(ua)
            ? "linux"
            : "other";
  return { device, browser, os };
}

/** Ad-traffic parameters are read from the URL, never guessed from the referrer. */
export function attributionFromSearch(search: string): { source: string | null; medium: string | null; campaign: string | null } {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const clean = (key: string, max = 40) => cleanToken(params.get(key))?.slice(0, max) ?? null;
  return {
    source: clean("utm_source") ?? clean("source"),
    medium: clean("utm_medium") ?? clean("medium"),
    campaign: (cleanText(params.get("utm_campaign"), 80)?.toLowerCase() ?? null),
  };
}

/** Referrer host only — full URLs can carry personal data in query strings. */
export function referrerHost(referrer: string | null | undefined, ownHost: string | null | undefined): string | null {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.toLowerCase();
    if (!host || host === ownHost?.toLowerCase() || host.endsWith(".gozenvio.com") || host === "gozenvio.com") return null;
    return host.slice(0, 255);
  } catch {
    return null;
  }
}
