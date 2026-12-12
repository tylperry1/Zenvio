// Diagnostic only: repeats the mobile-assistant.browser.mjs page loads and
// prints every hydration failure with the page, viewport and repeat that
// produced it. This is not a gate; it never asserts.
//
// TARGET=/app loads one path only, WIDTHS=414,375 narrows the viewports.
import { chromium } from "playwright";
import { declineAnalytics } from "./support/analytics-consent.mjs";

const origin = process.env.TEST_APP_URL || "http://localhost:3100";
if (!origin || !["localhost", "127.0.0.1"].includes(new URL(origin).hostname)) {
  throw Error("Local fixtures only");
}
const password = "An-isolated-password-123456789!";
const repeat = Number(process.env.REPEAT || 3);
const allWidths = [320, 375, 390, 414, 430, 768, 1280];
const widths = process.env.WIDTHS
  ? process.env.WIDTHS.split(",").map((value) => Number(value.trim())).filter(Boolean)
  : allWidths;
const allPages = [
  { name: "Plan & Billing", path: "/app/billing" },
  { name: "Home", path: "/app" },
  { name: "Calendar", path: "/app/calendar" },
  { name: "Appointments", path: "/app?view=bookings" },
  { name: "Customers", path: "/app/clients" },
  { name: "Admin", path: "/admin" },
  { name: "Admin suppliers", path: "/admin/suppliers" },
];
const target = process.env.TARGET || "";
const pages = target ? [{ name: "target", path: target }] : allPages;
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
  for (const width of widths) {
    const context = await browser.newContext({
      viewport: { width, height: width <= 640 ? 700 : 900 },
      storageState,
    });
    await declineAnalytics(context);
    const page = await context.newPage();
    let current = "(before first load)";
    const record = (kind, text) => {
      const line = `${kind} ${width}px run ${run}/${repeat} while loading ${current} now at ${page.url()} :: ${String(text).split("\n")[0].slice(0, 400)}`;
      matches.push(line);
      if (interesting.test(text)) {
        console.log(`HIT ${kind} ${width}px run ${run}/${repeat} while loading ${current} now at ${page.url()}`);
        console.log(String(text).slice(0, 4000));
      } else others.push(line);
    };
    page.on("pageerror", (error) => record("pageerror", error.message));
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") record("console." + message.type(), message.text());
    });
    for (const entry of pages) {
      current = entry.name + " (" + entry.path + ")";
      await page.goto(origin + entry.path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(350);
      loads += 1;
      if (target) continue;
      // Same interactions as the gate: end-of-page scroll, the More sheet, and
      // the customer dialog that opens from ?new=1.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(150);
      if (width <= 640 && entry.path === "/app/billing") {
        await page.locator(".shell-bottom-nav button").last().click();
        await page.locator(".shell-more").waitFor();
        await page.locator(".shell-more-close").click();
        await page.locator(".shell-more").waitFor({ state: "hidden" });
      }
    }
    if (!target && width <= 640) {
      current = "customer dialog (/app/clients?new=1)";
      await page.goto(origin + "/app/clients?new=1", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(400);
      loads += 1;
    }
    await context.close();
  }
}
await browser.close();

console.log(`loads examined: ${loads}`);
console.log(`hydration hits: ${matches.filter((line) => interesting.test(line)).length}`);
console.log(`other console errors/warnings: ${others.length}`);
for (const line of others.slice(0, 40)) console.log(`OTHER ${line}`);
