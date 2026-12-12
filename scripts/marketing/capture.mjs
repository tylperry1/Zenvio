/**
 * Capture authentic Zenvio screenshots from a local, isolated build.
 *
 * Each capture is checked before it is saved. Any page that fails a check is
 * recorded in Reports/Failed-Captures.md and its image is not written, so the
 * library never claims a capture that did not happen.
 *
 * Usage:
 *   node scripts/marketing/capture.mjs                 # all shots, all viewports
 *   node scripts/marketing/capture.mjs --only dashboard,calendar
 *   node scripts/marketing/capture.mjs --viewport mobile-390,desktop-1440
 *   node scripts/marketing/capture.mjs --dry            # list what would run
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { ASSETS_DIR, DEMO, ORIGIN, SHOTS, VIEWPORTS, assertLoopback, demoCredentials } from "./demo-config.mjs";

assertLoopback(ORIGIN);

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : "";
};
const only = value("only") ? value("only").split(",").map((s) => s.trim()) : null;
const viewportFilter = value("viewport") ? value("viewport").split(",").map((s) => s.trim()) : null;

const shots = SHOTS.filter((shot) => !only || only.includes(shot.feature) || only.includes(shot.slug));
if (!shots.length) throw new Error(`No shots match --only ${value("only")}`);

const screenshotsRoot = path.join(ASSETS_DIR, "Screenshots");
const reportsRoot = path.join(ASSETS_DIR, "Reports");
const attempts = [];
const failures = [];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function humanDate(date = new Date()) {
  return date.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

/** Answer the analytics notice the way a cautious visitor would: decline. */
async function dismissConsent(page) {
  const consent = page.getByRole("dialog", { name: "Analytics choices" });
  // The notice mounts after hydration, so wait briefly for it before deciding.
  await consent.waitFor({ state: "attached", timeout: 1500 }).catch(() => {});
  if (await consent.count()) {
    const decline = consent.getByRole("button", { name: "Decline", exact: true });
    if (await decline.count()) {
      await decline.click().catch(() => {});
      await sleep(200);
    }
  }
}

async function settlePage(page) {
  await dismissConsent(page);
  // Give client data fetches a moment to settle, then wait for fonts,
  // animations and images the way a visitor would see the page.
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document.getAnimations().map((animation) =>
        Promise.resolve(animation.finished).catch(() => {}),
      ),
    );
  });
  for (let pass = 0; pass < 3; pass += 1) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await sleep(120);
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.evaluate(async () => {
    await Promise.all(
      Array.from(document.images).map((image) =>
        image.complete
          ? Promise.resolve()
          : new Promise((resolve) => {
              image.addEventListener("load", resolve, { once: true });
              image.addEventListener("error", resolve, { once: true });
            }),
      ),
    );
  });
  await sleep(250);
}

/** Inspect the rendered page and report anything that would mislead a viewer. */
async function inspectPage(page, shot) {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(String(error.message || error).slice(0, 300)));
  const rendered = await page.evaluate(() => {
    const h1 = document.querySelector("h1");
    const brokenImages = Array.from(document.images)
      .filter((image) => image.getAttribute("src") && image.complete && image.naturalWidth === 0)
      .map((image) => image.getAttribute("src"));
    const placeholders = document.body.innerText.match(/lorem ipsum|TODO:|undefined|NaN/gi) || [];
    return {
      title: document.title,
      h1: (h1?.textContent || "").trim().replace(/\s+/g, " "),
      bodyText: (document.body.innerText || "").slice(0, 20000),
      brokenImages,
      placeholders: [...new Set(placeholders.map((p) => p.toLowerCase()))],
      overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      errorSurface: document.body.innerText.includes("Application error"),
      consentVisible: Boolean(document.querySelector(".legal-consent")),
    };
  });
  const problems = [];
  if (rendered.errorSurface) problems.push("application error screen rendered");
  if (!rendered.h1 && shot.ready !== "body") problems.push("no h1 heading rendered");
  if (shot.expect && !shot.expect.test(rendered.bodyText)) problems.push(`expected content ${shot.expect} not found`);
  if (rendered.brokenImages.length) problems.push(`broken images: ${rendered.brokenImages.join(", ")}`);
  if (rendered.overflowPx > 1) problems.push(`horizontal overflow ${rendered.overflowPx}px`);
  if (rendered.placeholders.length) problems.push(`placeholder text: ${rendered.placeholders.join(", ")}`);
  if (pageErrors.length) problems.push(`page error: ${pageErrors.join(" | ")}`);
  return { rendered, problems, pageErrors };
}

