import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import ts from "typescript";

/**
 * /l/{slug} must redirect reliably, validate destinations, and never let a
 * tracking failure take a link down. The route is rendered with a stubbed
 * NextResponse and a stubbed link store.
 */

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

class MockResponse {
  constructor(body, init = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    const headers = new Map(Object.entries(init.headers ?? {}));
    this.headers = { set: (key, value) => headers.set(key, value), get: (key) => headers.get(key) };
    this.headersMap = headers;
    this.cookie = null;
    this.cookies = { set: (name, value, options) => (this.cookie = { name, value, options }) };
  }
  static redirect(url, status = 302) {
    const response = new MockResponse(null, { status });
    response.location = url.toString();
    return response;
  }
}

const link = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "spring",
  name: "Spring",
  destination: "https://gozenvio.com/pricing",
  source: "newsletter",
  medium: "email",
  campaign: "spring",
  enabled: true,
  expires_at: null,
};

let links = { spring: link };
let clicks = [];
let throwOnRecord = false;

const route = loadTs(path.resolve("src/app/l/[slug]/route.ts"), {
  "next/server": { NextResponse: MockResponse },
  "@/lib/booking-protection": { allowRequest: async () => true, clientIp: () => "1.2.3.4" },
  "@/lib/analytics/http": { countryFor: () => "GB", VISITOR_COOKIE: "zv_vid", VISITOR_PATTERN: /^[A-Za-z0-9_-]{8,64}$/ },
  "@/lib/analytics/links": {
    resolveLink: async (slug) => links[slug] ?? null,
    recordLinkClick: async (...args) => {
      if (throwOnRecord) throw new Error("analytics down");
      clicks.push(args);
    },
  },
});

function request(pathname = "/l/spring?utm_source=news") {
  const url = new URL(`https://gozenvio.com${pathname}`);
  return {
    nextUrl: url,
    headers: { get: (name) => (name === "user-agent" ? "Mozilla/5.0 Chrome/120" : name === "referer" ? "https://linkedin.com/" : null) },
    cookies: { get: () => undefined },
  };
}

async function visit(slug, pathname) {
  clicks = [];
  const response = await route.GET(request(pathname ?? `/l/${slug}?utm_source=news`), { params: Promise.resolve({ slug }) });
  return response;
}

test("a valid link redirects to its destination with campaign parameters preserved", async () => {
  links = { spring: link };
  const response = await visit("spring");
  assert.equal(response.status, 302);
  assert.ok(response.location.startsWith("https://gozenvio.com/pricing"), response.location);
  assert.match(response.location, /utm_source=news/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0][0].slug, "spring");
});

test("the first visit sets a first-party visitor cookie and records its id", async () => {
  links = { spring: link };
  const response = await visit("spring");
  assert.equal(response.cookie.name, "zv_vid");
  assert.match(response.cookie.value, /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(response.cookie.options.httpOnly, false);
  assert.equal(clicks[0][1], response.cookie.value);
});

test("disabled or unknown links return 404 and never redirect", async () => {
  links = { spring: link };
  assert.equal((await visit("retired")).status, 404);
  links = {};
  assert.equal((await visit("spring")).status, 404);
  assert.equal(clicks.length, 0);
});

test("invalid slugs are rejected before any lookup", async () => {
  links = { spring: link };
  assert.equal((await visit("Bad Slug!")).status, 404);
  assert.equal((await visit("a")).status, 404);
  assert.equal(clicks.length, 0);
});

test("a tracking failure still redirects", async () => {
  links = { spring: link };
  throwOnRecord = true;
  try {
    const response = await visit("spring");
    assert.equal(response.status, 302);
    assert.ok(response.location.startsWith("https://gozenvio.com/pricing"));
  } finally {
    throwOnRecord = false;
  }
});

test("internal destinations resolve against the site origin", async () => {
  links = { spring: { ...link, destination: "/pricing" } };
  const response = await visit("spring");
  assert.equal(response.location, "https://gozenvio.com/pricing?utm_source=news");
});
