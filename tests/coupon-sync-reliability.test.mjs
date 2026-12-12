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

const coupons = load("src/lib/billing-coupons.ts", { "./server": serverMocks });
const status = load("src/lib/coupon-status.ts");

/* ------------------------------------------------------------------ fixtures */

function row(overrides = {}) {
  return {
    id: "coupon-1",
    code: "SAVE50",
    name: "SAVE50",
    discount_type: "percent",
    percent_off: 50,
    amount_off_cents: null,
    currency: "usd",
    duration: "repeating",
    duration_in_months: 3,
    max_redemptions: 100,
    redeem_by: null,
    first_time_transaction: false,
    applies_to_products: ["zenvio_individual_v3", "zenvio_team_v3"],
    catalog_targets: ["v3"],
    active: true,
    sync_status: "pending",
    sync_error: null,
    stripe_coupon_id: null,
    stripe_promotion_code_id: null,
    times_redeemed: 0,
    sync_attempts: 0,
    sync_started_at: null,
    last_sync_attempt_at: null,
    last_synced_at: null,
    last_operation_id: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function db(rowState) {
  const audit = [];
  const state = { leaseHeld: false };
  const client = {
    released: false,
    release() {
      this.released = true;
    },
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, " ").trim();
      if (s.startsWith("INSERT INTO private.billing_coupon_audit")) {
        // Success audits inline the action literal; failure audits pass it as $3.
        const inline = s.match(/'sync_(succeeded|pending|failed)'/);
        audit.push({
          action: inline ? `sync_${inline[1]}` : params[2],
          detail: params[3],
        });
        return { rows: [], rowCount: 1 };
      }
      if (s.includes("sync_attempts=sync_attempts+1")) {
        // The lease clause is present unless a manual retry forces the claim.
        if (state.leaseHeld && s.includes("interval")) return { rows: [], rowCount: 0 };
        rowState.sync_status = "pending";
        rowState.sync_attempts = (rowState.sync_attempts || 0) + 1;
        rowState.sync_started_at = new Date().toISOString();
        rowState.last_operation_id = params[1];
        return { rows: [rowState], rowCount: 1 };
      }
      if (s.includes("stripe_coupon_id=$2,stripe_promotion_code_id=$3,sync_status='synced'")) {
        rowState.sync_status = "synced";
        rowState.sync_error = null;
        rowState.stripe_coupon_id = params[1];
        rowState.stripe_promotion_code_id = params[2];
        rowState.sync_started_at = null;
        rowState.last_synced_at = new Date().toISOString();
        return { rows: [rowState], rowCount: 1 };
      }
      if (s.includes("SET stripe_coupon_id=$2,updated_at=now()")) {
        rowState.stripe_coupon_id = params[1];
        return { rows: [rowState], rowCount: 1 };
      }
      if (s.includes("SET sync_status='pending',sync_error=$2")) {
        rowState.sync_status = "pending";
        rowState.sync_error = params[1];
        rowState.sync_started_at = null;
        return { rows: [rowState], rowCount: 1 };
      }
      if (s.includes("SET sync_status='failed',sync_error=$2")) {
        rowState.sync_status = "failed";
        rowState.sync_error = params[1];
        rowState.sync_started_at = null;
        return { rows: [rowState], rowCount: 1 };
      }
      if (s.includes("FROM private.billing_coupons WHERE id=$1")) {
        return { rows: [rowState], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  return { client, audit, state };
}

function stripe({ couponFail, couponSucceedsThenHangs, promoFail, existingPromotion } = {}) {
  const calls = { couponCreate: 0, promoCreate: 0, promoList: 0, couponKeys: [], promoKeys: [], params: [] };
  const promos = existingPromotion ? [{ id: existingPromotion, promotion: { coupon: "coupon_stripe_1" } }] : [];
  return {
    calls,
    promos,
    coupons: {
      async create(params, options) {
        calls.couponCreate += 1;
        calls.couponKeys.push(options?.idempotencyKey);
        calls.params.push(params);
        if (couponFail) throw coupleFailure();
        if (couponSucceedsThenHangs) throw Object.assign(new Error("Request timed out"), { type: "StripeConnectionError" });
        return { id: "coupon_stripe_1" };
      },
    },
    promotionCodes: {
      async list(query, options) {
        calls.promoList += 1;
        assert.equal(options?.maxNetworkRetries, 0);
        return { data: promos.filter((p) => !query?.code || p.id != null) };
      },
      async create(params, options) {
        calls.promoCreate += 1;
        calls.promoKeys.push(options?.idempotencyKey);
        calls.params.push(params);
        if (promoFail) {
          promos.push({ id: "promo_stripe_1", promotion: { coupon: "coupon_stripe_1" } });
          throw Object.assign(new Error("Request timed out"), { type: "StripeConnectionError" });
        }
        promos.push({ id: "promo_stripe_1", promotion: { coupon: "coupon_stripe_1" } });
        return { id: "promo_stripe_1" };
      },
    },
  };
}

function coupleFailure() {
  return Object.assign(new Error("Invalid coupon: percent_off must be between 1 and 100"), {
    type: "StripeInvalidRequestError",
    statusCode: 400,
  });
}

/* --------------------------------------------------------------------- tests */

test("percent coupon creates the coupon, promotion code and stores both ids", async () => {
  const rowState = row();
  const fake = db(rowState);
  const provider = stripe();
  const result = await coupons.syncCouponToStripe(fake.client, provider, "coupon-1", "actor-1", "op-1");

  assert.equal(result.status, "synced");
  assert.equal(rowState.sync_status, "synced");
  assert.equal(rowState.stripe_coupon_id, "coupon_stripe_1");
  assert.equal(rowState.stripe_promotion_code_id, "promo_stripe_1");
  assert.equal(rowState.sync_started_at, null);
  assert.equal(provider.calls.params[0].percent_off, 50);
  assert.equal(provider.calls.params[0].duration, "repeating");
  assert.equal(provider.calls.params[0].duration_in_months, 3);
  assert.equal(provider.calls.params[1].max_redemptions, 100);
  assert.equal(fake.audit.at(-1).action, "sync_succeeded");
});

test("fixed-amount, one-time coupon maps amount_off without a duration", async () => {
  const rowState = row({
    discount_type: "amount",
    percent_off: null,
    amount_off_cents: 1000,
    duration: "once",
    duration_in_months: null,
    max_redemptions: null,
  });
  const provider = stripe();
  await coupons.syncCouponToStripe(db(rowState).client, provider, "coupon-1", "actor-1", "op-2");
  const params = provider.calls.params[0];
  assert.equal(params.amount_off, 1000);
  assert.equal(params.percent_off, undefined);
  assert.equal(params.duration, "once");
  assert.equal(params.duration_in_months, undefined);
  assert.equal(params.max_redemptions, undefined);
});

test("forever coupon omits duration_in_months and repeats no redemption limit", async () => {
  const rowState = row({ duration: "forever", duration_in_months: null, max_redemptions: null });
  const provider = stripe();
  await coupons.syncCouponToStripe(db(rowState).client, provider, "coupon-1", "actor-1", "op-3");
  assert.equal(provider.calls.params[0].duration, "forever");
  assert.ok(!("duration_in_months" in provider.calls.params[0]));
  assert.ok(!("max_redemptions" in provider.calls.params[0]));
});

test("expiration and first-time-customer restriction reach the promotion code", async () => {
  const redeemBy = new Date(Date.now() + 7 * 86400000);
  const rowState = row({ redeem_by: redeemBy.toISOString(), first_time_transaction: true });
  const provider = stripe();
  await coupons.syncCouponToStripe(db(rowState).client, provider, "coupon-1", "actor-1", "op-4");
  const promo = provider.calls.params[1];
  assert.equal(promo.expires_at, Math.floor(redeemBy.getTime() / 1000));
  assert.equal(promo.restrictions.first_time_transaction, true);
  assert.equal(promo.active, true);
});

test("idempotency keys are stable per coupon and retry does not create a second coupon", async () => {
  const rowState = row();
  const provider = stripe({ promoFail: true });
  const fake = db(rowState);
  const first = await coupons.syncCouponToStripe(fake.client, provider, "coupon-1", "actor-1", "op-5");
  assert.equal(first.status, "pending");
  assert.equal(rowState.stripe_coupon_id, "coupon_stripe_1");
  assert.equal(rowState.stripe_promotion_code_id, null);

  // A retry uses a new operation id but must replay the same Stripe coupon key.
  const second = await coupons.syncCouponToStripe(fake.client, provider, "coupon-1", "actor-1", "op-6");
  assert.equal(second.status, "synced");
  assert.equal(provider.calls.couponCreate, 1);
  assert.deepEqual(provider.calls.couponKeys, ["zenvio-billing-coupon-coupon-1-coupon"]);
  // The promotion is found by code on retry, so it is created exactly once.
  assert.deepEqual(provider.calls.promoKeys, ["zenvio-billing-coupon-coupon-1-promotion"]);
  assert.equal(provider.calls.promoCreate, 1);
});

test("a promotion created before a lost response is adopted, not duplicated", async () => {
  const rowState = row();
  const provider = stripe({ promoFail: true });
  const fake = db(rowState);
  await coupons.syncCouponToStripe(fake.client, provider, "coupon-1", "actor-1", "op-7");
  assert.equal(provider.calls.promoCreate, 1);
  // The provider created the promotion even though the response was lost.
  const retried = await coupons.syncCouponToStripe(fake.client, provider, "coupon-1", "actor-1", "op-8");
  assert.equal(retried.status, "synced");
  assert.equal(provider.calls.promoCreate, 1);
  assert.equal(provider.calls.promoList >= 2, true);
  assert.equal(rowState.stripe_promotion_code_id, "promo_stripe_1");
});

test("a network timeout while creating the coupon leaves it pending and retryable", async () => {
  const rowState = row();
  const provider = stripe({ couponSucceedsThenHangs: true });
  const result = await coupons.syncCouponToStripe(db(rowState).client, provider, "coupon-1", "actor-1", "op-9");
  assert.equal(result.status, "pending");
  assert.equal(rowState.sync_status, "pending");
  assert.equal(rowState.sync_started_at, null);
  assert.match(rowState.sync_error, /timed out/i);
});

test("a rejected Stripe request is marked failed with a safe message and does not report success", async () => {
  const rowState = row();
  const provider = stripe({ couponFail: true });
  await assert.rejects(
    coupons.syncCouponToStripe(db(rowState).client, provider, "coupon-1", "actor-1", "op-10"),
    (error) => error.status === 503 && /synchronization failed/i.test(error.message),
  );
  assert.equal(rowState.sync_status, "failed");
  assert.match(rowState.sync_error, /percent_off/);
  assert.equal(rowState.stripe_promotion_code_id, null);
});

test("an already synced coupon performs no further Stripe writes", async () => {
  const rowState = row({
    sync_status: "synced",
    stripe_coupon_id: "coupon_stripe_1",
    stripe_promotion_code_id: "promo_stripe_1",
  });
  const provider = stripe();
  const result = await coupons.syncCouponToStripe(db(rowState).client, provider, "coupon-1", "actor-1", "op-11");
  assert.equal(result.status, "synced");
  assert.equal(provider.calls.couponCreate, 0);
  assert.equal(provider.calls.promoCreate, 0);
});

test("a disabled coupon cannot be synchronized", async () => {
  const rowState = row({ active: false, sync_status: "disabled" });
  const provider = stripe();
  await assert.rejects(
    coupons.syncCouponToStripe(db(rowState).client, provider, "coupon-1", "actor-1", "op-12"),
    (error) => error.status === 409,
  );
  assert.equal(provider.calls.couponCreate + provider.calls.promoCreate, 0);
});

test("a fresh in-flight lease returns pending without a duplicate Stripe call", async () => {
  const rowState = row({ sync_status: "pending", sync_started_at: new Date().toISOString(), sync_attempts: 1 });
  const fake = db(rowState);
  fake.state.leaseHeld = true;
  const provider = stripe();
  const result = await coupons.syncCouponToStripe(fake.client, provider, "coupon-1", "actor-1", "op-13");
  assert.equal(result.status, "pending");
  assert.equal(result.inFlight, true);
  assert.equal(provider.calls.couponCreate, 0);
  assert.equal(provider.calls.promoCreate, 0);
});

test("a manual retry reclaims a fresh lease without waiting for it to expire", async () => {
  const rowState = row({
    sync_status: "pending",
    sync_started_at: new Date().toISOString(),
    sync_attempts: 1,
  });
  const fake = db(rowState);
  fake.state.leaseHeld = true;
  const provider = stripe();
  const result = await coupons.syncCouponToStripe(
    fake.client,
    provider,
    "coupon-1",
    "actor-1",
    "op-force",
    { force: true },
  );
  assert.equal(result.status, "synced");
  assert.equal(result.inFlight, undefined);
  assert.equal(provider.calls.couponCreate, 1);
  assert.equal(rowState.sync_attempts, 2);
});

test("a stale lease is reclaimed, so an interrupted attempt can be retried", async () => {
  const rowState = row({
    sync_status: "pending",
    sync_started_at: new Date(Date.now() - 10 * 60000).toISOString(),
    sync_attempts: 1,
  });
  const provider = stripe();
  const result = await coupons.syncCouponToStripe(db(rowState).client, provider, "coupon-1", "actor-1", "op-14");
  assert.equal(result.status, "synced");
  assert.equal(rowState.sync_attempts, 2);
});

test("provider messages never persist keys", () => {
  assert.equal(
    coupons.sanitizeSyncError(new Error("bad key sk_live_abcdef123456 for whsec_987654")),
    "bad key sk_[redacted] for whsec_[redacted]",
  );
});

test("coupon status labels come only from persisted state", () => {
  const now = Date.parse("2026-12-11T00:00:00Z");
  const base = { sync_status: "synced", active: true, stripe_coupon_id: "c1", stripe_promotion_code_id: "p1" };
  assert.deepEqual(
    [status.couponStatus(base, now).key, status.couponStatus(base, now).label],
    ["synced", "Synced"],
  );
  assert.equal(status.couponStatus({ ...base, sync_status: "failed" }, now).label, "Sync failed");
  assert.equal(status.couponStatus({ ...base, sync_status: "pending" }, now).label, "Pending Stripe sync");
  assert.equal(status.couponStatus({ ...base, active: false, sync_status: "disabled" }, now).label, "Disabled");
  assert.equal(status.couponStatus({ ...base, redeem_by: "2026-01-01T00:00:00Z" }, now).label, "Expired");
  // A synced row missing one Stripe identifier is not offered as synced.
  assert.equal(status.couponStatus({ ...base, stripe_promotion_code_id: null }, now).label, "Pending Stripe sync");
  assert.equal(status.couponStatus({ sync_status: "failed" }, now).retryable, true);
  assert.equal(status.couponStatus({ ...base, redeem_by: "2026-01-01T00:00:00Z" }, now).retryable, false);
  const labels = Object.values(status)
    .filter((v) => typeof v === "function")
    .map(String);
  assert.doesNotMatch(labels.join(" "), /draft/i);
});

test("the admin API answers 202 for a pending sync and the client shows progress", () => {
  const route = fs.readFileSync("src/app/api/admin/billing/route.ts", "utf8");
  assert.match(route, /status: pending \? 202 : 200/);
  const ui = fs.readFileSync("src/components/admin-billing-center.tsx", "utf8");
  assert.match(ui, /couponStatus\(c\)\.label/);
  assert.match(ui, /inFlight\.current/);
  assert.match(ui, /signal: controller\.signal/);
  assert.match(ui, /upsertCoupon\(d\?\.couponRow\)/);
  assert.match(ui, /Creating coupon/);
});
