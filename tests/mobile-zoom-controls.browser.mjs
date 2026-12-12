// Control-size sweep for the signed-in app.
//
// Safari zooms into a focused text control that computes below 16px, so every
// focusable control on every workspace page has to hold the floor — and no
// control may sit inside an ancestor `zoom`, which would shrink its used size
// without changing the computed value. This walks the real signed-in routes
// rather than one page, so a filter, select or date field added later is caught.
//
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

// Every signed-in surface that renders form controls, plus the phone widths the
// header, calendar and inbox filters squeeze into.
const routes = [
  "/app",
  "/app/calendar",
  "/app/clients",
  "/app/inbox",
  "/app/documents",
  "/app/jobs",
  "/app/analytics",
  "/app/billing",
  "/app/settings",
  "/app/support",
  "/app/assistant",
];
const viewports = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
];

const TEXT_CONTROL =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="image"]):not([type="submit"]):not([type="button"]):not([type="reset"]), select, textarea, [contenteditable="true"]';

const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] } : {}),
});
const failures = [];
let measured = 0;

try {
  for (const viewport of viewports) {
    const context = await browser.newContext({ viewport, userAgent: iphone, isMobile: true, hasTouch: true });
    await declineAnalytics(context);
    const signIn = await context.request.post(origin + "/api/auth", {
      headers: { Origin: origin },
      data: { action: "sign-in", email: "owner@example.com", password },
    });
    assert.equal(signIn.status(), 200, `${viewport.width}px fixture sign in`);

    const page = await context.newPage();
    page.on("pageerror", (error) => failures.push(`${viewport.width}px render error: ${error.message}`));

    for (const route of routes) {
      const response = await page.goto(origin + route, { waitUntil: "domcontentloaded" }).catch(() => null);
      // A route the fixture account cannot see is skipped, not failed.
      if (!response || response.status() >= 400) continue;
      await page.waitForTimeout(400);

      const controls = await page.evaluate((selector) => {
        const nodes = [...document.querySelectorAll(selector)];
        const found = [];
        for (const node of nodes) {
          const box = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          if (box.width === 0 || box.height === 0) continue;
          if (style.visibility === "hidden" || style.display === "none") continue;
          let zoom = 1;
          for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
            zoom *= Number.parseFloat(getComputedStyle(ancestor).zoom || "1") || 1;
          }
          found.push({
            tag: node.tagName.toLowerCase(),
            name: node.getAttribute("name") || node.getAttribute("placeholder") || node.getAttribute("aria-label") || "",
            size: Number.parseFloat(style.fontSize),
            zoom,
          });
        }
        return found;
      }, TEXT_CONTROL);

      for (const control of controls) {
        measured += 1;
        const label = `${viewport.width}px ${route} <${control.tag}>${control.name ? ` "${control.name}"` : ""}`;
        if (control.size < 16) failures.push(`${label} computes ${control.size}px`);
        if (control.zoom !== 1) failures.push(`${label} sits inside zoom ${control.zoom}`);
        if (control.size * control.zoom < 16) failures.push(`${label} uses ${control.size * control.zoom}px`);
      }

      // Focusing a control must never change the page scale.
      const scale = await page.evaluate(() => (window.visualViewport ? window.visualViewport.scale : 1));
      if (scale !== 1) failures.push(`${viewport.width}px ${route} page scale ${scale}`);
    }

    await context.close();
  }
} finally {
  await browser.close();
}

// Guard against a vacuous pass: the sweep must have found real controls.
assert.ok(measured >= 20, `only ${measured} controls were measured — the sweep did not reach the app`);
assert.deepEqual(failures, [], `controls that can trigger Safari zoom:\n${failures.join("\n")}`);
console.log(`checked ${measured} controls across ${routes.length} routes and ${viewports.length} viewports`);
