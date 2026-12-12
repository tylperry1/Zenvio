/**
 * Staging billing check.
 *
 * Applies the pending migrations (including 108), then runs four real billing
 * flows against a staging database and a Stripe test key, and prints the rows
 * that persisted:
 *
 *   1. coupon create (local row + Stripe coupon + promotion code)
 *   2. catalog publish (Stripe prices, subscription_prices, published version)
 *   3. add-on sync (Stripe product + price, add-on row)
 *   4. promotion pause (Stripe promotion inactive, coupon row disabled)
 *
 * Each flow follows the production order: the database work commits before the
 * Stripe call. The script does not hold a transaction open while Stripe runs.
 *
 * It refuses to start without a staging database and a test-mode key:
 *
 *   STAGING_DATABASE_URL=postgresql://... \
 *   STRIPE_SECRET_KEY=sk_test_... \
 *   node scripts/staging-billing-check.mjs
 *
 * Optional:
 *   STAGING_ACTOR_ID=<uuid of an existing public."user" row>
 *   STAGING_ADDON_ID=<add-on id, default: first non-disabled add-on>
 *
 * The run writes real rows to that database and real objects to the Stripe test
 * account. It publishes a new catalog version in staging. Nothing is deleted.
 */

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import Stripe from "stripe";

const STAGING_URL = String(process.env.STAGING_DATABASE_URL || "").trim();
const SECRET_KEY = String(process.env.STRIPE_SECRET_KEY || "").trim();
const ACTOR_ID = String(process.env.STAGING_ACTOR_ID || "").trim();
const ADDON_ID = String(process.env.STAGING_ADDON_ID || "").trim();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIGRATION_108_COLUMNS = [
  "sync_attempts",
  "last_sync_attempt_at",
  "sync_started_at",
  "last_operation_id",
];

/* ----------------------------------------------------------------- preflight */

function refuse(message) {
  console.error(`\nRefused to run: ${message}\n`);
  process.exit(1);
}

