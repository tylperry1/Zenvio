-- Coupon synchronization reliability.
-- Additive only: no coupon is deleted, no Stripe identifier is rewritten, and no
-- existing row changes status. New columns let a failed or interrupted sync be
-- recognized and retried without creating duplicate Stripe objects.

ALTER TABLE private.billing_coupons
  ADD COLUMN IF NOT EXISTS sync_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_sync_attempt_at timestamptz,
  ADD COLUMN IF NOT EXISTS sync_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_operation_id uuid;

COMMENT ON COLUMN private.billing_coupons.sync_attempts
  IS 'Count of Stripe synchronization attempts, including retries.';
COMMENT ON COLUMN private.billing_coupons.sync_started_at
  IS 'Start of the in-flight Stripe attempt; NULL when idle. A stale value means an attempt was interrupted.';

CREATE INDEX IF NOT EXISTS billing_coupons_stale_pending
  ON private.billing_coupons (sync_status, sync_started_at)
  WHERE sync_status = 'pending';

-- One local row per Stripe promotion code. Guarded so a pre-existing duplicate
-- (from the pre-092 legacy path) cannot block the migration; resolve duplicates
-- manually before the index can be created.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM private.billing_coupons
     WHERE stripe_promotion_code_id IS NOT NULL
     GROUP BY stripe_promotion_code_id
    HAVING count(*) > 1
  ) THEN
    EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS billing_coupons_promotion_unique
               ON private.billing_coupons (stripe_promotion_code_id)
             WHERE stripe_promotion_code_id IS NOT NULL';
  ELSE
    RAISE NOTICE 'billing_coupons_promotion_unique skipped: duplicate stripe_promotion_code_id rows exist';
  END IF;
END
$$;

REVOKE ALL ON private.billing_coupons FROM public, anon, authenticated;
