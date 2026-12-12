import type { PoolClient } from "pg";
import type Stripe from "stripe";
import { ApiError, integer, string } from "./server";

export type CouponSyncStatus = "synced" | "pending" | "failed" | "disabled";
export type CouponDiscountType = "percent" | "amount";
export type CouponDuration = "once" | "repeating" | "forever";
export type CatalogTarget = "v3" | "v4";

export type BillingCouponInput = {
  code: string;
  name?: string;
  discountType: CouponDiscountType;
  percentOff?: number;
  amountOffCents?: number;
  duration: CouponDuration;
  durationInMonths?: number;
  maxRedemptions?: number | null;
  redeemBy?: string | null;
  firstTimeTransaction?: boolean;
  catalogTargets?: CatalogTarget[];
  active?: boolean;
};

export type BillingCouponRow = {
  id: string;
  code: string;
  name: string;
  discount_type: CouponDiscountType;
  percent_off: number | null;
  amount_off_cents: number | null;
  currency: string;
  duration: CouponDuration;
  duration_in_months: number | null;
  max_redemptions: number | null;
  redeem_by: string | Date | null;
  first_time_transaction: boolean;
  applies_to_products: string[] | null;
  catalog_targets: CatalogTarget[] | null;
  active: boolean;
  sync_status: CouponSyncStatus;
  sync_error: string | null;
  stripe_coupon_id: string | null;
  stripe_promotion_code_id: string | null;
  times_redeemed: number;
  sync_attempts: number;
  sync_started_at: string | Date | null;
  last_sync_attempt_at: string | Date | null;
  last_synced_at: string | Date | null;
  last_operation_id: string | null;
  created_at: string | Date;
  updated_at: string | Date;
};

export type CouponSyncOutcome = {
  row: BillingCouponRow;
  status: CouponSyncStatus;
  /** Present when the attempt ended without success. */
  error?: string;
  /** True when another attempt held the lease, so no Stripe call was made. */
  inFlight?: boolean;
};

type Db = Pick<PoolClient, "query">;

const V3_PRODUCTS = ["zenvio_individual_v3", "zenvio_team_v3"] as const;
const V4_PRODUCTS = ["zenvio_starter_v4", "zenvio_professional_v4", "zenvio_business_v4"] as const;

const DEFAULT_SYNC_BUDGET_MS = 20000;
const MIN_SYNC_BUDGET_MS = 3000;
const MAX_SYNC_BUDGET_MS = 60000;
/** An attempt older than this is treated as interrupted and can be retried. */
const SYNC_LEASE = "3 minutes";

export function productsForTargets(targets: CatalogTarget[]) {
  const products: string[] = [];
  if (targets.includes("v3")) products.push(...V3_PRODUCTS);
  if (targets.includes("v4")) products.push(...V4_PRODUCTS);
  if (!products.length) throw new ApiError("Choose at least one catalog target (v3 and/or v4).");
  return products;
}

