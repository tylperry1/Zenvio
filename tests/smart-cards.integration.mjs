import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { Pool } from "pg";
import { chromium } from "playwright";
import { grantFixturePlan } from "./support/fixtures.mjs";
import { declineAnalytics } from "./support/analytics-consent.mjs";

const origin = process.env.TEST_APP_URL;
const database = process.env.TEST_DATABASE_URL;
const loopback = ["localhost", "127.0.0.1"];
if (!origin || !database || ![origin, database].every((url) => loopback.includes(new URL(url).hostname))) {
  throw new Error("Run only against the disposable localhost fixture.");
}
// NFC redirects emit absolute Location against NEXT_PUBLIC_APP_URL (fallback gozenvio.com).
const publicOrigin = (process.env.NEXT_PUBLIC_APP_URL || "https://gozenvio.com").replace(/\/$/, "");
const appLocation = (path) => new URL(path, publicOrigin + "/").toString();
const pool = new Pool({ connectionString: database });
const nonce = randomBytes(6).toString("hex");
const slug = `smart-${nonce}`;
const password = "Fixture-password-smart-card-839!";
const ownerEmail = `smart-owner-${nonce}@example.com`;
const leadEmail = `smart-lead-${nonce}@example.com`;
async function request(path, input, cookie, requestOrigin = origin) {
  return fetch(origin + path, {
    method: input ? "POST" : "GET",
    redirect: "manual",
    headers: {
      Origin: requestOrigin,
      ...(input && { "Content-Type": "application/json" }),
      ...(cookie && { Cookie: cookie }),
    },
    body: input && JSON.stringify(input),
  });
}
async function account(email) {
  const result = await request("/api/auth", { action: "sign-up", acceptTerms: true, name: "Card Fixture", email, password });
  assert.equal(result.status, 200, await result.text());
  return result.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
}
const profile = { action: "save-profile", slug, display_name: "Card Fixture", phone: "+1 513 555 0100", show_phone: false, capture_leads: true };

