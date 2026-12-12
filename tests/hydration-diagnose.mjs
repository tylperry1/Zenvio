// Diagnostic only: repeats the exact mobile-assistant.browser.mjs flow and
// prints every hydration failure with the page, viewport and repeat that
// produced it. This is not a gate; it never asserts.
import { chromium } from "playwright";
import { declineAnalytics } from "./support/analytics-consent.mjs";

const origin = process.env.TEST_APP_URL || "http://localhost:3100";
if (!origin || !["localhost", "127.0.0.1"].includes(new URL(origin).hostname)) {
  throw Error("Local fixtures only");
}
const password = "An-isolated-password-123456789!";
const repeat = Number(process.env.REPEAT || 3);
const widths = [
  { name: "320", width: 320, height: 700 },
  { name: "375", width: 375, height: 812 },
  { name: "390", width: 390, height: 844 },
  { name: "414", width: 414, height: 896 },
  { name: "430", width: 430, height: 932 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 900 },
];
const pages = [
  { name: "Plan & Billing", path: "/app/billing" },
  { name: "Home", path: "/app" },
  { name: "Calendar", path: "/app/calendar" },
  { name: "Appointments", path: "/app?view=bookings" },
  { name: "Customers", path: "/app/clients" },
  { name: "Admin", path: "/admin" },
  { name: "Admin suppliers", path: "/admin/suppliers" },
];
const interesting = /hydrat|did not match|server rendered|#4[12][0-9]/i;

const browser = await chromium.launch({
  headless: true,
  ...(process.env.TEST_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.TEST_CHROMIUM_EXECUTABLE, args: ["--no-sandbox", "--disable-dev-shm-usage"] }
    : {}),
});

const setup = await fetch(origin + "/api/owner/setup", {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: origin },
  body: JSON.stringify({ token: process.env.TEST_OWNER_TOKEN, name: "Owner", password }),
});
console.log(`owner setup: ${setup.status}`);

const login = await browser.newContext();
const signIn = await login.request.post(origin + "/api/auth", {
  headers: { Origin: origin },
  data: { action: "sign-in", email: "owner@example.com", password },
});
console.log(`sign in: ${signIn.status()}`);
if (signIn.status() !== 200) throw Error("owner fixture sign in failed");
const storageState = await login.storageState();
await login.close();

const matches = [];
const others = [];
let loads = 0;
for (let run = 1; run <= repeat; run += 1) {
  for (const viewport of widths) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      storageState,
    });
    await declineAnalytics(context);
    const page = await context.newPage();
    const record = (kind, text) => {
      const line = `${kind} ${viewport.width}px run ${run}/${repeat} ${page.url()} :: ${String(text).split("\n")[0].slice(0, 400)}`;
      matches.push(line);
      if (interesting.test(text)) console.log(`HIT ${line}`);
      else others.push(line);
    };
    page.on("pageerror", (error) => record("pageerror", error.message));
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") record("console." + message.type(), message.text());
    });
    for (const target of pages) {
      await page.goto(origin + target.path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(350);
      loads += 1;
      // Same interactions as the gate: end-of-page scroll, the More sheet, and
      // the customer dialog that opens from ?new=1.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(150);
      if (viewport.width <= 640 && target.path === "/app/billing") {
        const more = page.locator(".shell-bottom-nav button").last();
        await more.click();
        await page.locator(".shell-more").waitFor();
        await page.locator(".shell-more-close").click();
        await page.locator(".shell-more").waitFor({ state: "hidden" });
      }
    }
    if (viewport.width <= 640) {
      await page.goto(origin + "/app/clients?new=1", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(400);
      loads += 1;
    }
    await context.close();
  }
}
await browser.close();

const hits = matches.filter((line) => interesting.test(line));
console.log(`loads examined: ${loads}`);
console.log(`hydration hits: ${hits.length}`);
for (const line of hits) console.log(`HIT ${line}`);
console.log(`other console errors/warnings: ${others.length}`);
for (const line of others.slice(0, 80)) console.log(`OTHER ${line}`);
