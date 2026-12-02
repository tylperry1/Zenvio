import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import * as catalog from "../src/lib/pricing-catalog.mjs";
import * as entitlement from "../src/lib/subscription-entitlement.mjs";

function loadTs(file, deps = {}) {
  const filename = path.resolve(file);
  const mod = new Module(filename);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const normal = mod.require.bind(mod);
  mod.require = (id) => (Object.hasOwn(deps, id) ? deps[id] : normal(id));
  mod._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );
  return mod.exports;
}

const future = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
const past = new Date(Date.now() - 60 * 1000);

test("a first failed payment keeps the paid plan during grace", () => {
  assert.equal(
    entitlement.planForSubscription({
      plan: "professional",
      status: "past_due",
      gracePeriodEndsAt: future,
    }),
    "professional",
  );
  assert.equal(
    entitlement.planForSubscription({
      plan: "business",
      status: "past_due",
      gracePeriodEndsAt: future,
    }),
    "business",
  );
});

test("grace access ends exactly at the stored deadline and never renews itself", () => {
  assert.equal(
    entitlement.planForSubscription({
      plan: "professional",
      status: "past_due",
      gracePeriodEndsAt: past,
    }),
    "free",
  );
  assert.equal(
    entitlement.planForSubscription({
      plan: "professional",
      status: "past_due",
      gracePeriodEndsAt: null,
    }),
    "free",
  );
});

test("successful payment restores the mapped plan", () => {
  assert.equal(
    entitlement.planForSubscription({
      plan: "professional",
      status: "active",
      gracePeriodEndsAt: past,
    }),
    "professional",
  );
  assert.equal(
    entitlement.planForSubscription({
      plan: "starter",
      status: "trialing",
      gracePeriodEndsAt: null,
    }),
    "starter",
  );
});

test("all terminal states are Free", () => {
  for (const status of [
    "canceled",
    "unpaid",
    "incomplete",
    "incomplete_expired",
    "paused",
    "ended",
  ]) {
    assert.equal(
      entitlement.planForSubscription({
        plan: "professional",
        status,
        gracePeriodEndsAt: future,
      }),
      "free",
      status,
    );
  }
});

test("the configured grace window is bounded and defaults to seven days", () => {
  const original = process.env.BILLING_PAST_DUE_GRACE_DAYS;
  try {
    delete process.env.BILLING_PAST_DUE_GRACE_DAYS;
    assert.equal(entitlement.pastDueGraceDays(), 7);
    assert.equal(entitlement.pastDueGraceDays("0"), 1);
    assert.equal(entitlement.pastDueGraceDays("14"), 14);
    assert.equal(entitlement.pastDueGraceDays("999"), 90);
    assert.equal(entitlement.pastDueGraceDays("not-a-number"), 7);
    assert.ok(entitlement.graceDeadline(new Date(0), 7).getTime() > 0);
  } finally {
    if (original === undefined) delete process.env.BILLING_PAST_DUE_GRACE_DAYS;
    else process.env.BILLING_PAST_DUE_GRACE_DAYS = original;
  }
});

function saveFixture({ status, previousGrace = null, plan = "professional" }) {
  const mapping = {
    plan,
    period: "monthly",
    stripe_price_id: "price_" + plan,
    catalog_version: catalog.CATALOG_ID,
  };
  let update;
  const client = {
    query: async (sql, args) => {
      if (sql.startsWith("SELECT past_due_since")) {
        return { rows: previousGrace ? [previousGrace] : [] };
      }
      if (sql.startsWith("UPDATE private.subscriptions")) {
        update = args;
        return { rows: [] };
      }
      if (sql.startsWith("SELECT plan,period")) return { rows: [mapping] };
      return { rows: [] };
    },
  };
  const service = loadTs("src/lib/subscription-management.ts", {
    "./launch/revenue": {
      subscriptionRevenue: () => ({
        subscriptionId: "sub_1",
        currency: "usd",
        mrrCents: 1999,
        status,
        complete: true,
        issue: null,
      }),
    },
    "./db": { getPool() {} },
    "./billing": {},
    "./pricing-catalog.mjs": catalog,
    "./referrals": { rewardReferralOnPaidSubscription: async () => ({ rewarded: true }) },
    "./server": { ApiError: class ApiError extends Error {} },
  });
  const subscription = {
    id: "sub_1",
    status,
    metadata: {},
    cancel_at_period_end: false,
    discounts: [],
    items: {
      data: [
        {
          price: { id: mapping.stripe_price_id, unit_amount: 1999 },
          quantity: 1,
          current_period_end: Math.floor(Date.now() / 1000) + 30 * 86_400,
        },
      ],
    },
  };
  return { service, client, subscription, get update() { return update; } };
}

test("saveSubscription anchors the grace deadline and keeps the paid plan", async () => {
  const f = saveFixture({ status: "past_due" });
  await f.service.saveSubscription(f.client, f.subscription, "user_1");
  assert.equal(f.update[1], "professional");
  assert.equal(f.update[2], "past_due");
  assert.ok(f.update[11] instanceof Date);
  assert.ok(f.update[12] instanceof Date);
  assert.ok(f.update[12].getTime() > Date.now());
});

test("a retry webhook cannot extend an existing grace deadline", async () => {
  const existing = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const f = saveFixture({
    status: "past_due",
    previousGrace: { past_due_since: new Date(), grace_period_ends_at: existing },
  });
  await f.service.saveSubscription(f.client, f.subscription, "user_1");
  assert.equal(f.update[1], "professional");
  assert.equal(new Date(f.update[12]).getTime(), existing.getTime());
});

test("an expired grace window drops the plan even if Stripe retries past_due", async () => {
  const expired = new Date(Date.now() - 60 * 60 * 1000);
  const f = saveFixture({
    status: "past_due",
    previousGrace: { past_due_since: new Date(Date.now() - 8 * 86_400_000), grace_period_ends_at: expired },
  });
  await f.service.saveSubscription(f.client, f.subscription, "user_1");
  assert.equal(f.update[1], "free");
});

test("migration 111 adds the grace columns and makes effective_plan honor them", () => {
  const sql = fs.readFileSync(
    "postgres/migrations/111_billing_payment_recovery.sql",
    "utf8",
  );
  assert.match(sql, /ADD COLUMN IF NOT EXISTS past_due_since/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS grace_period_ends_at/);
  assert.match(sql, /status = 'past_due' AND s\.grace_period_ends_at > now\(\)/);
  assert.match(sql, /status = 'past_due' AND grace_period_ends_at > now\(\)/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION private\.effective_plan/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION private\.team_entitlement_roots/);
});

test("recovery and terminal states clear the grace columns", async () => {
  for (const status of ["active", "canceled", "unpaid", "incomplete_expired"]) {
    const f = saveFixture({ status });
    await f.service.saveSubscription(f.client, f.subscription, "user_1");
    assert.equal(f.update[1], status === "active" ? "professional" : "free", status);
    assert.equal(f.update[11], null, status);
    assert.equal(f.update[12], null, status);
  }
});
