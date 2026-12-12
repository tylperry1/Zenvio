/**
 * Display status for a platform coupon.
 *
 * Only states that exist in private.billing_coupons are mapped here:
 * sync_status (pending | synced | failed | disabled), active, and redeem_by.
 * "Expired" is derived from the persisted redeem_by timestamp. There is no
 * persisted draft state, so this module never shows one.
 */

export type PersistedCoupon = {
  sync_status?: string | null;
  active?: boolean | null;
  redeem_by?: string | Date | null;
  stripe_coupon_id?: string | null;
  stripe_promotion_code_id?: string | null;
  sync_started_at?: string | Date | null;
  last_sync_attempt_at?: string | Date | null;
};

export type CouponStatusKey = "pending" | "synced" | "failed" | "disabled" | "expired";
export type CouponTone = "success" | "warning" | "danger" | "neutral";

export type CouponStatus = {
  key: CouponStatusKey;
  label: string;
  tone: CouponTone;
  /** True when a retry can still create the missing Stripe objects. */
  retryable: boolean;
};

const LABELS: Record<CouponStatusKey, { label: string; tone: CouponTone }> = {
  pending: { label: "Pending Stripe sync", tone: "warning" },
  synced: { label: "Synced", tone: "success" },
  failed: { label: "Sync failed", tone: "danger" },
  disabled: { label: "Disabled", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
};

export function couponStatus(row: PersistedCoupon, now: number = Date.now()): CouponStatus {
  const key = statusKey(row, now);
  return { key, ...LABELS[key], retryable: key === "pending" || key === "failed" };
}

function statusKey(row: PersistedCoupon, now: number): CouponStatusKey {
  const when = row.redeem_by ? new Date(row.redeem_by).getTime() : null;
  if (when != null && Number.isFinite(when) && when <= now) return "expired";
  if (row.sync_status === "disabled") return "disabled";
  if (row.sync_status === "failed") return "failed";
  if (row.sync_status === "synced") {
    if (row.active === false) return "disabled";
    // A synced row without both Stripe identifiers is not usable at checkout.
    if (!row.stripe_coupon_id || !row.stripe_promotion_code_id) return "pending";
    return "synced";
  }
  return "pending";
}

/** Human message for a synchronization result. Never claims success without both Stripe IDs. */
export function couponActionResult(row: PersistedCoupon | null | undefined, pending = false): {
  ok: boolean;
  message: string;
} {
  if (pending) {
    return {
      ok: false,
      message:
        "Coupon saved locally. Stripe synchronization is still pending — retry it from the coupon catalog.",
    };
  }
  const status = row ? couponStatus(row) : null;
  if (!status) return { ok: false, message: "Coupon saved, but Stripe synchronization was not confirmed." };
  if (status.key === "synced") {
    return {
      ok: true,
      message: `Coupon is synced to Stripe. Promotion code: ${row?.stripe_promotion_code_id || "created"}.`,
    };
  }
  return { ok: false, message: `Coupon saved. Stripe status: ${status.label}.` };
}
