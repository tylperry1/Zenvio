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

const catalog = load("src/lib/billing-catalog.ts", { "./db": {} });
const coupons = load("src/lib/billing-coupons.ts", { "./server": serverMocks });
const addons = load("src/lib/billing-addons.ts", { "./server": serverMocks });

const DRAFT_ID = "11111111-1111-4111-8111-111111111111";

function fixture({ stripeDown = false, failPriceFor = null, addon = null } = {}) {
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
        if (params[2]) row.result = JSON.parse(params[2]);
      }
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("UPDATE private.billing_admin_operations SET result=$2")) {
      const row = ops.get(params[0]);
      if (row && row.state !== "succeeded") row.result = JSON.parse(params[1]);
      return { rows: [], rowCount: 1 };
    }
    if (s.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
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

  const client = { query, release() {} };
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
        throw new Error("not used");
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
    "./subscription-management": { saveSubscription: async () => {} },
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

test("the published catalog never exposes internal Stripe price ids", () => {
  const source = fs.readFileSync("src/lib/billing-catalog.ts", "utf8");
  assert.match(source, /stripePrices:_internalPrices/);
  assert.match(source, /\.\.\.publicCatalog/);
});