/** Drive the real booking form to its confirmation screen. */
async function completeBooking(page) {
  // Today can have no remaining slots (minimum notice). Walk forward through
  // open days until one offers times, which is what a guest would do.
  const days = page.locator(".booking-calendar button:not([disabled])[aria-label]");
  await days.first().waitFor({ state: "visible", timeout: 15000 });
  const count = await days.count();
  let found = false;
  for (let index = 1; index < count && index < 12 && !found; index += 1) {
    await days.nth(index).click();
    await sleep(900);
    if (await page.getByRole("button", { name: /^\d{1,2}:\d{2}\s?(AM|PM)$/i }).count()) found = true;
  }
  if (!found) throw new Error("no bookable day offered a time slot in the next two weeks");
  const slot = page.getByRole("button", { name: /^\d{1,2}:\d{2}\s?(AM|PM)$/i }).first();
  await slot.waitFor({ state: "visible", timeout: 15000 });
  await slot.click();
  await page.locator('input[placeholder="Alex Morgan"]').fill("Robin Vale");
  await page.locator('input[placeholder="alex@example.com"]').fill("robin.vale@example.com");
  const phone = page.locator('input[placeholder="+1 (555) 123-4567"]');
  if (await phone.count()) await phone.fill("+1 503 555 0121");
  await page.getByRole("button", { name: "Confirm appointment", exact: true }).click();
  await page.getByText(/on the calendar/i).first().waitFor({ state: "visible", timeout: 20000 });
  await sleep(300);
}

/** Show the calendar month, which reads better than a single week. */
async function showCalendarMonth(page) {
  const view = page.getByLabel("Calendar view");
  await view.waitFor({ state: "visible", timeout: 15000 });
  await view.selectOption("month");
  await sleep(700);
}

/** Pick an open day so the booking page shows real times, without booking. */
async function selectBookingDay(page) {
  const days = page.locator(".booking-calendar button:not([disabled])[aria-label]");
  await days.first().waitFor({ state: "visible", timeout: 15000 });
  const count = await days.count();
  for (let index = 1; index < count && index < 12; index += 1) {
    await days.nth(index).click();
    await sleep(900);
    if (await page.getByRole("button", { name: /^\d{1,2}:\d{2}\s?(AM|PM)$/i }).count()) return;
  }
  throw new Error("no bookable day offered a time slot in the next two weeks");
}

/** Open the first conversation so the inbox shows a real thread. */
async function openFirstConversation(page) {
  const thread = page.locator(".inbox-thread").first();
  await thread.waitFor({ state: "visible", timeout: 15000 });
  await thread.click();
  await page.getByText("Select a conversation").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await sleep(400);
}

/** Open a client with history so the CRM detail view shows real activity. */
async function openFirstCustomer(page) {
  const preferred = page.locator("table.client-table tbody tr.clickable").filter({ hasText: "Sam Rivera" });
  const row = (await preferred.count()) ? preferred.first() : page.locator("table.client-table tbody tr.clickable").first();
  await row.waitFor({ state: "visible", timeout: 15000 });
  await row.click();
  await page.locator("table.client-table").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await sleep(300);
}

if (flag("dry")) {
  for (const shot of shots) console.log(`${shot.feature} ${shot.slug} ${shot.route}`);
  console.log(`${shots.length} shot definitions, ${Object.keys(VIEWPORTS).length} viewports.`);
  process.exit(0);
}

// ── Sign in to the demo workspace ───────────────────────────────────────────
const credentials = demoCredentials();
const browser = await chromium.launch();
const authContext = await browser.newContext({ baseURL: ORIGIN });
const signIn = await authContext.request.post("/api/auth", {
  headers: { origin: ORIGIN },
  data: { action: "sign-in", email: credentials.email, password: credentials.password },
});
if (signIn.status() !== 200) {
  await browser.close();
  throw new Error(`Demo sign-in failed (${signIn.status()}). Run scripts/marketing/seed-demo.mjs first.`);
}
const storageState = await authContext.storageState();
fs.mkdirSync(reportsRoot, { recursive: true });

