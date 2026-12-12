// Responsive geometry checks for the shared mobile assistant launcher.
// Requires the disposable localhost fixture; never point this at production.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { declineAnalytics } from "./support/analytics-consent.mjs";

const origin = process.env.TEST_APP_URL;
if (!origin || !["localhost", "127.0.0.1"].includes(new URL(origin).hostname)) {
  throw Error("Local fixtures only");
}
const password = "An-isolated-password-123456789!";
const executablePath = process.env.TEST_CHROMIUM_EXECUTABLE;
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] } : {}),
});
const errors = [];
const pages = [
  { name: "Plan & Billing", path: "/app/billing", assistant: true },
  { name: "Home", path: "/app", assistant: true },
  { name: "Calendar", path: "/app/calendar", assistant: true },
  { name: "Appointments", path: "/app?view=bookings", assistant: true },
  { name: "Customers", path: "/app/clients", assistant: true },
  { name: "Admin", path: "/admin", assistant: false },
  { name: "Admin suppliers", path: "/admin/suppliers", assistant: false },
];
const widths = [
  { name: "320", width: 320, height: 700 },
  { name: "375", width: 375, height: 812 },
  { name: "390", width: 390, height: 844 },
  { name: "414", width: 414, height: 896 },
  { name: "430", width: 430, height: 932 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 900 },
];

function overlap(a, b) {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) > 0.5 &&
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) > 0.5;
}

async function layout(page) {
  return page.evaluate(() => {
    const box = (element) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      };
    };
    const nav = document.querySelector(".shell-bottom-nav");
    const navVisible = !!nav && getComputedStyle(nav).display !== "none";
    const items = nav
      ? [...nav.querySelectorAll("a, button")].map((element) => {
          const rect = box(element);
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          return {
            label: (element.textContent || "").trim(),
            rect,
            covered: !hit || !(element === hit || element.contains(hit)),
          };
        })
      : [];
    const launcher = document.querySelector(".as-launcher");
    const content = document.querySelector(".shell-content");
    const controls = content
      ? [...content.querySelectorAll("button, a, input, select, textarea, [role=button]")]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return (
              style.visibility !== "hidden" &&
              style.display !== "none" &&
              rect.width > 0 &&
              rect.height > 0 &&
              rect.bottom > 0 &&
              rect.top < innerHeight
            );
          })
          .map((element) => box(element))
      : [];
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      navVisible,
      nav: box(nav),
      items,
      launcher: box(launcher),
      launcherZ: launcher ? Number(getComputedStyle(launcher).zIndex) : null,
      controls,
      height: innerHeight,
    };
  });
}

try {
  const login = await browser.newContext();
  const signIn = await login.request.post(origin + "/api/auth", {
    headers: { Origin: origin },
    data: { action: "sign-in", email: "owner@example.com", password },
  });
  assert.equal(signIn.status(), 200, "owner fixture sign in");
  const storageState = await login.storageState();
  await login.close();

  for (const viewport of widths) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      storageState,
    });
    await declineAnalytics(context);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("crash", () => errors.push(`${viewport.name}px renderer crashed`));
    for (const target of pages) {
      await page.goto(origin + target.path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(350);
      const result = await layout(page);
      const label = `${target.name} at ${viewport.width}px`;

      assert.ok(result.overflow <= 1, `${label} scrolls horizontally by ${result.overflow}px`);
      if (target.assistant) {
        assert.ok(result.launcher, `${label} is missing the assistant launcher`);
        assert.ok(result.launcher.left >= 0, `${label} launcher is off the left edge`);
        assert.ok(result.launcher.right <= viewport.width + 0.5, `${label} launcher is off the right edge`);
        if (viewport.width <= 640) {
          assert.ok(result.navVisible, `${label} is missing the mobile bottom navigation`);
          assert.ok(
            result.launcher.bottom <= result.nav.top - 7.5,
            `${label} launcher overlaps the bottom navigation by ${result.launcher.bottom - result.nav.top}px`,
          );
          assert.equal(result.items.length, 5, `${label} should expose five bottom-nav destinations`);
          for (const item of result.items) {
            assert.ok(item.rect.height >= 44, `${label} "${item.label}" tap target is ${item.rect.height}px`);
            assert.ok(!item.covered, `${label} "${item.label}" is covered`);
          }
        } else {
          assert.ok(!result.navVisible, `${label} still shows the phone bottom navigation`);
          assert.ok(
            Math.abs(result.launcher.right - (viewport.width - 24)) < 1.5,
            `${label} changed the desktop launcher position`,
          );
          assert.ok(
            Math.abs(result.launcher.bottom - (viewport.height - 24)) < 1.5,
            `${label} changed the desktop launcher position`,
          );
        }

        // At the end of the page, no visible control may sit under the launcher.
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(150);
        const scrolled = await layout(page);
        for (const control of scrolled.controls) {
          assert.ok(
            !overlap(control, scrolled.launcher),
            `${label} launcher covers a page control at the end of the page`,
          );
        }
      }

      if (viewport.width <= 640 && target.path === "/app/billing") {
        const more = page.locator(".shell-bottom-nav button").last();
        await more.click();
        const sheet = page.locator(".shell-more");
        await sheet.waitFor();
        assert.equal(await more.getAttribute("aria-expanded"), "true", `${label} More did not open`);
        const moreState = await page.evaluate(() => {
          const launcher = document.querySelector(".as-launcher");
          const launcherRect = launcher?.getBoundingClientRect();
          const launcherHit = launcherRect
            ? document.elementFromPoint(launcherRect.left + launcherRect.width / 2, launcherRect.top + launcherRect.height / 2)
            : null;
          return {
            sheet: !!document.querySelector(".shell-more"),
            launcherAboveSheet: !!launcher && launcherHit === launcher,
          };
        });
        assert.ok(moreState.sheet, `${label} More sheet is missing`);
        assert.ok(!moreState.launcherAboveSheet, `${label} launcher paints over the More sheet`);
        await page.locator(".shell-more-close").click();
        await page.locator(".shell-more").waitFor({ state: "hidden" });
      }
    }

    // A real form: the new-customer dialog stays above the launcher on phones.
    if (viewport.width <= 640) {
      await page.goto(origin + "/app/clients?new=1", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(400);
      const dialog = page.locator("dialog[open], [role=dialog]").filter({ has: page.locator("input") }).first();
      assert.ok(await dialog.count(), `${viewport.width}px customer form dialog did not open`);
      const checked = await page.evaluate(() => {
        const launcher = document.querySelector(".as-launcher");
        const input = document.querySelector("dialog[open] input, [role=dialog] input");
        if (!launcher || !input) return null;
        const a = launcher.getBoundingClientRect();
        const b = input.getBoundingClientRect();
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return { overlap: Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) > 0.5 && Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) > 0.5, hitInput: hit === input || input.contains(hit) };
      });
      assert.ok(!checked?.overlap, `${viewport.width}px launcher covers the customer form`);
      assert.ok(checked?.hitInput, `${viewport.width}px customer form input is not tappable`);
    }
    console.log(`PASS responsive assistant placement at ${viewport.name}`);
    await context.close();
  }

  assert.deepEqual(errors, [], `Page errors: ${errors.join("; ")}`);
  console.log("PASS mobile assistant launcher clears navigation, content, menus and forms");
} finally {
  await browser.close();
}
