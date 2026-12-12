import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const source = fs.readFileSync("public/sw.js", "utf8");
const ORIGIN = "https://gozenvio.com";

// CacheStorage double: tracks named caches so cache names and deletions can be
// asserted, and records put() paths for the fetch tests.
function fakeCaches() {
  const store = new Map();
  const cached = [];
  const entriesFor = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  };
  const resolve = (url) => new URL(url, ORIGIN).href;
  return {
    cached,
    names: () => [...store.keys()],
    urls: (name) => [...(store.get(name)?.keys() || [])],
    async keys() {
      return [...store.keys()];
    },
    async delete(name) {
      return store.delete(name);
    },
    async match() {
      return undefined;
    },
    async open(name) {
      const entries = entriesFor(name);
      return {
        async add(url) {
          entries.set(resolve(url), { url });
        },
        async addAll(urls) {
          for (const url of urls) await this.add(url);
        },
        async put(request, response) {
          const href = resolve(request.url ?? request);
          entries.set(href, response);
          cached.push(new URL(href).pathname);
        },
        async match(key) {
          return entries.get(resolve(key.url ?? key));
        },
      };
    },
  };
}

// Load the worker with a fake ServiceWorkerGlobalScope and capture its handlers.
function worker(caches = fakeCaches()) {
  const handlers = {};
  const notifications = [];
  const self = {
    location: new URL(ORIGIN + "/"),
    addEventListener: (type, fn) => (handlers[type] = fn),
    skipWaiting() {},
    clients: { claim() {}, matchAll: async () => [] },
    registration: {
      showNotification: async (title, options) => notifications.push({ title, options }),
    },
  };
  const fetch = async () => ({ ok: true, type: "basic", clone() { return this; } });
  vm.runInNewContext(source, { self, caches, fetch, URL, Promise });
  return { handlers, notifications, caches, cached: caches.cached };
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

async function run(handler, event) {
  let work = null;
  handler({ ...event, waitUntil: (p) => (work = p) });
  if (work) await work;
}

const christmas = {
  type: "zenvio-theme",
  version: "christmas-1-4",
  icon: "/brand/seasonal/christmas-192.png?v=christmas-1-4",
};

test("private data and pages are never cached by the service worker", async () => {
  const w = worker();
  for (const path of ["/api/workspace", "/api/clients", "/api/envelopes/1/pdf", "/api/payments", "/portal/abc", "/sign/envelope"]) {
    const handled = await dispatch(w, ORIGIN + path);
    assert.equal(handled, false, `${path} must pass through untouched`);
  }
  await dispatch(w, ORIGIN + "/app/clients", "navigate");
  assert.deepEqual(w.cached, []);
});

test("only hashed build assets and brand images are cached", async () => {
  const w = worker();
  await dispatch(w, ORIGIN + "/_next/static/chunks/main-abc.js");
  await dispatch(w, ORIGIN + "/brand/icon-192.png");
  await dispatch(w, "https://evil.example/_next/static/x.js");
  assert.deepEqual(w.cached, ["/_next/static/chunks/main-abc.js", "/brand/icon-192.png"]);
});

test("non-GET requests are ignored", async () => {
  const w = worker();
  assert.equal(await dispatch(w, ORIGIN + "/_next/static/a.js", "cors", "POST"), false);
});

test("brand images revalidate over the network so new theme art lands", async () => {
  const w = worker();
  await dispatch(w, ORIGIN + "/brand/seasonal/christmas-192.png?v=christmas-1");
  assert.deepEqual(w.cached, ["/brand/seasonal/christmas-192.png"]);
  const brand = source.slice(source.indexOf('url.pathname.startsWith("/brand/")'));
  assert.ok(brand.indexOf("await fetch(request)") < brand.indexOf("await cache.match(request)"), "network comes first");
});

test("the worker cache is named after the seasonal theme, never a manual bump", () => {
  assert.match(source, /const CACHE_PREFIX = "zenvio-static"/);
  assert.doesNotMatch(source, /zenvio-static-v\d+/, "no hand-maintained cache version is left");
  assert.match(source, /const cacheName = \(\) => `\$\{CACHE_PREFIX\}-\$\{themeVersion\}`/);
});

test("the reported theme renames the cache and deletes the previous season", async () => {
  const w = worker();
  await run(w.handlers.install, {});
  assert.deepEqual(w.caches.names(), ["zenvio-static-default"]);

  // A cache left by the previous worker version still holds stale artwork.
  const legacy = await w.caches.open("zenvio-static-v6");
  await legacy.put({ url: `${ORIGIN}/brand/icon-192.png` }, { stale: true });

  await run(w.handlers.message, { data: christmas });
  assert.deepEqual(w.caches.names(), ["zenvio-static-christmas-1-4"], "only the active theme's cache remains");
  assert.ok(w.caches.urls("zenvio-static-christmas-1-4").includes(`${ORIGIN}/offline.html`));
});

test("push alerts carry the themed icon the server sends", async () => {
  const w = worker();
  await run(w.handlers.install, {});
  await run(w.handlers.message, { data: christmas });
  await run(w.handlers.push, {
    data: { json: () => ({ title: "New booking", icon: christmas.icon }) },
  });
  assert.equal(w.notifications.length, 1);
  assert.equal(w.notifications[0].options.icon, christmas.icon);
});

test("a restarted worker adopts the themed cache instead of creating a second one", async () => {
  const w = worker();
  await run(w.handlers.install, {});
  await run(w.handlers.message, { data: christmas });

  const restarted = worker(w.caches);
  await dispatch(restarted, ORIGIN + "/_next/static/chunks/after-restart.js");
  assert.deepEqual(restarted.caches.names(), ["zenvio-static-christmas-1-4"]);
  assert.ok(restarted.caches.urls("zenvio-static-christmas-1-4").includes(`${ORIGIN}/_next/static/chunks/after-restart.js`));
});

test("a repeated theme report keeps the cache", async () => {
  const w = worker();
  await run(w.handlers.install, {});
  await run(w.handlers.message, { data: christmas });
  await run(w.handlers.message, { data: christmas });
  assert.deepEqual(w.caches.names(), ["zenvio-static-christmas-1-4"]);
});

test("installed app notices a newer deploy and reports the active theme", () => {
  const register = fs.readFileSync("src/components/pwa.tsx", "utf8");
  assert.ok(register.includes('updateViaCache: "none"'), "worker script bypasses the HTTP cache");
  assert.ok(register.includes('addEventListener("controllerchange"'), "a new worker reloads the page");
  assert.ok(register.includes('addEventListener("visibilitychange"'), "resume checks for updates");
  assert.ok(register.includes('addEventListener("pageshow"'), "bfcache restores check for updates");
  assert.ok(register.includes('BUILD_ENDPOINT = "/api/version"'));
  assert.ok(register.includes("RELOAD_KEY"), "one reload per build, no loops");
  assert.ok(register.includes("/manifest.webmanifest"), "the theme version comes from the live manifest");
  assert.ok(register.includes('type: "zenvio-theme"'));

  const route = fs.readFileSync("src/app/api/version/route.ts", "utf8");
  assert.ok(route.includes("no-store"));
  assert.ok(route.includes("buildId"));

  const layout = fs.readFileSync("src/app/layout.tsx", "utf8");
  assert.ok(layout.includes("data-build={buildId()}"), "the served build is stamped on <html>");

  const config = fs.readFileSync("next.config.ts", "utf8");
  assert.ok(config.includes("/manifest.webmanifest"), "the manifest is never cached across themes");
});

test("head icons resolve the active theme on prerendered pages too", () => {
  const layout = fs.readFileSync("src/app/layout.tsx", "utf8");
  // Favicons stay on permanent URLs served by themed routes. The tab icon and
  // share card add the active theme version, so a cache that keyed on the old
  // artwork refetches instead of pinning the previous theme.
  assert.ok(layout.includes("generateMetadata"), "the active theme version is read per request");
  assert.ok(layout.includes('url: "/brand/favicon-32.png"'));
  assert.ok(layout.includes('url: "/brand/apple-touch-icon.png"'));
  assert.ok(layout.includes("const tabIcon = `/icon.svg?${version}`"), "the tab icon URL is versioned");
  assert.ok(layout.includes("const shareImage = `/brand/og-share.png?${version}`"), "the share card URL is versioned");
  const headIcons = layout.slice(layout.indexOf("icons: {"), layout.indexOf("manifest:"));
  assert.ok(!headIcons.includes("/brand/seasonal/"), "the head never links a theme-specific file");

  const config = fs.readFileSync("next.config.ts", "utf8");
  assert.ok(config.includes("beforeFiles"), "themed routes must win over the committed files");
  for (const [from, to] of [
    ["/icon.svg", "/api/branding/tab-icon"],
    ["/brand/favicon-32.png", "/api/branding/favicon"],
    ["/brand/apple-touch-icon.png", "/api/branding/apple-touch-icon"],
  ]) {
    assert.ok(
      config.includes(`source: "${from}", destination: "${to}"`),
      `${from} must resolve the theme per request`,
    );
  }

  for (const route of ["favicon", "apple-touch-icon"]) {
    const file = fs.readFileSync(path.resolve(`src/app/api/branding/${route}/route.ts`), "utf8");
    assert.ok(file.includes("activeTheme"), `${route} resolves the active theme`);
    assert.ok(file.includes("headIconPng"), `${route} reuses the shared renderer`);
    assert.ok(file.includes("force-dynamic"), `${route} is never frozen at build time`);
  }

  const icon = fs.readFileSync(path.resolve("src/lib/branding/icon.ts"), "utf8");
  assert.ok(icon.includes("export async function headIconPng"));
});

test("event-stream requests are never intercepted", async () => {
  const w = worker();
  assert.equal(
    await dispatch(w, ORIGIN + "/api/app/stream", "cors", "GET", { accept: "text/event-stream" }),
    false,
  );
  assert.equal(
    await dispatch(w, ORIGIN + "/api/portal/tok/stream", "cors", "GET", { accept: "text/event-stream" }),
    false,
  );
});
