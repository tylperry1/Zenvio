import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import ts from "typescript";

/** Loads a project TypeScript module with stubbed imports, like the console tests. */
function loadTs(filename, mocks = {}) {
  const mod = new Module(filename);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const normal = mod.require.bind(mod);
  mod.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : normal(id));
  mod._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );
  return mod.exports;
}

const noDb = { getPool: () => { throw new Error("database not available in unit tests"); } };
const schema = loadTs(path.resolve("src/lib/analytics/schema.ts"));
const range = loadTs(path.resolve("src/lib/analytics/range.ts"));
const reports = loadTs(path.resolve("src/lib/analytics/reports.ts"), {
  "@/lib/db": noDb,
  "./range": range,
  "./schema": schema,
});
const ingest = loadTs(path.resolve("src/lib/analytics/ingest.ts"), {
  "@/lib/db": noDb,
  "./range": range,
  "./schema": schema,
});
const links = loadTs(path.resolve("src/lib/analytics/links.ts"), {
  "@/lib/db": noDb,
  "./schema": schema,
  "./range": range,
});

const uuid = () => crypto.randomUUID();
const now = new Date("2026-12-06T12:00:00.000Z");
const event = (overrides = {}) => ({
  eventId: uuid(),
  name: "page_view",
  occurredAt: now.toISOString(),
  visitorId: "visitor_abcdef12",
  sessionId: "session_abcdef12",
  path: "/pricing",
  referrer: "https://www.google.com/",
  source: "google",
  medium: "organic",
  campaign: "winter",
  properties: { title: "Pricing" },
  ...overrides,
});

// ---------------------------------------------------------------------------
// Ingestion validation
// ---------------------------------------------------------------------------
test("a well-formed page view is accepted and normalised", () => {
  const result = schema.validateEvent(event(), now);
  assert.equal(result.ok, true);
  assert.equal(result.value.name, "page_view");
  assert.equal(result.value.path, "/pricing");
  assert.equal(result.value.source, "google");
  assert.equal(result.value.campaign, "winter");
  assert.deepEqual(result.value.properties, { title: "Pricing" });
});

test("unknown events, server-only events and malformed ids are rejected", () => {
  assert.deepEqual(schema.validateEvent(event({ name: "made_up" }), now), { ok: false, reason: "unknown_event" });
  assert.deepEqual(schema.validateEvent(event({ name: "registration_completed" }), now), {
    ok: false,
    reason: "server_only_event",
  });
  assert.deepEqual(schema.validateEvent(event({ eventId: "not-a-uuid" }), now), { ok: false, reason: "bad_event_id" });
  assert.deepEqual(schema.validateEvent(event({ occurredAt: "yesterday" }), now), { ok: false, reason: "bad_time" });
});

test("properties outside the event allowlist are rejected, not silently dropped", () => {
  const result = schema.validateEvent(event({ properties: { title: "Pricing", email: "a@b.com" } }), now);
  assert.deepEqual(result, { ok: false, reason: "bad_properties" });
});

test("events far outside the window are rejected so replay cannot distort a report", () => {
  const old = new Date(now.getTime() - 1000 * 60 * 60 * 72).toISOString();
  assert.deepEqual(schema.validateEvent(event({ occurredAt: old }), now), { ok: false, reason: "out_of_window" });
});

test("a batch keeps valid events, drops invalid ones and caps at twenty", () => {
  const batch = [event(), event({ name: "nope" }), event({ eventId: "x" })];
  const { accepted, rejected } = schema.validateBatch(batch, now);
  assert.equal(accepted.length, 1);
  assert.equal(rejected.length, 2);
  const big = schema.validateBatch(Array.from({ length: 25 }, () => event()), now);
  assert.equal(big.accepted.length, 20);
  assert.ok(big.rejected.includes("batch_too_large"));
});

// ---------------------------------------------------------------------------
// Bots, devices, attribution
// ---------------------------------------------------------------------------
test("crawlers and link-preview fetchers are detected", () => {
  for (const ua of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "LinkedInBot/1.0",
    "curl/8.4.0",
    "Mozilla/5.0 HeadlessChrome/120",
  ])
    assert.equal(schema.isBotUserAgent(ua), true, ua);
  assert.equal(schema.isBotUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120 Safari/537.36"), false);
});

