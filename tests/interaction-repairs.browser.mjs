// Local isolated fixture suite. Requires TEST_APP_URL, the fixture owner/member
// accounts, and a disposable database. Never point this at production.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright";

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

async function signedIn(email, setup) {
  const context = await browser.newContext();
  // The analytics notice is also role=dialog; answer it up front so the modal
  // locators below resolve to one element.
  await context.addInitScript(() => {
    try {
      localStorage.setItem("zenvio_analytics_consent", "denied");
      localStorage.setItem("zenvio_analytics_optout", "1");
    } catch {}
  });
  if (setup) await context.addInitScript(setup);
  const response = await context.request.post(origin + "/api/auth", {
    headers: { Origin: origin },
    data: { action: "sign-in", email, password },
  });
  assert.equal(response.status(), 200, `sign in ${email}`);
  return context;
}

try {
  const adminContext = await signedIn("owner@example.com");
  const memberContext = await signedIn("alice@example.com");
  const admin = await adminContext.newPage();
  const member = await memberContext.newPage();
  for (const page of [admin, member]) page.on("pageerror", (error) => errors.push(error.message));

  // 1. A real supplier create action: fills the drawer, submits, persists, and confirms.
  await admin.goto(origin + "/admin/suppliers");
  await admin.getByRole("heading", { name: "Suppliers & pricing", exact: true }).waitFor();
  await admin.getByRole("button", { name: "Add supplier", exact: true }).first().click();
  const supplierDrawer = admin.getByRole("dialog");
  const supplierName = `Browser Repair ${Date.now()}`;
  await supplierDrawer.getByLabel("Name", { exact: true }).fill(supplierName);
  await supplierDrawer.getByRole("button", { name: "Add supplier", exact: true }).click();
  await admin.getByText("Supplier added.", { exact: true }).waitFor();
  await supplierDrawer.waitFor({ state: "hidden" });
  assert.match(await admin.locator("body").innerText(), new RegExp(supplierName));
  await admin.getByRole("row", { name: new RegExp(supplierName) }).click();
  const savedDrawer = admin.getByRole("dialog");
  await savedDrawer.getByRole("button", { name: "Save details", exact: true }).click();
  await savedDrawer.getByText("Supplier details saved.", { exact: true }).waitFor();
  await savedDrawer.getByRole("button", { name: "Close", exact: true }).last().click();
  await savedDrawer.waitFor({ state: "hidden" });

  // 2. Team invite failure stays inside the modal, and Cancel still closes it.
  await admin.goto(origin + "/admin/team");
  await admin.getByRole("button", { name: "Add employee", exact: true }).click();
  const teamDialog = admin.getByRole("dialog", { name: "Add a Zenvio employee" });
  await teamDialog.getByLabel("Full name", { exact: true }).fill("Browser Invite");
  await teamDialog.getByLabel("Work email", { exact: true }).fill("browser-invite@example.com");
  await admin.route("**/api/admin/team", async (route) => {
    if (route.request().method() === "POST") {
      return route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Invite service unavailable." }),
      });
    }
    return route.continue();
  });
  await teamDialog.getByRole("button", { name: "Add employee", exact: true }).click();
  await teamDialog.getByRole("alert").filter({ hasText: "Invite service unavailable." }).waitFor();
  await teamDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await teamDialog.waitFor({ state: "hidden" });
  await admin.unroute("**/api/admin/team");

  // 3. CSV export uses the checked fetch path, downloads content, and confirms.
  await admin.goto(origin + "/admin/operations?section=users");
  const downloadPromise = admin.waitForEvent("download");
  await admin.getByRole("button", { name: "Export CSV", exact: true }).click();
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /\.csv$/);
  const csv = await fs.readFile(await download.path(), "utf8");
  assert.match(csv, /alice@example\.com/);
  await admin.getByText("User CSV exported.", { exact: true }).waitFor();

  // 4. The sign-out confirmation can be cancelled without changing the session.
  await admin.getByRole("row", { name: /Alice Fixture/ }).click();
  await admin.getByRole("button", { name: "Sign out everywhere", exact: true }).click();
  const revokeDialog = admin.getByRole("dialog", { name: /Sign Alice Fixture out everywhere/ });
  await revokeDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await revokeDialog.waitFor({ state: "hidden" });

  // 5. Support load failure shows an error; Retry recovers once the fixture responds.
  let supportFail = true;
  await member.route("**/api/support", async (route) => {
    if (supportFail && route.request().method() === "GET" && new URL(route.request().url()).pathname === "/api/support") {
      return route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Support fixture unavailable." }),
      });
    }
    return route.continue();
  });
  await member.goto(origin + "/app/support");
  const supportError = member.getByText("Support fixture unavailable.");
  await supportError.waitFor();
  supportFail = false;
  await member.getByRole("button", { name: "Retry", exact: true }).click();
  await supportError.waitFor({ state: "hidden" });
  await member.unroute("**/api/support");

  // 6. Calendar filter failure is non-blocking and Retry filters recovers.
  let teamsFail = true;
  await member.route("**/api/teams", async (route) => {
    if (teamsFail && route.request().method() === "GET") {
      return route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Teams fixture unavailable." }),
      });
    }
    return route.continue();
  });
  await member.goto(origin + "/app/calendar");
  const teamsError = member.getByText("Teams fixture unavailable.");
  await teamsError.waitFor();
  const calendarDate = member.getByLabel("Go to date");
  await calendarDate.fill("2025-06-15");
  teamsFail = false;
  await member.getByRole("button", { name: "Retry filters", exact: true }).click();
  await teamsError.waitFor({ state: "hidden" });
  assert.equal(await calendarDate.inputValue(), "2025-06-15", "retrying filters must not reset the selected date");
  await member.unroute("**/api/teams");

  // 7. Marketing copy success and unavailable-clipboard failure are both visible.
  const copySuccess = await signedIn("alice@example.com");
  await copySuccess.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  const copyPage = await copySuccess.newPage();
  copyPage.on("pageerror", (error) => errors.push(error.message));
  await copyPage.goto(origin + "/app/marketing");
  await copyPage.getByRole("button", { name: "Copy", exact: true }).first().click();
  await copyPage.getByRole("button", { name: "Copied", exact: true }).first().waitFor();

  const copyFailure = await signedIn("alice@example.com", () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => { throw new Error("denied"); } },
    });
    document.execCommand = () => false;
  });
  const copyErrorPage = await copyFailure.newPage();
  copyErrorPage.on("pageerror", (error) => errors.push(error.message));
  await copyErrorPage.goto(origin + "/app/marketing");
  await copyErrorPage.getByRole("button", { name: "Copy", exact: true }).first().click();
  await copyErrorPage.getByText("Couldn’t copy automatically. Select the link and copy it.", { exact: true }).waitFor();

  // 8. Public profile share cancellation and clipboard failure are visible, not silent.
  const profile = await memberContext.request.post(origin + "/api/smart-profiles", {
    headers: { Origin: origin },
    data: {
      action: "save-profile",
      slug: "alice-browser-repair",
      display_name: "Alice Browser Repair",
      published: true,
      visibility: "public",
      show_booking: true,
    },
  });
  assert.ok([200, 409].includes(profile.status()), await profile.text());

  const shareFailure = await signedIn("alice@example.com", () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => { throw new Error("denied"); } },
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async () => { throw new DOMException("cancelled", "AbortError"); },
    });
    document.execCommand = () => false;
  });
  const profilePage = await shareFailure.newPage();
  profilePage.on("pageerror", (error) => errors.push(error.message));
  await profilePage.goto(origin + "/p/alice-browser-repair");
  await profilePage.getByRole("heading", { name: "Alice Browser Repair", exact: true }).waitFor();
  await profilePage.getByRole("button", { name: "Share profile", exact: true }).click();
  await profilePage.getByRole("status").filter({ hasText: "Share cancelled." }).waitFor();
  await profilePage.getByRole("button", { name: "Copy link", exact: true }).click();
  await profilePage.getByRole("status").filter({ hasText: "Couldn’t copy the link." }).waitFor();

  // 9. Create & sync reports the refusal beside the form, protects the button, and retries idempotently.
  // The coupon POST is intercepted so this suite can never create a real Stripe coupon, even if the
  // local app happens to have live credentials.
  const couponPage = await adminContext.newPage();
  couponPage.on("pageerror", (error) => errors.push(error.message));
  const couponPosts = [];
  const couponRefusal = "Isolated fixture refused the coupon mutation.";
  await couponPage.route("**/api/admin/billing", async (route) => {
    if (route.request().method() === "POST" && route.request().postData()?.includes('"action":"coupon"')) {
      couponPosts.push(JSON.parse(route.request().postData()));
      await new Promise((resolve) => setTimeout(resolve, 500));
      return route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: couponRefusal }),
      });
    }
    return route.continue();
  });
  await couponPage.goto(origin + "/admin/billing?tab=coupons");
  await couponPage.getByRole("heading", { name: "Billing & revenue", exact: true }).waitFor();
  const couponCode = `QA-BTN-${Date.now()}`;
  await couponPage.locator("#bc-code").fill(couponCode);
  await couponPage.locator("#bc-name").fill("Browser repair coupon");
  await couponPage.locator("#bc-duration").selectOption("once");
  await couponPage.locator("#bc-limit").fill("3");
  await couponPage.locator("#bc-coupon-reason").fill("Browser interaction repair test");
  const createButton = couponPage.locator("form.bc-form button[type=submit]");
  const createResponse = couponPage.waitForResponse(
    (response) => response.url().endsWith("/api/admin/billing") && response.request().method() === "POST",
  );
  await createButton.click();
  assert.equal(await createButton.isDisabled(), true, "submit button must be disabled while the request is in flight");
  const first = await createResponse;
  assert.equal(first.status(), 409);
  const firstBody = await first.json();
  assert.equal(firstBody.error, couponRefusal);
  await couponPage.locator("form.bc-form").getByText(couponRefusal, { exact: true }).waitFor();
  await couponPage.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Create & sync to Stripe"));
    return button instanceof HTMLButtonElement && !button.disabled;
  });
  assert.equal(await createButton.isEnabled(), true);

  const retry = couponPage.getByRole("button", { name: "Retry the same operation", exact: true });
  const retryResponse = couponPage.waitForResponse(
    (response) => response.url().endsWith("/api/admin/billing") && response.request().method() === "POST",
  );
  await retry.click();
  const second = await retryResponse;
  assert.equal(second.status(), 409);
  assert.equal(couponPosts.length, 2, "the coupon action must be sent exactly once per attempt");
  assert.equal(typeof couponPosts[0].operationId, "string", "coupon actions need an operation ID");
  assert.equal(
    couponPosts[0].operationId,
    couponPosts[1].operationId,
    "retrying must reuse the original operation ID instead of creating a new coupon operation",
  );
  const catalog = await (await adminContext.request.get(origin + "/api/admin/billing")).json();
  assert.ok(
    (catalog.coupons || []).filter((coupon) => coupon.code === couponCode).length <= 1,
    "a retried coupon must not create a duplicate local row",
  );

  assert.deepEqual(errors, []);
  console.log("PASS repaired interactions: supplier, team modal, CSV, revoke cancel, support retry, calendar retry, marketing copy, profile share/copy, coupon create/retry");
} finally {
  await browser.close();
}