/** True when a saved coupon row matches the normalized create request (targets/duration/eligibility). */
export function couponDefinitionMatches(
  row: {
    discount_type?: string;
    percent_off?: number | null;
    amount_off_cents?: number | null;
    duration?: string;
    duration_in_months?: number | null;
    max_redemptions?: number | null;
    redeem_by?: string | Date | null;
    first_time_transaction?: boolean;
    catalog_targets?: string[] | null;
    applies_to_products?: string[] | null;
  },
  input: BillingCouponInput,
  products: string[],
) {
  const targets = [...(row.catalog_targets || [])].map(String).sort().join(",");
  const wantTargets = [...(input.catalogTargets || [])].map(String).sort().join(",");
  if (targets !== wantTargets) return false;
  if (row.discount_type !== input.discountType) return false;
  if (input.discountType === "percent") {
    if (Number(row.percent_off) !== Number(input.percentOff)) return false;
  } else if (Number(row.amount_off_cents) !== Number(input.amountOffCents)) {
    return false;
  }
  if (row.duration !== input.duration) return false;
  if (input.duration === "repeating") {
    if (Number(row.duration_in_months) !== Number(input.durationInMonths)) return false;
  } else if (row.duration_in_months != null) {
    return false;
  }
  if (Boolean(row.first_time_transaction) !== Boolean(input.firstTimeTransaction)) return false;
  const rowMax = row.max_redemptions == null ? null : Number(row.max_redemptions);
  const wantMax = input.maxRedemptions == null ? null : Number(input.maxRedemptions);
  if (rowMax !== wantMax) return false;
  const rowRedeem = row.redeem_by ? new Date(row.redeem_by).toISOString() : null;
  const wantRedeem = input.redeemBy ? new Date(input.redeemBy).toISOString() : null;
  if (rowRedeem !== wantRedeem) return false;
  const rowProducts = [...(row.applies_to_products || [])].map(String).sort().join(",");
  const wantProducts = [...products].map(String).sort().join(",");
  return rowProducts === wantProducts;
}

export function parseCouponInput(input: Record<string, unknown>): BillingCouponInput {
  const code = string(input.code, "promotion code", 40, 3);
  if (!/^[A-Za-z0-9-]+$/.test(code)) {
    throw new ApiError("Use letters, digits, or dashes for the promotion code.");
  }
  if (input.active === false) {
    throw new ApiError("Create the promotion as active, then pause it after Stripe sync.");
  }
  const discountType = String(input.discountType || "percent") as CouponDiscountType;
  if (!["percent", "amount"].includes(discountType)) {
    throw new ApiError("Choose a percent or fixed-amount discount.");
  }
  const duration = String(input.duration || "repeating") as CouponDuration;
  if (!["once", "repeating", "forever"].includes(duration)) {
    throw new ApiError("Choose once, repeating, or forever duration.");
  }
  const targetsRaw = Array.isArray(input.catalogTargets)
    ? input.catalogTargets.map(String)
    : ["v3"];
  const catalogTargets = [...new Set(targetsRaw)].filter((t): t is CatalogTarget =>
    t === "v3" || t === "v4",
  );
  if (!catalogTargets.length) throw new ApiError("Choose at least one catalog target.");

  const parsed: BillingCouponInput = {
    code,
    name: input.name ? string(input.name, "coupon name", 120, 0) : code,
    discountType,
    duration,
    catalogTargets,
    firstTimeTransaction: input.firstTimeTransaction === true,
    active: input.active !== false,
    maxRedemptions:
      input.maxRedemptions == null || input.maxRedemptions === ""
        ? null
        : integer(input.maxRedemptions, "redemption limit", 1, 1000000),
    redeemBy:
      input.redeemBy == null || input.redeemBy === ""
        ? null
        : string(input.redeemBy, "expiration", 40, 1),
  };

  if (discountType === "percent") {
    parsed.percentOff = integer(input.percent ?? input.percentOff, "discount percent", 1, 100);
  } else {
    parsed.amountOffCents = integer(
      input.amountOffCents ?? input.amount,
      "discount amount (cents)",
      1,
      100000000,
    );
  }
  if (duration === "repeating") {
    parsed.durationInMonths = integer(
      input.months ?? input.durationInMonths,
      "months",
      1,
      36,
    );
  }
  if (parsed.redeemBy) {
    const when = Date.parse(parsed.redeemBy);
    if (!Number.isFinite(when) || when <= Date.now()) {
      throw new ApiError("Expiration must be a future ISO date.");
    }
  }
  return parsed;
}

