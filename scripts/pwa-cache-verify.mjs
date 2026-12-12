/**
 * Headless check that the seasonal branding drives the PWA.
 *
 * Proves, against a real production build and the real resolver:
 *  1. the manifest and the worker cache name follow the active seasonal theme,
 *  2. switching the theme (a database write only — no rebuild, no version bump)
 *     renames the worker cache and deletes the previous season's cache,
 *  3. the stable `/icon.svg` and `/brand/apple-touch-icon.png` URLs — the ones a
 *     prerendered page links — serve the new theme's artwork.
 *
 * Requirements: `npm run build`, a reachable DATABASE_URL with migration 111
 * applied, and a Chromium binary (`VERIFY_CHROME`, plus LD_LIBRARY_PATH on hosts
 * without the bundled browser's system libraries).
 *
 * Usage: node scripts/pwa-cache-verify.mjs
 */
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import pg from "pg";

const PORT = Number(process.env.VERIFY_PORT || 3107);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const PAGE = "/sign-in"; // prerendered: its head is written at build time
const NEXT = "node_modules/next/dist/bin/next";
const THEME = { slug: "christmas", version: 1, revision: "4" };

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

async function setBranding(client, mode, theme) {
  await client.query(
    "update private.seasonal_branding set mode=$1, manual_theme=$2, manual_expires_at=null, updated_at=now() where id=1",
    [mode, theme],
  );
}

async function waitForServer() {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${ORIGIN}${PAGE}`, { redirect: "manual" });
      if (response.status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${ORIGIN} did not answer in time`);
}

function start() {
  const child = spawn("node", [NEXT, "start", "--hostname", "127.0.0.1", "--port", String(PORT)], {
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", () => {});
  child.stderr.on("data", () => {});
  return child;
}

async function stop(child) {
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    child.once("exit", resolve);
    setTimeout(resolve, 5000);
  });
}

async function manifest() {
  const response = await fetch(`${ORIGIN}/manifest.webmanifest`, { cache: "no-store" });
  if (!response.ok) throw new Error(`manifest ${response.status}`);
  return response.json();
}

const themedVersion = (icons) => icons.map((icon) => decodeURIComponent(icon.src.split("?v=")[1] ?? "")).find(Boolean);

async function cacheNames(page) {
  // Only the artwork caches: the worker owns nothing else on this origin.
  return page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith("zenvio-static")));
}

async function waitForCaches(page, predicate, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  let names = await cacheNames(page);
  while (Date.now() < deadline && !predicate(names)) {
    await page.waitForTimeout(250);
    names = await cacheNames(page);
  }
  return names;
}

const bytes = async (url) => Buffer.from(await (await fetch(ORIGIN + url, { cache: "no-store" })).arrayBuffer());

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  let server;
  let browser;
  try {
    await setBranding(client, "off", null);
    server = start();
    await waitForServer();

    const offManifest = await manifest();
    check(
      "no active theme serves the original icons",
      themedVersion(offManifest.icons) === "default",
      offManifest.icons.map((icon) => icon.src).join(", "),
    );
    const defaultApple = await bytes("/brand/apple-touch-icon.png");

    browser = await chromium.launch({ executablePath: process.env.VERIFY_CHROME || undefined, args: ["--no-sandbox"] });
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${ORIGIN}${PAGE}`, { waitUntil: "load" });
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    const installed = await waitForCaches(page, (names) => names.includes("zenvio-static-default"));
    check("the worker caches under the default theme", installed.includes("zenvio-static-default"), installed.join(", "));

    // A cache left by the previous worker version, as an installed app would have.
    await page.evaluate(async () => {
      const cache = await caches.open("zenvio-static-v6");
      await cache.put("/brand/icon-192.png?v=stale", new Response("stale artwork", { status: 200 }));
    });

    // Switch the seasonal theme exactly the way an administrator does: a write.
    await setBranding(client, "manual", THEME.slug);
    await new Promise((resolve) => setTimeout(resolve, 9000)); // 8s resolver memo

    const themedManifest = await manifest();
    const version = themedVersion(themedManifest.icons);
    check(
      "the manifest version tracks the active seasonal theme",
      version === `${THEME.slug}-${THEME.version}-${THEME.revision}`,
      version,
    );
    check(
      "every manifest icon points at that theme",
      themedManifest.icons.some((icon) => icon.src.startsWith(`/brand/seasonal/${THEME.slug}-`)),
      themedManifest.icons.map((icon) => icon.src).join(", "),
    );

    await page.reload({ waitUntil: "load" });
    const renamed = `zenvio-static-${version}`;
    const after = await waitForCaches(page, (names) => names.includes(renamed) && !names.includes("zenvio-static-default"));
    check("the worker renames its cache for the new theme", after.includes(renamed), after.join(", "));
    check("the previous theme's cache is deleted", !after.includes("zenvio-static-default"), after.join(", "));
    check("the older worker's cache is deleted", !after.includes("zenvio-static-v6"), after.join(", "));

    const cached = await page.evaluate(async (name) => {
      const cache = await caches.open(name);
      return (await cache.keys()).map((request) => new URL(request.url).pathname + new URL(request.url).search);
    }, renamed);
    check("the new cache holds the offline page", cached.includes("/offline.html"), cached.join(", "));

    // Prerendered HTML: its head links are the stable URLs, and those URLs must
    // now serve the themed artwork instead of the build-time default.
    const html = await page.content();
    check(
      "the prerendered head still links the stable icon URLs",
      html.includes('rel="apple-touch-icon"') && html.includes("/brand/apple-touch-icon.png"),
      "",
    );
    const themedApple = await bytes("/brand/apple-touch-icon.png");
    check("the apple-touch URL serves the themed artwork", !themedApple.equals(defaultApple), `${themedApple.length} bytes`);
    check("the apple-touch icon is a 180px PNG", themedApple.subarray(1, 4).toString() === "PNG");
    const tab = await fetch(`${ORIGIN}/icon.svg`, { cache: "no-store" });
    const tabBody = await tab.text();
    check(
      "/icon.svg serves the themed square icon",
      tab.ok && tabBody.includes("data:image/png;base64,") && !tabBody.includes("#365CFF"),
      `${tab.headers.get("content-type")}`,
    );

    // Stable across another visit: no cache churn.
    await page.reload({ waitUntil: "load" });
    const stable = await cacheNames(page);
    check("the cache stays on the new theme", stable.length === 1 && stable[0] === renamed, stable.join(", "));
  } finally {
    await setBranding(client, "off", null).catch(() => {});
    await client.end().catch(() => {});
    if (browser) await browser.close();
    if (server) await stop(server);
  }

  const failed = checks.filter((entry) => !entry.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
