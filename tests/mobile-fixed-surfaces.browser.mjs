// Fixed-surface geometry checks for the signed-in shell at phone widths.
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
const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] } : {}),
});
const errors = [];
const viewports = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 414, height: 896 },
  { width: 430, height: 932 },
];

async function rect(page, selector) {
  return page.evaluate((value) => {
    const element = document.querySelector(value);
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return {
      top: box.top,
      right: box.right,
      bottom: box.bottom,
      left: box.left,
      width: box.width,
      height: box.height,
    };
  }, selector);
}

async function isHit(page, selector) {
  return page.evaluate((value) => {
    const element = document.querySelector(value);
    if (!element) return false;
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return !!hit && (hit === element || element.contains(hit));
  }, selector);
}

async function injectToasts(page) {
  await page.evaluate(() => {
    const shell = document.querySelector(".shell");
    for (const name of ["ui-toast", "toast"]) {
      const node = document.createElement("div");
      node.dataset.auditToast = name;
      node.className = name;
      node.textContent = name === "ui-toast" ? "Saved" : "Legacy notice";
      shell.append(node);
    }
  });
}

async function injectedToastRects(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("[data-audit-toast]")].map((element) => {
      const box = element.getBoundingClientRect();
      return { name: element.dataset.auditToast, top: box.top, bottom: box.bottom };
    }),
  );
}

async function clearToasts(page) {
  await page.evaluate(() => document.querySelectorAll("[data-audit-toast]").forEach((node) => node.remove()));
}

try {
  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport,
      userAgent: iphone,
      isMobile: true,
      hasTouch: true,
    });
    await declineAnalytics(context);
    const signIn = await context.request.post(origin + "/api/auth", {
      headers: { Origin: origin },
      data: { action: "sign-in", email: "owner@example.com", password },
    });
    assert.equal(signIn.status(), 200, `${viewport.width}px fixture sign in`);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${viewport.width}px: ${error.message}`));
    page.on("crash", () => errors.push(`${viewport.width}px: renderer crashed`));
    await page.goto(origin + "/app/billing", { waitUntil: "domcontentloaded" });
    // The install card mounts after hydration on the iPhone user agent.
    await page.locator(".pwa-install").waitFor({ timeout: 15000 });
    const label = `${viewport.width}px`;
    const nav = await rect(page, ".shell-bottom-nav");
    assert.ok(nav, `${label} is missing the phone navigation`);
    assert.ok(nav.top > 0 && nav.bottom <= viewport.height + 0.5, `${label} navigation is off screen`);

    // 1. Install card: it must sit above the nav and own its close button.
    const pwa = await rect(page, ".pwa-install");
    assert.ok(pwa, `${label} did not render the install card`);
    assert.ok(pwa.bottom <= nav.top - 8, `${label} install card overlaps the navigation`);
    assert.ok(await isHit(page, ".pwa-close"), `${label} install card close button is blocked`);
    const launcher = await rect(page, ".as-launcher");
    assert.ok(!launcher || launcher.height === 0, `${label} assistant still competes with the install card`);
    const padding = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".shell-content")).paddingBottom));
    assert.ok(
      padding >= nav.height + pwa.height + 8,
      `${label} page content is not cleared for the install card (${padding}px)`,
    );

    // 2. Both toast implementations must clear the card while it is visible.
    await injectToasts(page);
    let toasts = await injectedToastRects(page);
    assert.equal(toasts.length, 2, `${label} toast fixtures are missing`);
    for (const toast of toasts) {
      assert.ok(toast.bottom <= pwa.top - 8, `${label} ${toast.name} overlaps the install card`);
    }
    await clearToasts(page);
    await page.getByRole("button", { name: "Dismiss install suggestion" }).click();
    await page.locator(".pwa-install").waitFor({ state: "detached" });

    // 3. Support panel, compact and expanded, stays above the navigation.
    await page.getByRole("button", { name: "Help & support" }).click();
    await page.locator(".sp-panel").waitFor();
    let support = await rect(page, ".sp-panel");
    assert.ok(support.bottom <= nav.top - 8, `${label} support panel overlaps the navigation`);
    await page.getByRole("button", { name: "Expand support" }).click();
    await page.locator(".sp-panel-expanded").waitFor();
    support = await rect(page, ".sp-panel");
    assert.ok(support.bottom <= nav.top - 8, `${label} expanded support panel overlaps the navigation`);
    assert.ok(support.top >= 55, `${label} expanded support panel rose over the topbar (${support.top}px)`);
    assert.ok(support.height >= 400, `${label} expanded support panel collapsed unexpectedly`);
    await page.getByRole("button", { name: "Minimize chat" }).click();
    await page.locator(".sp-panel").waitFor({ state: "detached" });

    // 4. Assistant launcher and full-height chat panel stop at the nav.
    assert.ok(await page.locator(".as-launcher").isVisible(), `${label} assistant launcher did not return`);
    await page.getByRole("button", { name: "Open Zenvio Assistant" }).click();
    await page.locator(".as-panel").waitFor();
    const assistant = await rect(page, ".as-panel");
    assert.ok(assistant.bottom <= nav.top + 0.5, `${label} assistant panel overlaps the navigation`);
    assert.ok(await isHit(page, ".shell-bottom-nav button:last-child"), `${label} More is not tappable with assistant open`);
    await page.keyboard.press("Escape");
    await page.locator(".as-panel").waitFor({ state: "detached" });

    // 5. Toasts clear both the nav and the assistant stack.
    await injectToasts(page);
    toasts = await injectedToastRects(page);
    const launcherAfter = await rect(page, ".as-launcher");
    for (const toast of toasts) {
      assert.ok(toast.bottom <= nav.top - 8, `${label} ${toast.name} overlaps the navigation`);
      assert.ok(toast.bottom <= launcherAfter.top - 8, `${label} ${toast.name} overlaps the assistant`);
    }
    await clearToasts(page);

    // 6. The inbox context rail is a non-modal surface and must end at the nav.
    await page.evaluate(() => {
      const rail = document.createElement("aside");
      rail.className = "inbox-rail";
      rail.dataset.auditRail = "true";
      document.querySelector(".shell").append(rail);
    });
    const rail = await rect(page, "[data-audit-rail]");
    assert.ok(rail.bottom <= nav.top + 0.5, `${label} inbox context rail covers the navigation`);
    await page.evaluate(() => document.querySelector("[data-audit-rail]").remove());

    // 7. A real native dialog keeps its fields above the nav.
    await page.goto(origin + "/app/clients?new=1", { waitUntil: "domcontentloaded" });
    await page.locator("dialog[open]").waitFor();
    await page.waitForTimeout(200);
    const dialog = await rect(page, "dialog[open]");
    assert.ok(dialog.bottom <= nav.top - 8, `${label} modal dialog overlaps the navigation`);
    assert.ok(await isHit(page, "dialog[open] input"), `${label} first dialog field is not tappable`);

    await context.close();
    console.log(`PASS fixed shell surfaces clear the phone nav at ${viewport.width}px`);
  }

  assert.deepEqual(errors, [], `Page errors: ${errors.join("; ")}`);
  console.log("PASS install, toasts, support, assistant, inbox rail and dialogs clear the mobile nav");
} finally {
  await browser.close();
}
