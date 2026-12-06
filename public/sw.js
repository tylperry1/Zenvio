/* Zenvio service worker.
   Privacy rule: only public, immutable assets are cached. Pages, API responses,
   client records, payments and signing documents always go to the network and
   are never written to a cache. Offline navigations get a static offline page.

   The cache name tracks the active seasonal branding: the page reports the
   manifest's theme version, so switching themes renames the cache and deletes
   the previous season's copies without anyone bumping a constant. */
const CACHE_PREFIX = "zenvio-static";
/* Used until a page reports the manifest version, and while no theme is active. */
const DEFAULT_THEME_VERSION = "default";
// Self-contained HTML (inline styles, no app bundles) so it renders with no network.
const OFFLINE_URL = "/offline.html";
// Only the offline fallback and the permanent mark are precached. Brand artwork
// is fetched network-first, so a new season cannot be masked by a cached copy.
const PRECACHE = [OFFLINE_URL, "/brand/icon-192.png"];

let themeVersion = DEFAULT_THEME_VERSION;

const cacheName = () => `${CACHE_PREFIX}-${themeVersion}`;

/* Chrome stops idle workers, so adopt the cache a previous worker built instead
   of falling back to the default name and leaving two caches behind. */
const restored = caches
  .keys()
  .then((keys) => {
    const ours = keys.filter((key) => key.startsWith(`${CACHE_PREFIX}-`));
    if (ours.length === 1) themeVersion = ours[0].slice(CACHE_PREFIX.length + 1);
  })
  .catch(() => undefined);

/* Delete every cache this worker owns except the active one. */
async function dropOtherCaches() {
  const keep = cacheName();
  const keys = await caches.keys();
  await Promise.all(
    keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== keep)
      .map((key) => caches.delete(key)),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    restored
      .then(() => caches.open(cacheName()))
      .then((cache) => cache.addAll(PRECACHE).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(dropOtherCaches().then(() => self.clients.claim()));
});

/* The page reports the manifest's theme version because a worker cannot resolve
   the seasonal schedule itself. A new version renames the cache and removes the
   copies built for the previous theme. */
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "zenvio-theme" || typeof data.version !== "string") return;
  if (!data.version.trim()) return;
  event.waitUntil(applyTheme(data.version.trim()));
});

async function applyTheme(next) {
  await restored;
  if (next === themeVersion) return;
  themeVersion = next;
  const cache = await caches.open(cacheName());
  await cache.addAll(PRECACHE).catch(() => undefined);
  await dropOtherCaches();
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  clients.forEach((client) => client.postMessage({ type: "zenvio-theme-applied", version: next }));
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  // Live streams must reach the network; never intercept EventSource.
  if (request.headers.get("accept")?.includes("text/event-stream")) return;
  const url = new URL(request.url);

  // Page navigations: always network. Offline fallback is a static public page.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Brand images (logos, icons, seasonal art): network first, so a new theme or
  // refreshed artwork replaces the cached copy on the next load. The cache is
  // only the offline fallback.
  if (url.pathname.startsWith("/brand/")) {
    event.respondWith(
      restored.then(() =>
        caches.open(cacheName()).then(async (cache) => {
          try {
            const response = await fetch(request);
            if (response.ok && response.type === "basic") await cache.put(request, response.clone());
            return response;
          } catch (error) {
            const hit = await cache.match(request);
            if (hit) return hit;
            throw error;
          }
        }),
      ),
    );
    return;
  }

  // Content-hashed build assets: cache first; the hash changes with every edit.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      restored
        .then(() => caches.match(request))
        .then(
          (hit) =>
            hit ||
            fetch(request).then((response) => {
              if (response.ok && response.type === "basic") {
                const copy = response.clone();
                caches.open(cacheName()).then((cache) => cache.put(request, copy));
              }
              return response;
            }),
        ),
    );
    return;
  }
  // Everything else (APIs, data, documents) is left to the browser untouched.
});

/* Platform alert Web Push — show a device notification and open the deep link.
   The server sends the active seasonal icon with every payload; the permanent
   mark is only a fallback for a payload that omits one. */
self.addEventListener("push", (event) => {
  let data = { title: "Zenvio", body: "", url: "/admin", tag: "zenvio-platform", icon: "/brand/icon-192.png" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    try {
      if (event.data) data.body = event.data.text();
    } catch {}
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Zenvio", {
      body: data.body || "",
      icon: data.icon,
      badge: "/brand/favicon-32.png",
      tag: data.tag || "zenvio-platform",
      data: { url: data.url || "/admin" },
      renotify: true,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/admin";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.navigate?.(target);
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    }),
  );
});
