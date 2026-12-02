import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as matrix from "../src/lib/feature-matrix.mjs";

const read = (file) => fs.readFileSync(file, "utf8");

test("plan ranks resolve current and retired plan ids", () => {
  assert.equal(matrix.planRank("free"), 0);
  assert.equal(matrix.planRank("starter"), 1);
  assert.equal(matrix.planRank("individual"), 1);
  assert.equal(matrix.planRank("professional"), 2);
  assert.equal(matrix.planRank("pro"), 2);
  assert.equal(matrix.planRank("business"), 3);
  assert.equal(matrix.planRank("team"), 3);
  assert.equal(matrix.planRank("teams"), 3);
  assert.equal(matrix.planRank("enterprise"), 4);
  assert.equal(matrix.planRank("unknown-plan"), 0);
});

test("free workspaces never receive Professional or Team features", () => {
  assert.equal(matrix.featureAllowed("free", "reviews"), false);
  assert.equal(matrix.featureAllowed("starter", "reviews"), false);
  assert.equal(matrix.featureAllowed("professional", "reviews"), true);
  assert.equal(matrix.featureAllowed("business", "reviews"), true);
  assert.equal(matrix.featureAllowed("enterprise", "reviews"), true);

  assert.equal(matrix.featureAllowed("starter", "teamWorkspace"), false);
  assert.equal(matrix.featureAllowed("professional", "teamRoles"), false);
  assert.equal(matrix.featureAllowed("teams", "teamWorkspace"), true);
  assert.equal(matrix.featureAllowed("business", "teamRoles"), true);
});

test("Professional surfaces stay closed to free and Starter workspaces", () => {
  for (const id of ["reviews", "advancedPortal", "growthTools", "campaigns", "analytics"]) {
    assert.equal(matrix.featureAllowed("free", id), false, `free ${id}`);
    assert.equal(matrix.featureAllowed("starter", id), false, `starter ${id}`);
    assert.equal(matrix.featureAllowed("professional", id), true, `professional ${id}`);
    assert.equal(matrix.featureAllowed("business", id), true, `business ${id}`);
  }
});

test("Starter includes its own surfaces but not Professional ones", () => {
  for (const id of ["documents", "automations", "videoMeetings", "textMessages"]) {
    assert.equal(matrix.featureAllowed("free", id), false, `free ${id}`);
    assert.equal(matrix.featureAllowed("starter", id), true, `starter ${id}`);
    assert.equal(matrix.featureAllowed("professional", id), true, `professional ${id}`);
  }
  assert.equal(matrix.featureAllowed("starter", "aiAssistant"), false);
  assert.equal(matrix.featureAllowed("professional", "aiAssistant"), true);
  for (const id of ["bookings", "calendarSync", "contacts", "email", "storage"]) {
    assert.equal(matrix.featureAllowed("free", id), true, `free ${id}`);
  }
});

test("the access map and matrix agree for every plan", () => {
  for (const plan of ["free", "starter", "professional", "business", "enterprise", "team"]) {
    const access = matrix.featureAccess(plan);
    const rows = matrix.featureMatrix(plan);
    assert.equal(rows.length, matrix.FEATURES.length);
    for (const row of rows) {
      assert.equal(access[row.id], row.allowed, `${plan}:${row.id}`);
      assert.equal(row.allowed, matrix.featureAllowed(plan, row.id));
    }
  }
});

test("the matrix is complete and every feature names a real enforcement", () => {
  assert.equal(new Set(matrix.FEATURES.map((f) => f.id)).size, matrix.FEATURES.length);
  const enforcement = new Set(["capacity", "allowance", "plan"]);
  for (const feature of matrix.FEATURES) {
    assert.ok(matrix.PLAN_RANK[feature.minimumPlan] !== undefined, feature.id);
    assert.ok(enforcement.has(feature.enforcement), feature.id);
    assert.ok(feature.control.length > 0, feature.id);
    assert.ok(feature.label.length > 0, feature.id);
  }
  assert.equal(matrix.featureById("nope"), null);
  assert.equal(matrix.featureAllowed("enterprise", "nope"), false);
});

test("unimplemented paid surfaces are disclosed instead of silently claimed", () => {
  assert.ok(matrix.PENDING_PLAN_GATES.length > 0);
  for (const gate of matrix.PENDING_PLAN_GATES) {
    assert.ok(matrix.PLAN_RANK[gate.intendedPlan] !== undefined, gate.id);
    assert.ok(gate.surface.length > 20, gate.id);
    assert.equal(matrix.featureById(gate.id), null, "a pending gate is not enforced");
  }
});

test("the review request route enforces the plan gate on the server", () => {
  const route = read("src/app/api/reviews/route.ts");
  assert.match(route, /requireFeature\(owner, "reviews"\)/);
  assert.match(route, /featureAllowed\(plan, "reviews"\)/);
  const entitlements = read("src/lib/entitlements.ts");
  assert.match(entitlements, /export async function requireFeature/);
  assert.match(entitlements, /featureAccess\(effective\)/);
  assert.doesNotMatch(entitlements, /paidEnrollmentEnabled/);
});

test("portal, growth and assistant routes gate before doing provider work", () => {
  assert.match(read("src/app/api/portal/links/route.ts"), /requireFeature\(user\.id, "advancedPortal"\)/);
  assert.match(read("src/app/api/growth/offers/route.ts"), /requireFeature\(token, "growthTools"\)/);
  assert.match(read("src/app/api/growth/balances/route.ts"), /requireFeature\(token, "growthTools"\)/);
  assert.match(read("src/app/api/growth/memberships/route.ts"), /requireFeature\(token, 'growthTools'\)/);
  assert.match(read("src/app/api/assistant/chat/route.ts"), /requireFeature\(user\.id, "aiAssistant"\)/);
  assert.match(read("src/app/api/assistant/actions/route.ts"), /requireFeature\(user\.id, "aiAssistant"\)/);
  assert.match(read("src/app/api/marketing/sources/route.ts"), /requireFeature\(token, "campaigns"\)/);
  assert.match(read("src/app/api/smart-profiles/route.ts"), /featureAllowed\(resolvedPlan, "analytics"\)/);
  // Public storefront reads and customer checkout must stay open.
  const offers = read("src/app/api/growth/offers/route.ts");
  assert.match(offers, /if \(host\)/);
  assert.doesNotMatch(read("src/app/api/growth/checkout/route.ts"), /requireFeature/);
});

test("the reviews UI shows the upgrade state instead of a raw error", () => {
  const ui = read("src/components/marketing-center.tsx");
  assert.match(ui, /data\.feature\?\.reviews === false/);
  assert.match(ui, /Reviews are a Professional feature/);
  assert.match(ui, /href="\/app\/billing"/);
});