function stripeCouponParams(input: BillingCouponInput, products: string[]): Stripe.CouponCreateParams {
  const params: Stripe.CouponCreateParams = {
    duration: input.duration,
    name: input.name || input.code,
    currency: "usd",
    applies_to: { products },
    metadata: {
      zenvio_code: input.code,
      zenvio_catalogs: (input.catalogTargets || ["v3"]).join(","),
    },
  };
  if (input.discountType === "percent") params.percent_off = input.percentOff;
  else params.amount_off = input.amountOffCents;
  if (input.duration === "repeating") params.duration_in_months = input.durationInMonths;
  if (input.maxRedemptions) params.max_redemptions = input.maxRedemptions;
  if (input.redeemBy) params.redeem_by = Math.floor(Date.parse(input.redeemBy) / 1000);
  return params;
}

export async function insertLocalCoupon(
  db: Db,
  actor: string,
  input: BillingCouponInput,
  products: string[],
) {
  const row = (
    await db.query(
      `INSERT INTO private.billing_coupons(
         code,name,discount_type,percent_off,amount_off_cents,duration,duration_in_months,
         max_redemptions,redeem_by,first_time_transaction,applies_to_products,catalog_targets,
         active,sync_status,created_by,updated_by
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending',$14,$14
       ) RETURNING *`,
      [
        input.code,
        input.name || input.code,
        input.discountType,
        input.percentOff ?? null,
        input.amountOffCents ?? null,
        input.duration,
        input.durationInMonths ?? null,
        input.maxRedemptions ?? null,
        input.redeemBy ? new Date(input.redeemBy) : null,
        input.firstTimeTransaction === true,
        products,
        input.catalogTargets || ["v3"],
        input.active !== false,
        actor,
      ],
    )
  ).rows[0];
  await db.query(
    `INSERT INTO private.billing_coupon_audit(coupon_id,actor_id,action,after_state,detail)
     VALUES($1,$2,'create',$3,$4)`,
    [row.id, actor, JSON.stringify(row), JSON.stringify({ phase: "local_insert" })],
  );
  return row as BillingCouponRow;
}

/* ------------------------------------------------------------------ helpers */

class CouponSyncTimeout extends Error {}

/** Removes anything key-like from a provider message before it is stored or shown. */
export function sanitizeSyncError(error: unknown): string {
  const raw =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : "";
  const cleaned = raw
    .replace(/sk_(test|live)_[A-Za-z0-9]+/g, "sk_[redacted]")
    .replace(/whsec_[A-Za-z0-9]+/g, "whsec_[redacted]")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || "Stripe request failed.").slice(0, 500);
}