function target(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}:${parsed.port || "default"}${parsed.pathname}`;
  } catch {
    return "unparseable database url";
  }
}

function preflight() {
  if (process.env.NODE_ENV === "production") {
    refuse("NODE_ENV is production. This script only runs against staging.");
  }
  if (!STAGING_URL) {
    refuse(
      "STAGING_DATABASE_URL is not set. Set it to the staging database connection string.",
    );
  }
  if (!/^postgres(ql)?:\/\//.test(STAGING_URL)) {
    refuse("STAGING_DATABASE_URL must be a postgres:// or postgresql:// URL.");
  }
  if (/prod/i.test(new URL(STAGING_URL).hostname)) {
    refuse(
      `STAGING_DATABASE_URL points at "${new URL(STAGING_URL).hostname}", which looks like production.`,
    );
  }
  if (!SECRET_KEY) {
    refuse("STRIPE_SECRET_KEY is not set. Set it to a Stripe test-mode secret key.");
  }
  if (SECRET_KEY.startsWith("sk_live_") || SECRET_KEY.startsWith("rk_live_")) {
    refuse("STRIPE_SECRET_KEY is a live key. This script requires a test-mode key.");
  }
  if (!SECRET_KEY.startsWith("sk_test_") && !SECRET_KEY.startsWith("rk_test_")) {
    refuse("STRIPE_SECRET_KEY is not a recognizable Stripe test-mode key (sk_test_...).");
  }
  if (ACTOR_ID && !UUID.test(ACTOR_ID)) {
    refuse("STAGING_ACTOR_ID must be a user uuid.");
  }
  if (process.env.DATABASE_URL && process.env.DATABASE_URL === STAGING_URL) {
    console.warn(
      "Note: DATABASE_URL equals STAGING_DATABASE_URL. The script uses the staging value.",
    );
  }
}

/* ------------------------------------------------------------------- helpers */

// Built only after preflight passes, so a missing key gives a clear message.
let stripe;
let pool;

const step = (n, text) => console.log(`\n=== Step ${n}: ${text} ===`);
const show = (label, value) => console.log(`${label}: ${JSON.stringify(value, null, 2)}`);

function applyMigrations() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["scripts/migrate.mjs"], {
      cwd: new URL("..", import.meta.url).pathname,
      stdio: "inherit",
      env: {
        ...process.env,
        DATABASE_URL: STAGING_URL,
        DATABASE_URL_UNPOOLED: "",
        VERCEL_ENV: "",
        NODE_ENV: "development",
      },
    });
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`migrate.mjs exited with code ${code}`)),
    );
  });
}

async function ensureProduct(productId, name) {
  try {
    const existing = await stripe.products.retrieve(productId);
    if (!existing.deleted) return existing.id;
  } catch (error) {
    if (error?.code !== "resource_missing") throw error;
  }
  const created = await stripe.products.create(
    {
      id: productId,
      name,
      metadata: { zenvio_environment: "test", zenvio_staging_check: "1" },
    },
    { idempotencyKey: `zenvio-staging-product-${productId}`, timeout: 15000 },
  );
  return created.id;
}

async function requireActor() {
  if (ACTOR_ID) {
    const { rows } = await pool.query('SELECT id,email FROM public."user" WHERE id=$1', [ACTOR_ID]);
    if (!rows[0]) throw new Error(`STAGING_ACTOR_ID ${ACTOR_ID} does not exist in this database.`);
    return rows[0];
  }
  const { rows } = await pool.query('SELECT id,email FROM public."user" ORDER BY id LIMIT 1');
  if (!rows[0]) {
    throw new Error(
      'No user exists in this database. Create one in staging, or set STAGING_ACTOR_ID=<uuid>.',
    );
  }
  return rows[0];
}

/* -------------------------------------------------------------- 1. coupon */

async function createAndSyncCoupon(actor) {
  const code = `STG-${Date.now().toString(36).toUpperCase()}`;
  const products = ["zenvio_individual_v3", "zenvio_team_v3"];
  for (const id of products) {
    await ensureProduct(id, id === "zenvio_team_v3" ? "Zenvio Teams" : "Zenvio Individual");
  }

  // Same local insert as insertLocalCoupon: the row exists before any Stripe call.
  const { rows } = await pool.query(
    `INSERT INTO private.billing_coupons(
       code,name,discount_type,percent_off,amount_off_cents,duration,duration_in_months,
       max_redemptions,redeem_by,first_time_transaction,applies_to_products,catalog_targets,
       active,sync_status,created_by,updated_by
     ) VALUES ($1,$2,'percent',25,NULL,'repeating',3,5,NULL,false,$3,$4,true,'pending',$5,$5)
     RETURNING *`,
    [code, `Staging check ${code}`, products, ["v3"], actor.id],
  );
  const coupon = rows[0];
  await pool.query(
    `INSERT INTO private.billing_coupon_audit(coupon_id,actor_id,action,after_state,detail)
     VALUES($1,$2,'create',$3,$4)`,
    [coupon.id, actor.id, JSON.stringify(coupon), JSON.stringify({ phase: "local_insert" })],
  );
  console.log(`Saved coupon ${coupon.id} as pending. No transaction is held from here.`);

  // Claim the attempt, as claimCouponSync does.
  const claimed = (
    await pool.query(
      `UPDATE private.billing_coupons
          SET sync_status='pending',sync_started_at=now(),last_sync_attempt_at=now(),
              sync_attempts=sync_attempts+1,last_operation_id=$2,updated_at=now(),updated_by=$3
        WHERE id=$1 AND active IS TRUE AND sync_status IN ('pending','failed')
        RETURNING *`,
      [coupon.id, randomUUID(), actor.id],
    )
  ).rows[0];
  if (!claimed) throw new Error(`Coupon ${coupon.id} could not be claimed for sync.`);

  const keyBase = `zenvio-billing-coupon-${coupon.id}`;
  const stripeCoupon = await stripe.coupons.create(
    {
      duration: "repeating",
      duration_in_months: 3,
      percent_off: 25,
      name: claimed.name,
      currency: "usd",
      max_redemptions: 5,
      applies_to: { products },
      metadata: { zenvio_code: claimed.code, zenvio_catalogs: "v3" },
    },
    { idempotencyKey: `${keyBase}-coupon`, timeout: 20000, maxNetworkRetries: 0 },
  );
  await pool.query(
    "UPDATE private.billing_coupons SET stripe_coupon_id=$2,updated_at=now(),updated_by=$3 WHERE id=$1",
    [coupon.id, stripeCoupon.id, actor.id],
  );

  const promotion = await stripe.promotionCodes.create(
    {
      promotion: { type: "coupon", coupon: stripeCoupon.id },
      code: claimed.code,
      active: true,
      max_redemptions: 5,
    },
    { idempotencyKey: `${keyBase}-promotion`, timeout: 20000, maxNetworkRetries: 0 },
  );

  const synced = (
    await pool.query(
      `UPDATE private.billing_coupons
          SET stripe_coupon_id=$2,stripe_promotion_code_id=$3,sync_status='synced',
              sync_error=NULL,last_synced_at=now(),sync_started_at=NULL,
              updated_at=now(),updated_by=$4
        WHERE id=$1 RETURNING *`,
      [coupon.id, stripeCoupon.id, promotion.id, actor.id],
    )
  ).rows[0];
  await pool.query(
    `INSERT INTO private.billing_coupon_audit(coupon_id,actor_id,action,after_state,detail)
     VALUES($1,$2,'sync_succeeded',$3,$4)`,
    [
      coupon.id,
      actor.id,
      JSON.stringify(synced),
      JSON.stringify({ stripeCouponId: stripeCoupon.id, promotionId: promotion.id }),
    ],
  );
  return { couponId: coupon.id, code: claimed.code, stripeCouponId: stripeCoupon.id, promotionId: promotion.id };
}

/* ------------------------------------------------------------- 2. publish */

async function publishCatalog(actor) {
  const offers = await import("../src/lib/subscription-offers.mjs");
  const catalog = {
    version: "draft",
    offers: [offers.individualOffer, offers.teamOffer, offers.extraSeatOffer],
    allowances: JSON.parse(JSON.stringify(offers.monthlyAllowances)),
  };

  const draft = (
    await pool.query(
      "INSERT INTO private.billing_catalog_versions(state,catalog,created_by) VALUES('draft',$1,$2) RETURNING id",
      [JSON.stringify(catalog), actor.id],
    )
  ).rows[0];
  console.log(`Created draft ${draft.id}.`);

  // Phase 2: create only missing prices and store each id on the draft.
  const version = "release-" + draft.id;
  for (const offer of catalog.offers) {
    const productId = "zenvio_" + offer.id + "_v3";
    await ensureProduct(productId, `Zenvio ${offer.name}`);
    const price = await stripe.prices.create(
      {
        product: productId,
        currency: "usd",
        unit_amount: offer.monthly,
        recurring: { interval: "month" },
        metadata: { zenvio_offer: offer.id, catalog_version: version },
      },
      { idempotencyKey: "catalog-" + draft.id + "-" + offer.id, timeout: 15000, maxNetworkRetries: 0 },
    );
    await pool.query(
      `UPDATE private.billing_catalog_versions
          SET catalog = jsonb_set(
            coalesce(catalog, '{}'::jsonb),
            ARRAY['stripePrices',$2]::text[], to_jsonb($3::text), true)
        WHERE id=$1 AND state='draft'`,
      [draft.id, offer.id, price.id],
    );
    console.log(`Stored price ${price.id} for ${offer.id}.`);
  }

  // Phase 3: publish in one short transaction with no network work.
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('subscription-catalog-v1',0))");
    const fresh = (
      await db.query("SELECT state,catalog FROM private.billing_catalog_versions WHERE id=$1 FOR UPDATE", [
        draft.id,
      ])
    ).rows[0];
    if (!fresh || fresh.state !== "draft") throw new Error("Draft is no longer publishable.");
    const prices = fresh.catalog.stripePrices || {};
    for (const offer of catalog.offers) {
      const priceId = prices[offer.id];
      if (!priceId) throw new Error(`Missing Stripe price for ${offer.id}.`);
      await db.query(
        "INSERT INTO private.subscription_prices(plan,period,stripe_price_id,catalog_version) VALUES($1,'monthly',$2,$3) ON CONFLICT(plan,period) DO UPDATE SET stripe_price_id=$2,catalog_version=$3",
        [offer.id, priceId, version],
      );
      await db.query(
        "INSERT INTO private.subscription_price_history(stripe_price_id,plan,period,catalog_version) VALUES($1,$2,'monthly',$3) ON CONFLICT DO NOTHING",
        [priceId, offer.id, version],
      );
    }
    await db.query("UPDATE private.billing_catalog_versions SET state='superseded' WHERE state='published'");
    await db.query(
      "UPDATE private.billing_catalog_versions SET state='published',published_at=now() WHERE id=$1",
      [draft.id],
    );
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    db.release();
  }
  return { draftId: draft.id, version };
}

/* --------------------------------------------------------- 3. add-on sync */

async function syncAddon(actor) {
  const row = ADDON_ID
    ? (await pool.query("SELECT * FROM private.billing_addons WHERE id=$1", [ADDON_ID])).rows[0]
    : (
        await pool.query(
          "SELECT * FROM private.billing_addons WHERE sync_status<>'disabled' ORDER BY recurring ASC, amount_cents ASC, id LIMIT 1",
        )
      ).rows[0];
  if (!row) {
    throw new Error(
      "No add-on row found. Apply the add-on seeds, or set STAGING_ADDON_ID to an existing id.",
    );
  }
  if (row.sync_status === "disabled") {
    throw new Error(`Add-on ${row.id} is disabled and cannot be synchronized.`);
  }

  const productKey = `zenvio_addon_${row.id}`;
  const productId = await ensureProduct(productKey, `Zenvio ${row.name}`);
  await stripe.products.update(
    productId,
    {
      name: `Zenvio ${row.name}`,
      metadata: {
        zenvio_unit: row.unit,
        zenvio_recurring: String(row.recurring),
        zenvio_environment: "test",
      },
    },
    { timeout: 15000 },
  );

  const lookup = `zenvio_addon_${row.id}_${row.amount_cents}_${row.recurring ? "mo" : "once"}`;
  const found = await stripe.prices.list({ lookup_keys: [lookup], limit: 5 });
  let priceId =
    found.data.find(
      (p) => p.product === productId && p.unit_amount === row.amount_cents && p.currency === "usd" && p.active,
    )?.id || null;
  if (!priceId) {
    const price = await stripe.prices.create(
      {
        product: productId,
        currency: "usd",
        unit_amount: row.amount_cents,
        lookup_key: lookup,
        transfer_lookup_key: true,
        ...(row.recurring ? { recurring: { interval: "month" } } : {}),
        metadata: { zenvio_quantity: String(row.quantity), zenvio_unit: row.unit },
      },
      {
        idempotencyKey: `zenvio-billing-addon-${row.id}-price-${row.amount_cents}-${row.recurring ? "mo" : "once"}`,
        timeout: 15000,
        maxNetworkRetries: 0,
      },
    );
    priceId = price.id;
  }

  const synced = (
    await pool.query(
      `UPDATE private.billing_addons
          SET stripe_product_id=$2,stripe_price_id=$3,sync_status='synced',sync_error=NULL,
              last_synced_at=now(),updated_at=now(),updated_by=$4
        WHERE id=$1 RETURNING *`,
      [row.id, productId, priceId, actor.id],
    )
  ).rows[0];
  await pool.query(
    `INSERT INTO private.billing_addon_audit(addon_id,actor_id,action,after_state,detail)
     VALUES($1,$2,'sync_succeeded',$3,$4)`,
    [row.id, actor.id, JSON.stringify(synced), JSON.stringify({ productId, priceId })],
  );
  return { addonId: row.id, productId, priceId };
}

/* ---------------------------------------------------- 4. promotion pause */

async function pausePromotion(actor, couponId, promotionId) {
  const operationId = randomUUID();
  await stripe.promotionCodes.update(
    promotionId,
    { active: false },
    { idempotencyKey: operationId, timeout: 15000, maxNetworkRetries: 0 },
  );
  const live = await stripe.promotionCodes.retrieve(promotionId, {}, { timeout: 15000 });
  if (live.active !== false) {
    throw new Error("Stripe still reports the promotion as active.");
  }
  const updated = (
    await pool.query(
      `UPDATE private.billing_coupons
          SET active=$2,sync_status=CASE WHEN $2 THEN 'synced' ELSE 'disabled' END,
              updated_at=now(),updated_by=$3
        WHERE id=$1 RETURNING *`,
      [couponId, false, actor.id],
    )
  ).rows[0];
  await pool.query(
    `INSERT INTO private.billing_coupon_audit(coupon_id,actor_id,action,after_state)
     VALUES($1,$2,'pause',$3)`,
    [couponId, actor.id, JSON.stringify(updated)],
  );
  return { promotionId, active: live.active };
}

/* ------------------------------------------------------------------- main */

async function main() {
  stripe = new Stripe(SECRET_KEY, { timeout: 20000, maxNetworkRetries: 1 });
  pool = new Pool({
    connectionString: STAGING_URL,
    max: 2,
    connectionTimeoutMillis: 15000,
  });
  console.log("Staging billing check");
  console.log(`  database: ${target(STAGING_URL)}`);
  console.log("  stripe:   test mode");
  console.log("  effects:  creates rows in staging and objects in the Stripe test account");

  step(1, "apply migrations");
  await applyMigrations();

  const columns = (
    await pool.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema='private' AND table_name='billing_coupons'
          AND column_name = ANY($1::text[])`,
      [MIGRATION_108_COLUMNS],
    )
  ).rows.map((r) => r.column_name);
  const missing = MIGRATION_108_COLUMNS.filter((c) => !columns.includes(c));
  if (missing.length) throw new Error(`Migration 108 did not apply. Missing: ${missing.join(", ")}`);
  console.log("Migration 108 columns present:", MIGRATION_108_COLUMNS.join(", "));

  const actor = await requireActor();
  console.log(`Actor: ${actor.email || actor.id}`);

  step(2, "coupon create and Stripe sync");
  const coupon = await createAndSyncCoupon(actor);
  show("Stripe coupon", coupon.stripeCouponId);
  show("Stripe promotion code", coupon.promotionId);

  step(3, "catalog publish");
  const published = await publishCatalog(actor);
  show("Published version", published.version);

  step(4, "add-on sync");
  const addon = await syncAddon(actor);
  show("Add-on", addon);

  step(5, "promotion pause");
  const paused = await pausePromotion(actor, coupon.couponId, coupon.promotionId);
  show("Promotion", paused);

  step(6, "rows that persisted");
  show(
    "private.billing_coupons",
    (
      await pool.query(
        `SELECT id,code,active,sync_status,sync_attempts,stripe_coupon_id,stripe_promotion_code_id,
                last_synced_at,updated_at
           FROM private.billing_coupons WHERE id=$1`,
        [coupon.couponId],
      )
    ).rows[0],
  );
  show(
    "private.billing_catalog_versions",
    (
      await pool.query(
        "SELECT id,state,created_at,published_at,catalog->'stripePrices' AS stripe_prices FROM private.billing_catalog_versions WHERE id=$1",
        [published.draftId],
      )
    ).rows[0],
  );
  show(
    "private.subscription_prices",
    (
      await pool.query(
        "SELECT plan,period,stripe_price_id,catalog_version FROM private.subscription_prices WHERE catalog_version=$1 ORDER BY plan",
        [published.version],
      )
    ).rows,
  );
  show(
    "private.billing_addons",
    (
      await pool.query(
        `SELECT id,sync_status,stripe_product_id,stripe_price_id,last_synced_at
           FROM private.billing_addons WHERE id=$1`,
        [addon.addonId],
      )
    ).rows[0],
  );
  show(
    "private.billing_coupon_audit",
    (
      await pool.query(
        "SELECT action,created_at FROM private.billing_coupon_audit WHERE coupon_id=$1 ORDER BY created_at",
        [coupon.couponId],
      )
    ).rows,
  );

  console.log("\nAll four flows finished and their rows are stored.");
}

preflight();
main()
  .catch((error) => {
    console.error(`\nFAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  })
  .finally(() => pool?.end());
