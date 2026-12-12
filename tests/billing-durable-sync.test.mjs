import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import ts from "typescript";

class ApiError extends Error {
  constructor(message, status = 400, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function load(file, mocks = {}) {
  const filename = path.resolve(file);
  const m = new Module(filename);
  m.filename = filename;
  m.paths = Module._nodeModulePaths(path.dirname(filename));
  const normal = m.require.bind(m);
  m.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : normal(id));
  m._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    filename,
  );
  return m.exports;
}

const serverMocks = {
  ApiError,
  uuid: (v) => String(v),
  string: (v, label, max = 200, min = 1) => {
    const s = String(v ?? "");
    if (s.length < min || s.length > max) throw new ApiError(label || "invalid");
    return s;
  },
  integer: (v, label, min, max) => {
    if (!Number.isInteger(v) || v < min || v > max) throw new ApiError(label || "invalid");
    return v;
  },
};

const catalog = load("src/lib/billing-catalog.ts", {
  "./db": { databaseConfigured: () => false, getPool: () => ({ query: async () => ({ rows: [] }) }) },
});
const coupons = load("src/lib/billing-coupons.ts", { "./server": serverMocks });
const addons = load("src/lib/billing-addons.ts", { "./server": serverMocks });

const DRAFT_ID = "11111111-1111-4111-8111-111111111111";