/** Network, timeout, 5xx and rate-limit failures are safe to retry. */
export function isRetryableSyncError(error: unknown): boolean {
  if (error instanceof CouponSyncTimeout) return true;
  const e = error as { type?: string; code?: string; statusCode?: number; message?: string } | null;
  if (!e) return false;
  if (e.type === "StripeConnectionError") return true;
  if (typeof e.statusCode === "number" && (e.statusCode >= 500 || e.statusCode === 429)) return true;
  if (["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "ENOTFOUND"].includes(e.code || "")) {
    return true;
  }
  return /timed? ?out|network|socket hang up|aborted|temporar/i.test(e.message || "");
}

function logSync(entry: {
  phase: string;
  couponId: string;
  operationId: string;
  attempt?: number;
  ok: boolean;
  ms: number;
  status?: string;
  reason?: string;
}) {
  // Structured, secret-free operational log. Never includes keys or raw payloads.
  const line = JSON.stringify({ event: "billing.coupon.sync", ...entry });
  if (entry.ok) console.info(line);
  else console.warn(line);
}

function promotionCouponId(promotion: Stripe.PromotionCode): string | null {
  const coupon = promotion.promotion?.coupon;
  if (!coupon) return null;
  return typeof coupon === "string" ? coupon : coupon.id;
}

/* ------------------------------------------------------------------- claim */

/**
 * Claim the next synchronization attempt.
 *
 * The UPDATE is the atomic gate in production. When it matches no row we re-read
 * the coupon and decide from durable state, so a caller behind a fresh lease
 * returns "pending" without touching Stripe. Stripe idempotency keys keyed by
 * coupon id remain the final guard, so even a lost race cannot duplicate objects.
 */
async function claimCouponSync(
  db: Db,
  couponId: string,
  actor: string,
  operationId: string,
  row: BillingCouponRow,
  force = false,
) {
  // A manual retry (force) ignores the lease so an interrupted attempt can be
  // reclaimed at once. Stripe idempotency keys still prevent duplicate objects.
  const lease = force
    ? ""
    : `\n          AND (sync_started_at IS NULL OR sync_started_at < now() - interval '${SYNC_LEASE}')`;
  const claimed = (
    await db.query(
      `UPDATE private.billing_coupons
          SET sync_status='pending',
              sync_started_at=now(),
              last_sync_attempt_at=now(),
              sync_attempts=sync_attempts+1,
              last_operation_id=$2,
              updated_at=now(),
              updated_by=$3
        WHERE id=$1
          AND active IS TRUE
          AND sync_status IN ('pending','failed')${lease}
        RETURNING *`,
      [couponId, operationId, actor],
    )
  ).rows[0] as BillingCouponRow | undefined;
  if (claimed) return { claimed: true as const, row: claimed };

  const current = (
    await db.query("SELECT * FROM private.billing_coupons WHERE id=$1", [couponId])
  ).rows[0] as BillingCouponRow | undefined;
  if (!current) throw new ApiError("Coupon not found.", 404);
  if (current.sync_status === "disabled" || current.active === false) {
    return { claimed: false as const, row: current, terminal: true as const };
  }
  const started = current.sync_started_at ? new Date(current.sync_started_at).getTime() : 0;
  if (current.sync_status === "pending" && started && Date.now() - started < 3 * 60 * 1000) {
    return { claimed: false as const, row: current, inFlight: true as const };
  }
  return { claimed: false as const, row: current };
}

/* -------------------------------------------------------------------- sync */

export type CouponSyncOptions = {
  /** Total budget for all Stripe calls in this attempt. */
  budgetMs?: number;
  /** Poll interval (ms) used only by tests that simulate a provider stall. */
  now?: () => number;
  /** True for an explicit admin retry: reclaim a lease held by an interrupted attempt. */
  force?: boolean;
};

/**
 * Create the Stripe coupon and promotion code for a locally saved coupon, then
 * persist both identifiers.
 *
 * - No database transaction is held while Stripe is called.
 * - Idempotency keys are keyed by the local coupon id, so a retry after a lost
 *   response replays instead of creating a second coupon.
 * - A timeout, network error, 5xx or 429 leaves the coupon `pending` and
 *   retryable. A rejected request leaves it `failed` with a safe reason.
 * - Success is reported only after both Stripe ids are stored.
 */
export async function syncCouponToStripe(
  db: Db,
  stripe: Stripe,
  couponId: string,
  actor: string,
  operationId: string,
  options: CouponSyncOptions = {},
): Promise<CouponSyncOutcome> {
  const budget = Math.min(
    MAX_SYNC_BUDGET_MS,
    Math.max(MIN_SYNC_BUDGET_MS, options.budgetMs ?? DEFAULT_SYNC_BUDGET_MS),
  );
  const startedAt = Date.now();
  const deadline = startedAt + budget;
  const remaining = () => deadline - Date.now();
  const nextTimeout = () => Math.max(1500, Math.floor(remaining() / 2));

  const initial = (await db.query("SELECT * FROM private.billing_coupons WHERE id=$1", [couponId]))
    .rows[0] as BillingCouponRow | undefined;
  if (!initial) throw new ApiError("Coupon not found.", 404);
  if (initial.sync_status === "disabled" || initial.active === false) {
    throw new ApiError("Disabled coupons cannot be synchronized.", 409);
  }
  if (initial.sync_status === "synced" && initial.stripe_coupon_id && initial.stripe_promotion_code_id) {
    return { row: initial, status: "synced" };
  }

  const claim = await claimCouponSync(db, couponId, actor, operationId, initial, options.force === true);
  if ("terminal" in claim) throw new ApiError("Disabled coupons cannot be synchronized.", 409);
  const row = claim.row;
  if (row.sync_status === "synced" && row.stripe_coupon_id && row.stripe_promotion_code_id) {
    return { row, status: "synced" };
  }
  if ("inFlight" in claim) {
    return {
      row,
      status: "pending",
      inFlight: true,
      error: "A Stripe synchronization attempt is already running for this coupon.",
    };
  }

  const attempt = Number(row.sync_attempts || 0) || 1;
  const input: BillingCouponInput = {
    code: row.code,
    name: row.name,
    discountType: row.discount_type,
    percentOff: row.percent_off ?? undefined,
    amountOffCents: row.amount_off_cents ?? undefined,
    duration: row.duration,
    durationInMonths: row.duration_in_months ?? undefined,
    maxRedemptions: row.max_redemptions,
    redeemBy: row.redeem_by ? new Date(row.redeem_by).toISOString() : null,
    firstTimeTransaction: row.first_time_transaction,
    catalogTargets: row.catalog_targets || ["v3"],
    active: row.active !== false,
  };
  const products = row.applies_to_products?.length
    ? row.applies_to_products
    : productsForTargets(row.catalog_targets || ["v3"]);

  // Stable keys keyed by coupon id: a retry with a new operation id still replays.
  const stripeKeyBase = `zenvio-billing-coupon-${couponId}`;

  const call = async <T>(phase: string, fn: (timeout: number) => Promise<T>): Promise<T> => {
    if (remaining() <= 500) throw new CouponSyncTimeout(`${phase} skipped: synchronization budget exhausted`);
    const phaseStarted = Date.now();
    try {
      const value = await fn(nextTimeout());
      logSync({
        phase,
        couponId,
        operationId,
        attempt,
        ok: true,
        ms: Date.now() - phaseStarted,
      });
      return value;
    } catch (error) {
      logSync({
        phase,
        couponId,
        operationId,
        attempt,
        ok: false,
        ms: Date.now() - phaseStarted,
        reason: sanitizeSyncError(error),
      });
      throw error;
    }
  };

  try {
    let stripeCouponId = row.stripe_coupon_id;
    if (!stripeCouponId) {
      const coupon = await call("coupon.create", (timeout) =>
        stripe.coupons.create(stripeCouponParams(input, products), {
          idempotencyKey: `${stripeKeyBase}-coupon`,
          timeout,
          maxNetworkRetries: 0,
        }),
      );
      stripeCouponId = coupon.id;
      row.stripe_coupon_id = stripeCouponId;
      await db.query(
        "UPDATE private.billing_coupons SET stripe_coupon_id=$2,updated_at=now(),updated_by=$3 WHERE id=$1",
        [couponId, stripeCouponId, actor],
      );
    }

    let promoId = row.stripe_promotion_code_id;
    if (!promoId) {
      // Reconcile a promotion that may already exist from a prior lost response.
      try {
        const existing = await call("promotion.list", (timeout) =>
          stripe.promotionCodes.list({ code: row.code, limit: 3 }, { timeout, maxNetworkRetries: 0 }),
        );
        const match = existing.data.find((p) => promotionCouponId(p) === stripeCouponId);
        if (match) promoId = match.id;
      } catch (error) {
        if (error instanceof CouponSyncTimeout) throw error;
        // A failed reconciliation must not block the create; the idempotency key
        // still protects against a duplicate object.
        logSync({
          phase: "promotion.list.fallback",
          couponId,
          operationId,
          attempt,
          ok: false,
          ms: 0,
          reason: sanitizeSyncError(error),
        });
      }
    }
    if (!promoId) {
      try {
        const promo = await call("promotion.create", (timeout) =>
          stripe.promotionCodes.create(
            {
              promotion: { type: "coupon", coupon: stripeCouponId },
              code: row.code,
              active: true,
              ...(row.max_redemptions ? { max_redemptions: row.max_redemptions } : {}),
              ...(row.redeem_by
                ? { expires_at: Math.floor(new Date(row.redeem_by).getTime() / 1000) }
                : {}),
              ...(row.first_time_transaction
                ? { restrictions: { first_time_transaction: true } }
                : {}),
            },
            { idempotencyKey: `${stripeKeyBase}-promotion`, timeout, maxNetworkRetries: 0 },
          ),
        );
        promoId = promo.id;
      } catch (error) {
        // Adopt an existing promotion with the same code and coupon instead of failing.
        if (/already exists|exists/i.test(sanitizeSyncError(error))) {
          const existing = await stripe.promotionCodes
            .list({ code: row.code, limit: 3 }, { timeout: nextTimeout(), maxNetworkRetries: 0 })
            .catch(() => ({ data: [] as Stripe.PromotionCode[] }));
          const match = existing.data.find((p) => promotionCouponId(p) === stripeCouponId);
          if (match) promoId = match.id;
          else throw error;
        } else {
          throw error;
        }
      }
    }

    const synced = (
      await db.query(
        `UPDATE private.billing_coupons
            SET stripe_coupon_id=$2,stripe_promotion_code_id=$3,sync_status='synced',
                sync_error=NULL,last_synced_at=now(),sync_started_at=NULL,
                updated_at=now(),updated_by=$4
          WHERE id=$1 RETURNING *`,
        [couponId, stripeCouponId, promoId, actor],
      )
    ).rows[0] as BillingCouponRow | undefined;

    const finalRow = synced || {
      ...row,
      stripe_coupon_id: stripeCouponId,
      stripe_promotion_code_id: promoId,
      sync_status: "synced" as const,
      sync_error: null,
      sync_started_at: null,
    };
    await db.query(
      `INSERT INTO private.billing_coupon_audit(coupon_id,actor_id,action,after_state,detail)
       VALUES($1,$2,'sync_succeeded',$3,$4)`,
      [
        couponId,
        actor,
        JSON.stringify(finalRow),
        JSON.stringify({
          stripeCouponId,
          promotionId: promoId,
          operationId,
          attempt,
          durationMs: Date.now() - startedAt,
        }),
      ],
    );
    logSync({
      phase: "complete",
      couponId,
      operationId,
      attempt,
      ok: true,
      ms: Date.now() - startedAt,
      status: "synced",
    });
    return { row: finalRow, status: "synced" };
  } catch (error) {
    const message = sanitizeSyncError(error);
    const retryable = isRetryableSyncError(error);
    const nextStatus: CouponSyncStatus = retryable ? "pending" : "failed";
    const updated = (
      await db.query(
        retryable
          ? `UPDATE private.billing_coupons
                SET sync_status='pending',sync_error=$2,sync_started_at=NULL,
                    updated_at=now(),updated_by=$3
              WHERE id=$1 RETURNING *`
          : `UPDATE private.billing_coupons
                SET sync_status='failed',sync_error=$2,sync_started_at=NULL,
                    updated_at=now(),updated_by=$3
              WHERE id=$1 RETURNING *`,
        [couponId, message, actor],
      )
    ).rows[0] as BillingCouponRow | undefined;

    const finalRow = updated || {
      ...row,
      sync_status: nextStatus,
      sync_error: message,
      sync_started_at: null,
    };
    await db.query(
      `INSERT INTO private.billing_coupon_audit(coupon_id,actor_id,action,detail)
       VALUES($1,$2,$3,$4)`,
      [
        couponId,
        actor,
        retryable ? "sync_pending" : "sync_failed",
        JSON.stringify({
          error: message,
          operationId,
          attempt,
          retryable,
          durationMs: Date.now() - startedAt,
          stripeCouponId: finalRow.stripe_coupon_id,
        }),
      ],
    );
    logSync({
      phase: "complete",
      couponId,
      operationId,
      attempt,
      ok: false,
      ms: Date.now() - startedAt,
      status: nextStatus,
      reason: message,
    });

    if (retryable) {
      return { row: finalRow, status: "pending", error: message };
    }
    throw new ApiError(
      `Stripe coupon synchronization failed: ${message}. The coupon is saved locally as failed — retry after fixing the provider error.`,
      503,
      { coupon: finalRow, couponId, syncStatus: "failed", retryable: true },
    );
  }
}

/**
 * Record that Stripe could not even be reached (missing key, wrong key mode for
 * this deployment, billing switched off). The coupon stays saved and pending so
 * the admin can retry once configuration is fixed.
 */
export async function markCouponSyncUnavailable(
  db: Db,
  couponId: string,
  actor: string,
  operationId: string,
  reason: string,
) {
  const message = sanitizeSyncError(new Error(reason));
  const row = (
    await db.query(
      `UPDATE private.billing_coupons
          SET sync_status='pending',sync_error=$2,sync_started_at=NULL,
              updated_at=now(),updated_by=$3
        WHERE id=$1 AND sync_status<>'synced' RETURNING *`,
      [couponId, message, actor],
    )
  ).rows[0] as BillingCouponRow | undefined;
  if (row) {
    await db.query(
      `INSERT INTO private.billing_coupon_audit(coupon_id,actor_id,action,detail)
       VALUES($1,$2,'sync_pending',$3)`,
      [couponId, actor, JSON.stringify({ reason: "stripe_unavailable", message })],
    );
  }
  logSync({
    phase: "client.unavailable",
    couponId,
    operationId,
    ok: false,
    ms: 0,
    status: "pending",
    reason: message,
  });
  return row ?? null;
}

export async function setPromotionActive(
  db: Db,
  stripe: Stripe,
  couponId: string,
  active: boolean,
  actor: string,
  idempotencyKey: string,
) {
  const row = (
    await db.query("SELECT * FROM private.billing_coupons WHERE id=$1 FOR UPDATE", [couponId])
  ).rows[0];
  if (!row?.stripe_promotion_code_id) {
    throw new ApiError("Only synchronized promotions can be paused or resumed.", 409);
  }
  await stripe.promotionCodes.update(
    row.stripe_promotion_code_id,
    { active },
    { idempotencyKey },
  );
  // Idempotent retries can return a cached response; live retrieve is authoritative.
  const live = await stripe.promotionCodes.retrieve(row.stripe_promotion_code_id);
  if (live.active !== active) {
    throw new ApiError(
      "This promotion status change was superseded by a newer pause/resume. Refresh and try again.",
      409,
    );
  }
  const updated = (
    await db.query(
      `UPDATE private.billing_coupons
          SET active=$2,sync_status=CASE WHEN $2 THEN 'synced' ELSE 'disabled' END,
              updated_at=now(),updated_by=$3
        WHERE id=$1 RETURNING *`,
      [couponId, live.active === true, actor],
    )
  ).rows[0];
  await db.query(
    `INSERT INTO private.billing_coupon_audit(coupon_id,actor_id,action,after_state)
     VALUES($1,$2,$3,$4)`,
    [couponId, actor, live.active ? "resume" : "pause", JSON.stringify(updated)],
  );
  return updated;
}

export async function listBillingCoupons(db: Db, limit = 100) {
  return (
    await db.query(
      `SELECT id,code,name,discount_type,percent_off,amount_off_cents,duration,duration_in_months,
              max_redemptions,redeem_by,first_time_transaction,applies_to_products,catalog_targets,
              active,sync_status,sync_error,stripe_coupon_id,stripe_promotion_code_id,
              times_redeemed,sync_attempts,sync_started_at,last_sync_attempt_at,last_synced_at,
              last_operation_id,created_at,updated_at
         FROM private.billing_coupons
        ORDER BY updated_at DESC
        LIMIT $1`,
      [Math.min(500, Math.max(1, limit))],
    )
  ).rows as BillingCouponRow[];
}
