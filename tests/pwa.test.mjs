import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = fs.readFileSync("public/sw.js", "utf8");

// Load the worker with a fake ServiceWorkerGlobalScope and capture its fetch handler.
function worker() {
  const handlers = {};
  const cached = [];
  const self = {
    location: new URL("https://gozenvio.com/"),
    addEventListener: (type, fn) => (handlers[type] = fn),
    skipWaiting() {},
    clients: { claim() {} },
  };
  const caches = {
    open: async () => ({ addAll: async () => {}, put: async (req) => cached.push(new URL(req.url).pathname) }),
    match: async () => undefined,
    keys: async () => [],
  };
  const fetch = async () => ({ ok: true, type: "basic", clone() { return this; } });
  vm.runInNewContext(source, { self, caches, fetch, URL, Promise });
  return { handlers, cached };
}
async function dispatch(w, url, mode = "cors", method = "GET", headers = {}) {
  let responded = null;
  w.handlers.fetch({
    request: {
      url,
      mode,
      method,
      headers: { get: (name) => headers[name.toLowerCase()] },
    },
    respondWith: (p) => (responded = p),
  });
  if (responded) await responded;
  await new Promise((r) => setTimeout(r, 0));
  return responded !== null;
}

test("private data and pages are never cached by the service worker", async () => {
  const w = worker();
  for (const path of ["/api/workspace", "/api/clients", "/api/envelopes/1/pdf", "/api/payments", "/portal/abc", "/sign/envelope"]) {
    const handled = await dispatch(w, "https://gozenvio.com" + path);
    assert.equal(handled, false, `${path} must pass through untouched`);
  }
  await dispatch(w, "https://gozenvio.com/app/clients", "navigate");
  assert.deepEqual(w.cached, []);
});

test("only hashed build assets and brand images are cached", async () => {
  const w = worker();
  await dispatch(w, "https://gozenvio.com/_next/static/chunks/main-abc.js");
  await dispatch(w, "https://gozenvio.com/brand/icon-192.png");
  await dispatch(w, "https://evil.example/_next/static/x.js");
  assert.deepEqual(w.cached, ["/_next/static/chunks/main-abc.js", "/brand/icon-192.png"]);
});

test("non-GET requests are ignored", async () => {
  const w = worker();
  assert.equal(await dispatch(w, "https://gozenvio.com/_next/static/a.js", "cors", "POST"), false);
});

test("brand images revalidate over the network so new theme art lands", async () => {
  const w = worker();
  await dispatch(w, "https://gozenvio.com/brand/seasonal/christmas-192.png?v=christmas-1");
  assert.deepEqual(w.cached, ["/brand/seasonal/christmas-192.png"]);
  assert.ok(source.includes('zenvio-static-v6'), "cache version bumped for the update flow");
  const brand = source.slice(source.indexOf('url.pathname.startsWith("/brand/")'));
  assert.ok(brand.indexOf("await fetch(request)") < brand.indexOf("await cache.match(request)"), "network comes first");
});

test("installed app notices a newer deploy and reloads once", () => {
  const register = fs.readFileSync("src/components/pwa.tsx", "utf8");
  assert.ok(register.includes('updateViaCache: "none"'), "worker script bypasses the HTTP cache");
  assert.ok(register.includes('addEventListener("controllerchange"'), "a new worker reloads the page");
  assert.ok(register.includes('addEventListener("visibilitychange"'), "resume checks for updates");
  assert.ok(register.includes('addEventListener("pageshow"'), "bfcache restores check for updates");
  assert.ok(register.includes('BUILD_ENDPOINT = "/api/version"'));
  assert.ok(register.includes("RELOAD_KEY"), "one reload per build, no loops");

  const route = fs.readFileSync("src/app/api/version/route.ts", "utf8");
  assert.ok(route.includes("no-store"));
  assert.ok(route.includes("buildId"));

  const layout = fs.readFileSync("src/app/layout.tsx", "utf8");
  assert.ok(layout.includes("data-build={buildId()}"), "the served build is stamped on <html>");

  const config = fs.readFileSync("next.config.ts", "utf8");
  assert.ok(config.includes("/manifest.webmanifest"), "the manifest is never cached across themes");
});

test("event-stream requests are never intercepted", async () => {
  const w = worker();
  assert.equal(
    await dispatch(w, "https://gozenvio.com/api/app/stream", "cors", "GET", { accept: "text/event-stream" }),
    false,
  );
  assert.equal(
    await dispatch(w, "https://gozenvio.com/api/portal/tok/stream", "cors", "GET", { accept: "text/event-stream" }),
    false,
  );
});