function fixture({
  stripeDown = false,
  failPriceFor = null,
  addon = null,
  coupon = null,
  subscription = null,
  lockBusy = false,
  unlockFails = false,
} = {}) {
  const events = [];
  const ops = new Map();
  const prices = [];
  const draft = {
    id: DRAFT_ID,
    state: "draft",
    catalog: JSON.parse(JSON.stringify(catalog.defaultCatalog)),
  };
  const addonRow = addon
    ? {
        id: "ai_100",
        name: "100 AI credits",
        amount_cents: 299,
        quantity: 100,
        unit: "aiCredits",
        recurring: false,
        available: false,
        sync_status: "pending",
        sync_error: null,
        stripe_product_id: null,
        stripe_price_id: null,
      }
    : null;
  const failNext = { price: failPriceFor };
  const couponRow = coupon ? { ...coupon } : null;
  const localSubscription = subscription
    ? { user_id: "user-1", customer_id: "cus_own", subscription_id: "sub_own", ...subscription }
    : null;
  const priceRow = {
    stripe_price_id: "price_individual",
    catalog_version: catalog.defaultCatalog.version,
  };

  async function query(sql, params = []) {
    const s = String(sql).replace(/\s+/g, " ").trim();
    if (s.startsWith("BEGIN")) events.push("db:BEGIN");
    else if (s.startsWith("COMMIT")) events.push("db:COMMIT");
    else if (s.startsWith("ROLLBACK")) events.push("db:ROLLBACK");

    if (s.startsWith("INSERT INTO private.billing_admin_operations")) {
      if (!ops.has(params[0]))
        ops.set(params[0], {
          actor_id: params[1],
          payload_hash: params[3],
          state: "pending",
          result: null,
        });
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("FROM private.billing_admin_operations WHERE id=$1")) {
      const row = ops.get(params[0]);
      if (!row) throw new Error("missing operation " + params[0]);
      return { rows: [row], rowCount: 1 };
    }
    if (s.includes("UPDATE private.billing_admin_operations SET state='succeeded'")) {
      const row = ops.get(params[0]);
      row.state = "succeeded";
      row.result = JSON.parse(params[1]);
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("UPDATE private.billing_admin_operations SET state='failed'")) {
      const row = ops.get(params[0]);
      if (row) {
        row.state = "failed";
        row.error = params[1];
        // Only the branch failures carry a result payload in $3.
        if (s.includes("result=$3") && params[2]) row.result = JSON.parse(params[2]);
      }
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("UPDATE private.billing_admin_operations SET result=$2")) {
      const row = ops.get(params[0]);
      if (row && row.state !== "succeeded") row.result = JSON.parse(params[1]);
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("pg_try_advisory_lock")) {
      if (lockBusy) return { rows: [{ ok: false }], rowCount: 1 };
      events.push("db:lock");
      return { rows: [{ ok: true }], rowCount: 1 };
    }
    if (s.includes("pg_advisory_unlock")) {
      if (unlockFails) throw new Error("connection lost before unlock");
      return { rows: [{ ok: true }], rowCount: 1 };
    }
    if (s.includes("pg_advisory")) return { rows: [], rowCount: 1 };
    if (s.includes("SELECT * FROM private.subscriptions WHERE user_id=$1")) {
      return { rows: localSubscription ? [localSubscription] : [], rowCount: 1 };
    }
    if (s.includes("count(DISTINCT m.user_id)")) return { rows: [{ n: 0 }], rowCount: 1 };
    if (s.includes("FROM private.subscription_prices WHERE plan=$1")) {
      return { rows: [priceRow], rowCount: 1 };
    }
    if (s.includes("FROM private.billing_change_dispatches WHERE operation_id=$1")) {
      return { rows: [], rowCount: 0 };
    }
    if (s.includes("INSERT INTO private.billing_change_dispatches")) {
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("SELECT result,actor_id FROM private.billing_admin_operations")) {
      const row = ops.get(params[0]);
      return { rows: row ? [{ actor_id: row.actor_id, result: row.result }] : [], rowCount: 1 };
    }
    if (s.includes("SELECT * FROM private.billing_coupons WHERE id=$1")) {
      return { rows: couponRow ? [couponRow] : [], rowCount: 1 };
    }
    if (s.includes("UPDATE private.billing_coupons SET active=$2")) {
      couponRow.active = params[1];
      couponRow.sync_status = params[1] ? "synced" : "disabled";
      return { rows: [couponRow], rowCount: 1 };
    }
    if (s.includes("INSERT INTO private.billing_coupon_audit")) return { rows: [], rowCount: 1 };
    if (s.includes("SELECT state FROM private.billing_catalog_versions WHERE id=$1")) {
      return { rows: [{ state: draft.state }], rowCount: 1 };
    }
    if (s.includes("SELECT * FROM private.billing_catalog_versions WHERE id=$1")) {
      return { rows: [draft], rowCount: 1 };
    }
    if (s.includes("jsonb_set")) {
      draft.catalog.stripePrices = draft.catalog.stripePrices || {};
      draft.catalog.stripePrices[params[1]] = params[2];
      events.push("db:draft_price_saved");
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("INSERT INTO private.subscription_prices")) {
      events.push("db:subscription_prices");
      prices.push({ plan: params[0], price: params[1], version: params[2] });
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("INSERT INTO private.subscription_price_history")) return { rows: [], rowCount: 1 };
    if (s.includes("SET state='superseded'")) {
      events.push("db:superseded");
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("SET state='published'")) {
      events.push("db:published");
      draft.state = "published";
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("INSERT INTO private.operation_log")) return { rows: [], rowCount: 1 };
    if (s.includes("SELECT * FROM private.billing_addons WHERE id=$1")) {
      return { rows: [addonRow], rowCount: 1 };
    }
    if (s.includes("UPDATE private.billing_addons SET sync_status='pending'")) {
      addonRow.sync_status = "pending";
      addonRow.sync_error = params[1];
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("UPDATE private.billing_addons")) {
      if (s.includes("sync_status='synced'")) {
        addonRow.stripe_product_id = params[1];
        addonRow.stripe_price_id = params[2];
        addonRow.sync_status = "synced";
        addonRow.sync_error = null;
      } else if (s.includes("sync_status='failed'")) {
        addonRow.sync_status = "failed";
        addonRow.sync_error = params[1];
      }
      return { rows: [addonRow], rowCount: 1 };
    }
    if (s.includes("INSERT INTO private.billing_addon_audit")) return { rows: [], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  }

  const client = {
    query,
    release(arg) {
      events.push(arg === true ? "db:release_destroy" : "db:release");
    },
  };
  const pool = { query, connect: async () => client };

  const stripe = {
    prices: {
      async create(params, options) {
        events.push(`stripe:price:${params.metadata.zenvio_offer}`);
        if (failNext.price && params.metadata.zenvio_offer === failNext.price) {
          failNext.price = null;
          throw Object.assign(new Error("Request timed out"), { type: "StripeConnectionError" });
        }
        const key =
          params.metadata?.zenvio_offer ||
          params.metadata?.zenvio_addon_id ||
          params.metadata?.zenvio_addon ||
          "addon";
        return { id: `price_${key}` };
      },
      async list(params, options) {
        events.push("stripe:price:list");
        assert.equal(options?.maxNetworkRetries, 0);
        return { data: [] };
      },
      async retrieve() {
        events.push("stripe:price:retrieve");
        return {
          id: "price_individual",
          product: "zenvio_individual_v3",
          currency: "usd",
          active: true,
          unit_amount: catalog.defaultCatalog.offers[0].monthly,
          recurring: { interval: "month", interval_count: 1 },
        };
      },
    },
    promotionCodes: {
      async update(id, params, options) {
        events.push("stripe:promotion:update");
        couponRow.active = params.active;
        assert.ok(options?.idempotencyKey);
        return { id, active: params.active };
      },
      async retrieve() {
        events.push("stripe:promotion:retrieve");
        return { id: couponRow.stripe_promotion_code_id, active: couponRow.active };
      },
    },
    subscriptions: {
      async retrieve() {
        events.push("stripe:subscription:retrieve");
        return {
          id: "sub_own",
          status: "active",
          customer: "cus_own",
          metadata: { user_id: "user-1" },
          items: { data: [] },
          discounts: [],
          pending_update: null,
          schedule: null,
          cancel_at_period_end: false,
          default_tax_rates: [],
          automatic_tax: { enabled: false },
          latest_invoice: null,
        };
      },
      async update(id, params, options) {
        events.push("stripe:subscription:update");
        assert.ok(options?.idempotencyKey);
        return { id: "sub_own", pending_update: null };
      },
    },
    invoices: {
      async createPreview() {
        events.push("stripe:invoice:preview");
        return { amount_due: 999, currency: "usd" };
      },
    },
    products: {
      async retrieve() {
        throw Object.assign(new Error("No such product"), { code: "resource_missing" });
      },
      async create(params, options) {
        events.push("stripe:product:create");
        assert.equal(options?.maxNetworkRetries, 0);
        assert.ok(options?.timeout > 0);
        return { id: params.id };
      },
      async update() {
        throw new Error("not used");
      },
    },
  };

  const service = load("src/lib/admin-billing.ts", {
    "./db": { getPool: () => pool },
    "./billing": {
      stripeClient: async () => {
        if (stripeDown) {
          throw new ApiError(
            "Online billing isn’t available right now. Please try again later or contact support.",
            503,
          );
        }
        return stripe;
      },
      stripeEnvironment: async () => "test",
    },
    "./server": serverMocks,
    "./launch-controls": { sandboxAccepted: async () => true },
    "./billing-catalog": catalog,
    "./subscription-management": {
      saveSubscription: async () => {
        events.push("db:save_subscription");
      },
    },
    "./billing-coupons": coupons,
    "./billing-addons": addons,
  });

  let opSeq = 0;
  return {
    events,
    draft,
    prices,
    ops,
    addonRow,
    couponRow,
    async run(input) {
      opSeq += 1;
      return service.adminBilling("actor-1", {
        operationId: `0000000${opSeq}-1111-4111-8111-111111111111`,
        reason: "Authorized fixture",
        ...input,
      });
    },
  };
}

test("publish commits before any Stripe call and writes prices only after sync", async () => {
  const f = fixture();
  const result = await f.run({ action: "publish", draftId: DRAFT_ID, confirmLiveStripe: true });

  assert.equal(result.ok, true);
  assert.equal(f.draft.state, "published");

  const firstCommit = f.events.indexOf("db:COMMIT");
  const firstStripe = f.events.findIndex((e) => e.startsWith("stripe:"));
  const firstPriceRow = f.events.indexOf("db:subscription_prices");
  const superseded = f.events.indexOf("db:superseded");

  assert.ok(firstCommit >= 0, "transaction committed");
  assert.ok(firstStripe > firstCommit, "no Stripe call runs inside the open transaction");
  assert.ok(firstPriceRow > firstStripe, "price mappings are written after the provider confirms");
  assert.ok(superseded > firstPriceRow, "the previous catalog is superseded last");
  assert.equal(f.prices.length, 3);
  assert.equal(f.draft.catalog.stripePrices.individual, "price_individual");
});

test("a stranded publish keeps the draft unpublished and records the created prices", async () => {
  const f = fixture({ failPriceFor: "team" });
  const result = await f.run({ action: "publish", draftId: DRAFT_ID, confirmLiveStripe: true });

  assert.equal(result.pending, true);
  assert.equal(result.draftId, DRAFT_ID);
  assert.equal(f.draft.state, "draft");
  assert.equal(f.prices.length, 0, "no live price mapping was written");
  const op = [...f.ops.values()].at(-1);
  assert.equal(op.state, "failed");
  assert.match(result.message, /unpublished/i);
});

test("publishing again reuses the stored price instead of creating a duplicate", async () => {
  const f = fixture({ failPriceFor: "team" });
  await f.run({ action: "publish", draftId: DRAFT_ID, confirmLiveStripe: true });
  assert.equal(f.draft.catalog.stripePrices.individual, "price_individual");
  assert.equal(f.draft.catalog.stripePrices.team, undefined);

  const createdBefore = f.events.filter((e) => e.startsWith("stripe:price:")).length;
  const retried = await f.run({ action: "publish", draftId: DRAFT_ID, confirmLiveStripe: true });

  assert.equal(retried.ok, true);
  assert.equal(f.draft.state, "published");
  const createdAfter = f.events.filter((e) => e.startsWith("stripe:price:")).length;
  assert.equal(createdAfter - createdBefore, 2, "only the missing prices are created");
  assert.equal(f.prices.length, 3);
  assert.deepEqual(f.prices.map((p) => p.price).sort(), [
    "price_individual",
    "price_team",
    "price_team_extra",
  ]);
});

test("a missing Stripe configuration keeps the draft unpublished", async () => {
  const f = fixture({ stripeDown: true });
  const result = await f.run({ action: "publish", draftId: DRAFT_ID, confirmLiveStripe: true });

  assert.equal(result.pending, true);
  assert.equal(result.syncStatus, "pending");
  assert.equal(f.draft.state, "draft");
  assert.equal(f.events.filter((e) => e.startsWith("stripe:")).length, 0);
  assert.match(result.message, /kept unpublished/i);
});

test("add-on sync commits before Stripe and stores the ids on success", async () => {
  const f = fixture({ addon: true });
  const result = await f.run({ action: "addon-sync", addonId: "ai_100" });

  assert.equal(result.ok, true);
  assert.equal(result.syncStatus, "synced");
  assert.equal(f.addonRow.sync_status, "synced");
  assert.equal(f.addonRow.stripe_product_id, "zenvio_addon_ai_100");
  assert.equal(f.addonRow.stripe_price_id, "price_ai_100");

  const firstCommit = f.events.indexOf("db:COMMIT");
  const firstStripe = f.events.findIndex((e) => e.startsWith("stripe:"));
  assert.ok(firstCommit >= 0);
  assert.ok(firstStripe > firstCommit, "no Stripe call runs inside the open transaction");
});

test("add-on sync keeps the add-on pending when Stripe cannot be configured", async () => {
  const f = fixture({ addon: true, stripeDown: true });
  const result = await f.run({ action: "addon-sync", addonId: "ai_100" });

  assert.equal(result.pending, true);
  assert.equal(f.addonRow.sync_status, "pending");
  assert.match(f.addonRow.sync_error, /billing/i);
  assert.equal(f.events.filter((e) => e.startsWith("stripe:")).length, 0);
  assert.ok(f.events.includes("db:COMMIT"));
});

test("promotion pause commits before Stripe and stores the new status", async () => {
  const f = fixture({
    coupon: {
      id: "coupon-1",
      code: "SAVE50",
      active: true,
      sync_status: "synced",
      sync_error: null,
      stripe_coupon_id: "coupon_stripe_1",
      stripe_promotion_code_id: "promo_stripe_1",
    },
  });
  const result = await f.run({ action: "promotion-status", couponId: "coupon-1", active: false });

  assert.equal(result.ok, true);
  assert.equal(result.active, false);
  assert.equal(f.couponRow.sync_status, "disabled");
  const commit = f.events.indexOf("db:COMMIT");
  const update = f.events.indexOf("stripe:promotion:update");
  assert.ok(commit >= 0 && update > commit, "no Stripe call runs inside the open transaction");
});

test("subscription preview commits before the Stripe price reads", async () => {
  const f = fixture({ subscription: {} });
  const result = await f.run({ action: "preview", userId: "user-1", plan: "individual" });

  assert.equal(result.ok, true);
  assert.equal(result.amountDue, 999);
  const commit = f.events.indexOf("db:COMMIT");
  const firstStripe = f.events.findIndex((e) => e.startsWith("stripe:"));
  assert.ok(commit >= 0 && firstStripe > commit, "no Stripe call runs inside the open transaction");
  assert.ok(
    f.events.indexOf("stripe:invoice:preview") > f.events.indexOf("stripe:subscription:retrieve"),
  );
});

test("a confirmed subscription change commits first and saves locally in its own transaction", async () => {
  const f = fixture({ subscription: {} });
  const preview = await f.run({ action: "preview", userId: "user-1", plan: "individual" });
  const previewOpId = [...f.ops.entries()].find(
    ([, op]) => op.state === "succeeded" && op.result?.userId === "user-1",
  )?.[0];
  assert.ok(previewOpId, "preview operation recorded");

  const result = await f.run({
    action: "change",
    userId: "user-1",
    previewId: previewOpId,
    confirm: true,
    amountDue: preview.amountDue,
  });

  assert.equal(result.ok, true);
  const firstCommit = f.events.indexOf("db:COMMIT");
  const update = f.events.indexOf("stripe:subscription:update");
  const save = f.events.indexOf("db:save_subscription");
  const saveCommit = f.events.lastIndexOf("db:COMMIT");
  assert.ok(update > firstCommit, "Stripe runs after the transaction ends");
  assert.ok(save > update, "the local record is written after Stripe confirms");
  assert.ok(saveCommit > save, "the local write is committed on its own");
});

test("a second change for the same customer fails closed instead of blocking", async () => {
  const f = fixture({ subscription: {}, lockBusy: true });
  await assert.rejects(
    f.run({ action: "change", userId: "user-1", previewId: "preview", confirm: true, amountDue: 1 }),
    (error) => error.status === 409 && /in progress/i.test(error.message),
  );
  assert.equal(f.events.filter((e) => e.startsWith("stripe:")).length, 0);
  assert.ok(!f.events.includes("db:lock"));
});

test("a failed unlock discards the connection rather than returning it holding the lock", async () => {
  const f = fixture({ subscription: {}, unlockFails: true });
  const result = await f.run({ action: "preview", userId: "user-1", plan: "individual" });

  assert.equal(result.ok, true);
  assert.ok(f.events.includes("db:lock"), "the lock was taken");
  assert.ok(f.events.includes("db:release_destroy"), "the connection is destroyed");
  assert.ok(!f.events.includes("db:release"), "it is not returned to the pool");
});

test("a clean preview returns its connection to the pool", async () => {
  const f = fixture({ subscription: {} });
  await f.run({ action: "preview", userId: "user-1", plan: "individual" });

  assert.ok(f.events.includes("db:release"));
  assert.ok(!f.events.includes("db:release_destroy"));
});

test("a skipped bulk add-on reports the status that is stored", async () => {
  const rows = [
    {
      id: "ai_100",
      name: "100 AI credits",
      amount_cents: 299,
      quantity: 100,
      unit: "aiCredits",
      recurring: false,
      sync_status: "pending",
      sync_error: null,
      stripe_product_id: null,
      stripe_price_id: null,
    },
    {
      id: "ai_500",
      name: "500 AI credits",
      amount_cents: 999,
      quantity: 500,
      unit: "aiCredits",
      recurring: false,
      sync_status: "failed",
      sync_error: "prior provider error",
      stripe_product_id: null,
      stripe_price_id: null,
    },
  ];
  const db = {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, " ").trim();
      if (s.includes("FROM private.billing_addons WHERE id=$1")) {
        return { rows: rows.filter((r) => r.id === params[0]), rowCount: 1 };
      }
      if (s.includes("FROM private.billing_addons")) return { rows, rowCount: rows.length };
      if (s.includes("UPDATE private.billing_addons")) {
        const row = rows.find((r) => r.id === params[0]);
        if (s.includes("sync_status='synced'")) {
          row.sync_status = "synced";
          row.stripe_product_id = params[1];
          row.stripe_price_id = params[2];
        } else if (s.includes("sync_status='failed'")) {
          row.sync_status = "failed";
          row.sync_error = params[1];
        }
        return { rows: [row], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const provider = {
    products: {
      async retrieve() {
        throw Object.assign(new Error("No such product"), { code: "resource_missing" });
      },
      async create(params) {
        clock += 5000;
        return { id: params.id };
      },
    },
    prices: {
      async list() {
        return { data: [] };
      },
      async create() {
        return { id: "price_ai_100" };
      },
    },
  };

  const realNow = Date.now;
  let clock = 1_000_000;
  Date.now = () => clock;
  let results;
  try {
    results = await addons.syncAllAddonsToStripe(db, provider, "actor-1", "test", {
      budgetMs: 3000,
    });
  } finally {
    Date.now = realNow;
  }

  assert.equal(results[0].syncStatus, "synced");
  assert.equal(results[1].syncStatus, "failed");
  assert.match(results[1].error, /budget/i);
});

test("every mutation branch uses the one Stripe-unavailable helper", () => {
  const source = fs.readFileSync("src/lib/admin-billing.ts", "utf8");
  const message = "Billing is not available for this deployment.";
  assert.equal(
    source.split(message).length - 1,
    1,
    "the unavailable message lives only in the shared helper",
  );
  const calls = source.split("stripeForMutation({").length - 1;
  assert.equal(
    calls,
    7,
    "coupon, add-on, bulk add-on, publish, promotion, subscription and reconcile branches",
  );
  assert.match(source, /async function stripeForMutation/);
  assert.match(source, /syncStatus: "pending"/);

  // Dead guards from the commit-first change stay removed.
  assert.doesNotMatch(source, /entitlements:/, "no transaction lock after the commit");

  // The read-only reconciliation also ends its transaction before Stripe.
  const start = source.indexOf('action === "stripe-reconcile"');
  const segment = source.slice(start, source.indexOf("const { reconcileStripeCatalog }", start));
  const commit = segment.indexOf('db.query("COMMIT")');
  assert.ok(commit > 0, "reconcile commits first");
  assert.ok(commit < segment.indexOf("stripeForMutation"), "the commit comes before the client call");
});

test("the published catalog never exposes internal Stripe price ids", () => {
  const source = fs.readFileSync("src/lib/billing-catalog.ts", "utf8");
  assert.match(source, /stripePrices:_internalPrices/);
  assert.match(source, /\.\.\.publicCatalog/);
});