test("user agents are classified into coarse device buckets only", () => {
  assert.equal(schema.classifyUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/605").device, "mobile");
  assert.equal(schema.classifyUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0) Safari/605").device, "tablet");
  const desktop = schema.classifyUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36");
  assert.deepEqual(desktop, { device: "desktop", browser: "chrome", os: "windows" });
});

test("UTM parameters are read from the URL and junk is ignored", () => {
  assert.deepEqual(schema.attributionFromSearch("?utm_source=Newsletter&utm_medium=email&utm_campaign=Spring%20Sale"), {
    source: "newsletter",
    medium: "email",
    campaign: "spring sale",
  });
  assert.deepEqual(schema.attributionFromSearch("?utm_source=bad source!!"), { source: null, medium: null, campaign: null });
});

test("the full referring URL is reduced to a host and own hosts are dropped", () => {
  assert.equal(schema.referrerHost("https://www.google.com/search?q=private", "gozenvio.com"), "www.google.com");
  assert.equal(schema.referrerHost("https://gozenvio.com/pricing", "gozenvio.com"), null);
  assert.equal(schema.referrerHost("https://someone.gozenvio.com/", "gozenvio.com"), null);
});

// ---------------------------------------------------------------------------
// Rollup dimensions
// ---------------------------------------------------------------------------
test("an event produces a total row plus only the dimensions it actually has", () => {
  const valid = schema.validateEvent(event(), now);
  const rows = ingest.dimensionsFor(valid.value, false);
  // Device, browser, OS and country come from the request at ingestion time, not
  // from client input, so a bare event contributes only these dimensions.
  assert.deepEqual(rows.map((row) => row.dimension).sort(), ["campaign", "landing", "medium", "page", "referrer", "source", "total"]);
  assert.ok(rows.every((row) => row.value !== "" || row.dimension === "total"), "no empty dimension values");
  const enriched = ingest.dimensionsFor({ ...valid.value, device: "mobile", browser: "chrome", os: "ios", country: "US" }, false);
  assert.deepEqual(enriched.map((row) => row.dimension).sort(), [
    "browser",
    "campaign",
    "country",
    "device",
    "landing",
    "medium",
    "os",
    "page",
    "referrer",
    "source",
    "total",
  ]);
});

test("channels reconcile to unique visitors with a direct remainder", () => {
  const visitors = [
    { source: "google", referrer: null, medium: null },
    { source: "newsletter", referrer: null, medium: "email" },
    { source: "meta", referrer: null, medium: "cpc" },
    { source: null, referrer: "linkedin.com", medium: null },
    { source: null, referrer: null, medium: null },
  ];
  const channels = reports.channelBreakdown(visitors, visitors.length);
  const byLabel = Object.fromEntries(channels.map((row) => [row.label, row.value]));
  assert.equal(byLabel["Organic search"], 1);
  assert.equal(byLabel["Email"], 1);
  assert.equal(byLabel["Paid campaigns"], 1);
  assert.equal(byLabel["Social"], 1);
  assert.equal(byLabel["Direct"], 1);
  assert.equal(channels.reduce((sum, row) => sum + row.value, 0), visitors.length);
});

// ---------------------------------------------------------------------------
// Date ranges
// ---------------------------------------------------------------------------
test("presets resolve to contiguous UTC windows and a matching previous window", () => {
  const seven = range.resolveRange({ preset: "7d" }, now);
  assert.equal(seven.to, "2026-12-06");
  assert.equal(seven.from, "2026-11-30");
  assert.equal(seven.days, 7);
  assert.equal(seven.previous.from, "2026-11-23");
  assert.equal(seven.previous.to, "2026-11-29");
  assert.equal(seven.timezone, "UTC");
});

test("custom ranges are honoured, future days clamped and long ranges capped", () => {
  const custom = range.resolveRange({ from: "2025-01-01", to: "2026-12-31" }, now);
  assert.equal(custom.preset, "custom");
  assert.equal(custom.to, "2026-12-06");
  assert.ok(custom.days <= range.MAX_RANGE_DAYS);
  assert.equal(range.resolveRange({ from: "not-a-day", to: "2026-12-01" }, now).preset, "30d");
});

test("the day series is zero-fill friendly and includes both endpoints", () => {
  const days = range.daySeries({ from: "2026-12-01", to: "2026-12-05" });
  assert.deepEqual(days, ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
});

test("percentage change never divides by zero", () => {
  assert.equal(range.change(10, 0), null);
  assert.equal(range.change(15, 10), 50);
  assert.equal(range.change(5, 10), -50);
  assert.equal(range.formatChange(null), "No prior data");
});

// ---------------------------------------------------------------------------
// Tracked links
// ---------------------------------------------------------------------------
test("destinations are restricted to https and internal paths", () => {
  assert.equal(links.checkDestination("https://gozenvio.com/pricing").ok, true);
  assert.equal(links.checkDestination("/pricing").ok, true);
  for (const bad of [
    "http://gozenvio.com",
    "javascript:alert(1)",
    "data:text/html,hi",
    "//evil.example",
    "/l/loop",
    "https://user:pass@example.com",
    "https://localhost/admin",
    "https://192.168.0.1/",
    "https://10.0.0.5/",
  ])
    assert.equal(links.checkDestination(bad).ok, false, bad);
});

test("custom aliases are validated and cannot shadow real routes", () => {
  assert.equal(links.checkSlug("spring-launch").ok, true);
  assert.equal(links.checkSlug("SPRING").value, "spring");
  for (const bad of ["admin", "l", "api", "a", "has space", "l-loop", "-lead"]) assert.equal(links.checkSlug(bad).ok, false, bad);
  assert.equal(links.suggestSlug("Spring Launch: Europe!"), "spring-launch-europe");
});

// ---------------------------------------------------------------------------
// Attribution isolation
// ---------------------------------------------------------------------------
test("visitor ids are opaque and bounded", () => {
  assert.equal(schema.validVisitorId("abcdefgh12"), "abcdefgh12");
  assert.equal(schema.validVisitorId("short"), null);
  assert.equal(schema.validVisitorId("<script>alert(1)</script>"), null);
});