try {
  const owner = await account(ownerEmail);
  // Identity analytics is a Professional surface; give the fixture a real
  // active subscription row instead of bypassing the plan gate.
  await grantFixturePlan(pool, ownerEmail);
  const other = await account(`smart-other-${nonce}@example.com`);
  for (const provider of ["apple", "google"]) {
    const endpoint = `/api/smart-profiles/wallet/${provider}?id=${crypto.randomUUID()}`;
    assert.equal((await request(endpoint, {}, owner, "https://other.example")).status, 403);
    assert.equal((await request(endpoint, {})).status, 401);
    assert.equal((await request(endpoint, {}, owner)).status, 404);
  }
  const created = await request("/api/smart-profiles", profile, owner);
  assert.equal(created.status, 200);
  const { id } = await created.json();
  assert.equal((await request(`/p/${slug}/vcard`)).status, 404);
  assert.equal((await request("/api/smart-profiles", { ...profile, id, published: true }, other)).status, 404);
  assert.equal((await request("/api/smart-profiles", { ...profile, id, slug: "changed-slug", published: true }, owner)).status, 200);
  const vcard = await request(`/p/${slug}/vcard`);
  assert.equal(vcard.status, 200);
  assert.doesNotMatch(await vcard.text(), /TEL/);
  const svg = await request(`/p/${slug}/qr`);
  assert.equal(svg.status, 200);
  assert.match(await svg.text(), /<svg/);
  const png = await request(`/p/${slug}/qr?format=png`);
  assert.equal(png.status, 200);
  assert.equal(Buffer.from(await png.arrayBuffer()).subarray(0, 8).toString("hex"), "89504e470d0a1a0a");

  const lead = { name: "Visitor", email: leadEmail, consent: true };
  assert.equal((await request(`/p/${slug}/lead`, lead, undefined, "https://other.example")).status, 403);
  assert.equal((await request(`/p/${slug}/lead`, { ...lead, consent: false })).status, 400);
  for (let attempt = 0; attempt < 2; attempt++) assert.equal((await request(`/p/${slug}/lead`, lead)).status, 200);
  const { rows } = await pool.query(
    `SELECT c.name FROM private.smart_profile_leads l JOIN public.contacts c ON c.id=l.contact_id
      JOIN public."user" u ON u.id=c.user_id WHERE u.email=$1 AND c.email=$2`, [ownerEmail, leadEmail],
  );
  assert.deepEqual(rows, [{ name: "Visitor" }]);
  const analytics = await (await request("/api/smart-profiles?days=7", undefined, owner)).json();
  assert.ok(analytics.engagement.some((event) => event.profile_id === id && event.action === "lead" && event.total === 1));
  const registration = await request("/api/smart-profiles", { action: "create-card", profileId: id }, owner);
  assert.equal(registration.status, 200);
  const { token } = await registration.json();
  assert.equal((await request(`/c/${token}`)).headers.get("location"), appLocation("/c/inactive"));
  const cards = await (await request("/api/smart-profiles", undefined, owner)).json();
  const card = cards.cards.find((item) => item.token === token);
  const activation = { action: "update-card", id: card.id, profileId: id, status: "active" };
  assert.equal((await request("/api/smart-profiles", activation, owner)).status, 409);
  assert.equal((await request("/api/smart-profiles", { ...activation, confirmEncoding: true }, owner)).status, 200);
  // Card resolves to the live canonical slug (not a prior redirect) and marks from=c to avoid double-count.
  assert.equal((await request(`/c/${token}`)).headers.get("location"), appLocation("/p/changed-slug?via=card&from=c"));

  assert.equal((await request("/api/smart-profiles",{action:"card-destination",id:card.id,destinationKind:"review",destinationUrl:"https://g.page/r/test/review"},other)).status,404);
  assert.equal((await request("/api/smart-profiles",{action:"card-destination",id:card.id,destinationKind:"review",destinationUrl:"javascript:alert(1)"},owner)).status,400);
  assert.equal((await request("/api/smart-profiles",{action:"card-destination",id:card.id,destinationKind:"review",destinationUrl:"https://g.page/r/test/review"},owner)).status,200);
  assert.equal((await request(`/c/${token}`)).headers.get("location"),"https://g.page/r/test/review");
  assert.equal((await request("/api/smart-profiles",{action:"card-destination",id:card.id,destinationKind:"booking"},owner)).status,200);
  {
    // Untagged physical taps attribute as smart-card; NFC Studio programs ?src=nfc separately.
    const booking = new URL((await request(`/c/${token}`)).headers.get("location"));
    assert.equal(booking.origin, new URL(publicOrigin).origin);
    assert.match(booking.pathname + booking.search, /^\/book\/[^?]+\?src=smart-card$/);
    const nfc = new URL((await request(`/c/${token}?src=nfc`)).headers.get("location"));
    assert.match(nfc.pathname + nfc.search, /^\/book\/[^?]+\?src=nfc$/);
  }
  assert.equal((await request("/api/smart-profiles",{action:"card-destination",id:card.id,destinationKind:"profile"},owner)).status,200);
  await mkdir("test-results", { recursive: true });
  const browser = await chromium.launch();
  try {
    const workspaceContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      extraHTTPHeaders: { Cookie: owner },
    });
    await declineAnalytics(workspaceContext);
    const workspace = await workspaceContext.newPage();
    await workspace.goto(`${origin}/app/smart-cards`);
    await workspace.getByRole("heading", { name: "Wallet & sharing" }).waitFor();
    assert.equal(await workspace.getByText("Setup pending", { exact: true }).count(), 2);
    assert.equal(await workspace.getByRole("link", { name: "Download your QR code" }).count(), 1);
    assert.equal(await workspace.getByRole("button", { name: "Add to Apple Wallet" }).count(), 0);
    await workspace.goto(`${origin}/app/marketing?tab=nfc`);
    await workspace.getByRole("heading",{name:"Programmable NFC products"}).waitFor();
    await workspace.screenshot({path:"test-results/marketing-nfc-mobile.png",fullPage:true});
    await workspace.getByRole("link",{name:"Manage NFC products"}).click();
    const tapDestination = workspace.getByText("Program tap destination",{exact:true});
    await tapDestination.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await tapDestination.click();
    await workspace.getByLabel("Tap opens",{exact:true}).selectOption("review");
    await workspace.getByLabel("HTTPS destination",{exact:true}).fill("https://g.page/r/test/review");
    await workspace.getByRole("button",{name:"Save tap destination",exact:true}).click();
    await workspace.getByText("Tap destination saved. The encoded link stays the same.",{exact:true}).waitFor();
    await workspace.screenshot({path:"test-results/nfc-programming-mobile.png",fullPage:true});
    await workspace.close();

    for (const [label, width, height] of [["desktop", 1366, 900], ["mobile", 390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height } });
      assert.equal((await page.goto(`${origin}/p/${slug}`)).status(), 200);
      assert.equal(await page.getByRole("heading", { name: "Card Fixture", exact: true }).count(), 1);
      assert.equal(await page.getByRole("link", { name: "Save contact" }).count(), 1);
      assert.equal(await page.getByRole("button", { name: "Share my details" }).count(), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await page.screenshot({ path: `test-results/smart-card-${label}.png`, fullPage: true });
      await page.close();
    }
  } finally {
    await browser.close();
  }
  assert.equal((await request("/api/smart-profiles", { action: "archive-profile", id }, owner)).status, 200);
  assert.equal((await request(`/c/${token}`)).headers.get("location"), appLocation("/c/inactive"));
  assert.equal((await request(`/p/${slug}/lead`, lead)).status, 404);
  assert.equal((await request(`/p/${slug}/qr`)).status, 404);
  assert.equal((await request("/api/smart-profiles", profile, other)).status, 409);
  console.log("Smart Card publication, tenant isolation, QR, vCard, NFC, CRM, analytics and responsive browser checks passed.");
} finally {
  await pool.end();
}