const startedAt = new Date();
console.log(`Capturing ${shots.length} shots from ${ORIGIN}\n`);

for (const shot of shots) {
  const viewports = shot.viewports.filter((key) => !viewportFilter || viewportFilter.includes(key));
  for (const viewportKey of viewports) {
    const viewport = VIEWPORTS[viewportKey];
    const dir = path.join(screenshotsRoot, viewport.kind, shot.feature);
    fs.mkdirSync(dir, { recursive: true });
    const base = `${shot.slug}-${viewport.width}x${viewport.height}`;
    const viewportFile = path.join(dir, `${base}.png`);
    const fullFile = path.join(dir, `${base}-full-page.png`);
    const wantsFull = shot.fullPage && ["desktop-1440", "desktop-1920", "mobile-390"].includes(viewportKey);

    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.scale,
      isMobile: viewport.isMobile,
      hasTouch: viewport.isMobile,
      locale: "en-US",
      timezoneId: DEMO.timezone,
      colorScheme: "light",
      reducedMotion: "reduce",
      storageState: shot.public ? undefined : storageState,
    });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300));
    });
    const attempt = {
      feature: shot.feature,
      slug: shot.slug,
      route: shot.route,
      viewport: viewportKey,
      size: `${viewport.width}x${viewport.height}`,
      startedAt: humanDate(),
      status: "pending",
    };

    try {
      const response = await page.goto(ORIGIN + shot.route, { waitUntil: "domcontentloaded", timeout: 45000 });
      attempt.httpStatus = response?.status() ?? 0;
      if (!response || response.status() !== 200) throw new Error(`HTTP ${attempt.httpStatus}`);

      if (!shot.public) {
        await page.locator("h1").first().waitFor({ state: "visible", timeout: 20000 });
      }
      // The analytics notice can cover form controls, so answer it before any
      // interaction. This is a real user choice, not a CSS override.
      await dismissConsent(page);
      if (shot.action === "complete-booking") await completeBooking(page);
      if (shot.action === "open-first-customer") await openFirstCustomer(page);
      if (shot.action === "open-first-conversation") await openFirstConversation(page);
      if (shot.action === "select-booking-day") await selectBookingDay(page);
      if (shot.action === "calendar-month") await showCalendarMonth(page);

      await settlePage(page);
      const { rendered, problems } = await inspectPage(page, shot);
      attempt.h1 = rendered.h1 || rendered.title;
      attempt.consoleErrors = consoleErrors;
      if (problems.length) throw new Error(problems.join("; "));

      await page.screenshot({ path: viewportFile, animations: "disabled" });
      const files = [path.relative(ASSETS_DIR, viewportFile)];
      if (shot.component) {
        const element = page.locator(shot.component).first();
        await element.waitFor({ state: "visible", timeout: 15000 });
        const componentFile = path.join(dir, `${base}-component.png`);
        await element.screenshot({ path: componentFile, animations: "disabled" });
        files.push(path.relative(ASSETS_DIR, componentFile));
      }
      if (wantsFull) {
        await page.screenshot({ path: fullFile, fullPage: true, animations: "disabled" });
        files.push(path.relative(ASSETS_DIR, fullFile));
      }
      attempt.files = files;
      attempt.status = "captured";
      console.log(`captured  ${shot.slug.padEnd(24)} ${viewportKey}`);
    } catch (error) {
      attempt.status = "failed";
      attempt.error = String(error.message || error).split("\n")[0].slice(0, 300);
      attempt.consoleErrors = consoleErrors;
      failures.push(attempt);
      console.log(`FAILED    ${shot.slug.padEnd(24)} ${viewportKey} — ${attempt.error}`);
    } finally {
      attempts.push(attempt);
      await context.close();
    }
  }
}

await authContext.close();
await browser.close();

// The booking-confirmation capture creates one real appointment. Remove it so a
// later run starts from the same clean demo workspace.
if (process.env.DATABASE_URL) {
  try {
    const { default: pg } = await import("pg");
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    await db.query("DELETE FROM public.bookings WHERE guest_email=$1", ["robin.vale@example.com"]);
    await db.query("DELETE FROM public.contacts WHERE email=$1", ["robin.vale@example.com"]);
    await db.end();
  } catch (error) {
    console.log(`(demo cleanup skipped: ${String(error.message).slice(0, 120)})`);
  }
}

// ── Reports ─────────────────────────────────────────────────────────────────
const captured = attempts.filter((attempt) => attempt.status === "captured");
const byFeature = new Map();
for (const attempt of captured) byFeature.set(attempt.feature, (byFeature.get(attempt.feature) || 0) + 1);

const inventoryLines = [
  "# Screenshot inventory",
  "",
  `Generated ${humanDate()} from a local isolated build at ${ORIGIN}.`,
  "",
  `Every image below comes from the running application. The demo workspace is fictional: business "${DEMO.company}", owner "${DEMO.ownerName}", customers at \`@example.com\` and 555 phone numbers.`,
  "",
  "Screenshots are stored per device class and feature: `Screenshots/<Desktop|Tablet|Mobile>/<Feature>/`. Viewport captures end with their pixel size; full-page captures add `-full-page` and element captures add `-component`.",
  "",
  `**${captured.length} images captured** across ${byFeature.size} feature areas.`,
  "",
  "| Feature | Device | Viewport | File | Screen heading |",
  "| --- | --- | --- | --- | --- |",
];
for (const attempt of captured) {
  const [viewportFile] = attempt.files;
  inventoryLines.push(
    `| ${attempt.feature} | ${attempt.viewport.split("-")[0]} | ${attempt.size} | [${path.basename(viewportFile)}](${viewportFile.replace(/ /g, "%20")}) | ${(attempt.h1 || "").replace(/\|/g, "/")} |`,
  );
}

const resultLines = [
  "# Capture results",
  "",
  `Started ${humanDate(startedAt)}. Finished ${humanDate()}. Origin: ${ORIGIN}.`,
  "",
  `- Attempts: ${attempts.length}`,
  `- Captured: ${captured.length}`,
  `- Failed: ${failures.length}`,
  "",
  "## Checks applied to every screenshot",
  "",
  "- HTTP status is 200 and the expected heading renders.",
  "- Expected feature text is present on the page.",
  "- No broken images, placeholder text or application-error screen.",
  "- No horizontal overflow at the viewport width.",
  "- No uncaught page errors; console errors are listed per capture.",
  "- Fonts, images and animations settle before the shutter.",
  "- The analytics consent notice is declined through the real button, not hidden by CSS.",
  "",
  "## Per capture",
  "",
  "| Feature | Viewport | Status | Heading | Console errors |",
  "| --- | --- | --- | --- | --- |",
];
for (const attempt of attempts) {
  const status = attempt.status === "captured" ? "captured" : `failed — ${attempt.error}`;
  resultLines.push(
    `| ${attempt.feature} (${attempt.slug}) | ${attempt.viewport} | ${status} | ${(attempt.h1 || "—").replace(/\|/g, "/")} | ${attempt.consoleErrors?.length || 0} |`,
  );
}

const failedLines = [
  "# Failed captures",
  "",
  failures.length
    ? `${failures.length} capture(s) failed and were recorded instead of saved.`
    : "None. Every attempted capture passed its checks.",
  "",
];
if (failures.length) {
  failedLines.push("| Feature | Viewport | Route | Reason |", "| --- | --- | --- | --- |");
  for (const failure of failures) {
    failedLines.push(
      `| ${failure.feature} (${failure.slug}) | ${failure.viewport} | \`${failure.route}\` | ${String(failure.error).replace(/\|/g, "/")} |`,
    );
  }
  failedLines.push(
    "",
    "A failed capture means the screen did not meet the quality checks above. Do not use an older file for that screen without checking that it still matches the application.",
  );
}

fs.mkdirSync(reportsRoot, { recursive: true });
fs.writeFileSync(path.join(reportsRoot, "Screenshot-Inventory.md"), inventoryLines.join("\n") + "\n");
fs.writeFileSync(path.join(reportsRoot, "Capture-Results.md"), resultLines.join("\n") + "\n");
fs.writeFileSync(path.join(reportsRoot, "Failed-Captures.md"), failedLines.join("\n") + "\n");
fs.writeFileSync(
  path.join(reportsRoot, "capture-results.json"),
  JSON.stringify({ origin: ORIGIN, startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), attempts }, null, 2) + "\n",
);

console.log(`\n${captured.length} captured, ${failures.length} failed.`);
console.log(`Reports: ${path.relative(process.cwd(), reportsRoot)}`);
