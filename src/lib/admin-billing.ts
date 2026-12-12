import { createHash } from "node:crypto";
import { getPool } from "./db";
import { stripeClient, stripeEnvironment } from "./billing";
import { ApiError, integer, string, uuid } from "./server";
import { sandboxAccepted } from "./launch-controls";
import { validateCatalog, currentCatalog } from "./billing-catalog";
import {
  pricingV4ExtraSeat,
  pricingV4Offer,
  pricingV4Version,
} from "./pricing-v4-catalog.mjs";
import { saveSubscription } from "./subscription-management";
import {
  couponDefinitionMatches,
  insertLocalCoupon,
  isRetryableSyncError,
  listBillingCoupons,
  markCouponSyncUnavailable,
  parseCouponInput,
  productsForTargets,
  setPromotionActive,
  syncCouponToStripe,
  type CatalogTarget,
} from "./billing-coupons";
import {
  listBillingAddons,
  syncAddonToStripe,
  syncAllAddonsToStripe,
  updateBillingAddon,
} from "./billing-addons";

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const fingerprint = (s: any) =>
  hash({
    id: s.id,
    status: s.status,
    items: s.items.data.map((i: any) => [i.id, i.price.id, i.quantity]),
    pending: s.pending_update,
    cancel: s.cancel_at_period_end,
    schedule: s.schedule,
    discounts: s.discounts,
    taxes: s.default_tax_rates,
    automaticTax: s.automatic_tax,
    latestInvoice: s.latest_invoice,
  });

export async function adminBilling(actor: string, input: Record<string, unknown>) {
  const operation = uuid(input.operationId),
    action = String(input.action),
    reason = string(input.reason, "reason", 500, 5);
  const payload = hash(input),
    pool = getPool(),
    db = await pool.connect();
  let committed = false;
  // Set when a session advisory lock could not be released. The connection is
  // then destroyed instead of returned to the pool, which releases every lock
  // it may still hold.
  let discardConnection = false;

  type StripeAccess =
    | { stripe: Awaited<ReturnType<typeof stripeClient>>; pending: null }
    | { stripe: null; pending: Record<string, unknown> };

  /**
   * One place for the "Stripe is not configured" path.
   *
   * Every mutation commits its local change before it asks for the client. A
   * missing key, or a key whose mode does not match this deployment, must never
   * discard that change: the operation is recorded as pending and the branch
   * answers with a retryable result. Keeping this in one helper stops the
   * branches from drifting apart.
   */
  async function stripeForMutation(options: {
    details?: Record<string, unknown>;
    markUnavailable?: (message: string) => Promise<void>;
    reply: (message: string) => Promise<Record<string, unknown>> | Record<string, unknown>;
  }): Promise<StripeAccess> {
    try {
      return { stripe: await stripeClient(), pending: null };
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : "Billing is not available for this deployment.";
      if (options.markUnavailable) await options.markUnavailable(message);
      await pool.query(
        "UPDATE private.billing_admin_operations SET result=$2,updated_at=now() WHERE id=$1 AND state<>'succeeded'",
        [operation, JSON.stringify({ ...(options.details || {}), syncStatus: "pending" })],
      );
      return { stripe: null, pending: await options.reply(message) };
    }
  }

  try {
    await db.query(
      "INSERT INTO private.billing_admin_operations(id,actor_id,action,payload_hash,state) VALUES($1,$2,$3,$4,'pending') ON CONFLICT DO NOTHING",
      [operation, actor, action, payload],
    );
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      "admin-billing:" + operation,
    ]);
    const prior = (
      await db.query("SELECT * FROM private.billing_admin_operations WHERE id=$1 FOR UPDATE", [
        operation,
      ])
    ).rows[0];
    if (prior.actor_id !== actor || prior.payload_hash !== payload)
      throw new ApiError("This operation identifier was already used for another request.", 409);
    if (prior.state === "succeeded") {
      await db.query("COMMIT");
      committed = true;
      return prior.result;
    }
    let result: any = { ok: true };
    if (action === "draft") {
      const catalog = validateCatalog(input.catalog);
      result.id = (
        await db.query(
          "INSERT INTO private.billing_catalog_versions(state,catalog,created_by) VALUES('draft',$1,$2) RETURNING id",
          [JSON.stringify(catalog), actor],
        )
      ).rows[0].id;
    } else if (action === "list-coupons") {
      result = { ok: true, coupons: await listBillingCoupons(db) };
    } else if (action === "list-addons") {
      result = { ok: true, addons: await listBillingAddons(db) };
    } else if (action === "addon-update") {
      // Local catalog edit only — does not call Stripe or enable purchase flags.
      result = { ok: true, addon: await updateBillingAddon(db, actor, input) };
    } else if (action === "stripe-reconcile") {
      // Read-only comparison: safe without a catalog mutation gate, but it still
      // must not run Stripe reads inside the open transaction.
      await db.query("COMMIT");
      committed = true;
      const reconcileAccess = await stripeForMutation({
        reply: (message) => ({
          ok: false,
          pending: true,
          syncStatus: "pending",
          message: `Reconciliation did not run. ${message}`,
        }),
      });
      if (reconcileAccess.pending) return reconcileAccess.pending;
      const stripe = reconcileAccess.stripe;
      const environment = typeof stripeEnvironment === "function" ? await stripeEnvironment() : "unknown";
      const { reconcileStripeCatalog } = await import("./billing-reconcile");
      result = { ok: true, reconciliation: await reconcileStripeCatalog(stripe, environment, actor) };
    } else {
      if (!(await sandboxAccepted()))
        throw new ApiError(
          "Stripe sandbox lifecycle acceptance is required before billing mutations.",
          409,
        );
      if (action === "coupon" || action === "coupon-retry") {
        // Persist local coupon even when Stripe sync fails so admins can retry.
        // Success is only returned after both Stripe coupon + promotion code exist.
        let couponId: string;
        if (action === "coupon") {
          const legacyCompat =
            input.discountType == null &&
            input.percent != null &&
            (input.months != null || input.durationInMonths != null);
          const parsed = parseCouponInput(
            legacyCompat
              ? {
                  ...input,
                  discountType: "percent",
                  duration: "repeating",
                  durationInMonths: input.months ?? input.durationInMonths,
                  catalogTargets: (input.catalogTargets as CatalogTarget[]) || ["v3"],
                }
              : input,
          );
          const products = productsForTargets(parsed.catalogTargets || ["v3"]);
          // Reuse coupon from a prior failed attempt of this operation, or an existing code row
          // whose normalized definition matches (targets/duration/eligibility). Else 409.
          // Same-op reuse (failed or pending durable associate) keeps couponId on the operation.
          const priorCouponId =
            prior.result && typeof prior.result === "object"
              ? (prior.result as { couponId?: string }).couponId
              : null;
          if (priorCouponId) {
            couponId = String(priorCouponId);
          } else {
            const existing = (
              await db.query(
                "SELECT * FROM private.billing_coupons WHERE lower(code)=lower($1) LIMIT 1",
                [parsed.code],
              )
            ).rows[0];
            if (existing?.id) {
              if (!couponDefinitionMatches(existing, parsed, products)) {
                throw new ApiError(
                  "A coupon with this code already exists with a different discount, duration, catalog target, or eligibility.",
                  409,
                );
              }
              couponId = existing.id;
            } else {
              // Insert on the pool so coupon identity survives outer rollback (operation_log failure).
              const local = await insertLocalCoupon(pool, actor, parsed, products);
              couponId = local.id;
            }
          }
          // Durable op↔coupon association before Stripe so idempotency keys stay stable across retries.
          await pool.query(
            `UPDATE private.billing_admin_operations
                SET result=$2,updated_at=now()
              WHERE id=$1 AND state<>'succeeded'`,
            [operation, JSON.stringify({ couponId, syncStatus: "pending" })],
          );
          if (prior.result == null || typeof prior.result !== "object") {
            prior.result = { couponId, syncStatus: "pending" };
          } else {
            Object.assign(prior.result as object, { couponId, syncStatus: "pending" });
          }
        } else {
          couponId = uuid(input.couponId);
        }
        // Close the transaction before any Stripe call. Holding a transaction (and a
        // coupon row lock) across provider I/O is what left this request open until
        // the platform cut it off: the browser then never got a result, while the
        // locally inserted coupon survived and appeared only after a refresh.
        await db.query("COMMIT");
        committed = true;

        // A missing key, or a key that does not match this deployment, must not
        // lose the coupon: the saved row stays pending and can be retried.
        const couponAccess = await stripeForMutation({
          details: { couponId },
          markUnavailable: async (message) => {
            await markCouponSyncUnavailable(pool, couponId, actor, operation, message);
          },
          reply: async (message) => ({
            ok: false,
            pending: true,
            couponId,
            syncStatus: "pending",
            couponRow: (
              await pool.query("SELECT * FROM private.billing_coupons WHERE id=$1", [couponId])
            ).rows[0],
            message: `Coupon saved locally. ${message} Retry sync from the coupon catalog.`,
          }),
        });
        if (couponAccess.pending) return couponAccess.pending;
        const provider = couponAccess.stripe;

        let outcome;
        try {
          outcome = await syncCouponToStripe(pool, provider, couponId, actor, operation, {
            budgetMs: 20000,
            // An explicit Retry reclaims an interrupted attempt at once.
            force: action === "coupon-retry",
          });
        } catch (syncError) {
          // The coupon row is already durable. Record the failure against the
          // operation, then surface the actionable error (with the saved row).
          await pool.query(
            "UPDATE private.billing_admin_operations SET state='failed',error=$2,result=$3,updated_at=now() WHERE id=$1",
            [
              operation,
              syncError instanceof ApiError
                ? syncError.message
                : "Stripe coupon synchronization failed.",
              JSON.stringify({ couponId, syncStatus: "failed" }),
            ],
          );
          throw syncError instanceof ApiError
            ? syncError
            : new ApiError(
                "Stripe coupon synchronization failed. The coupon was saved locally as failed — use Retry sync.",
                503,
                { couponId, syncStatus: "failed", retryable: true },
              );
        }

        if (outcome.status === "synced" && outcome.row.stripe_promotion_code_id) {
          const synced = outcome.row;
          result = {
            ok: true,
            couponId: synced.id,
            coupon: synced.stripe_coupon_id,
            promotion: synced.stripe_promotion_code_id,
            code: synced.code,
            syncStatus: synced.sync_status,
            couponRow: synced,
          };
          // Only a confirmed sync is reported as success, and it is recorded here
          // because the surrounding transaction was already committed.
          await pool.query(
            "UPDATE private.billing_admin_operations SET state='succeeded',result=$2,error=NULL,updated_at=now() WHERE id=$1",
            [operation, JSON.stringify(result)],
          );
          await pool.query(
            "INSERT INTO private.operation_log(actor_id,action,details) VALUES($1,'admin_billing_'||$2,$3)",
            [actor, action, JSON.stringify({ operation, reason, couponId, result })],
          );
          return result;
        }

        // Pending is a first-class outcome: the coupon is saved, Stripe is not
        // confirmed, and the catalog offers Retry sync without a page refresh.
        const pendingRow = outcome.row;
        await pool.query(
          "UPDATE private.billing_admin_operations SET result=$2,updated_at=now() WHERE id=$1 AND state<>'succeeded'",
          [operation, JSON.stringify({ couponId, syncStatus: "pending" })],
        );
        return {
          ok: false,
          pending: true,
          couponId,
          syncStatus: "pending",
          couponRow: pendingRow,
          message: outcome.error
            ? `Coupon saved locally. ${outcome.error} Retry sync from the coupon catalog.`
            : "Coupon saved locally. Stripe synchronization is still pending — retry it from the coupon catalog.",
        };
      }

      if (action === "addon-sync") {
        const addonId = string(input.addonId || input.id, "add-on id", 64, 1);
        const environment =
          typeof stripeEnvironment === "function" ? await stripeEnvironment() : "unknown";
        // The add-on edit is already durable. End the transaction before Stripe
        // so a slow provider cannot keep a connection or a lock open.
        await db.query("COMMIT");
        committed = true;
        const addonAccess = await stripeForMutation({
          details: { addonId },
          markUnavailable: async (message) => {
            await pool.query(
              "UPDATE private.billing_addons SET sync_status='pending',sync_error=$2,updated_at=now(),updated_by=$3 WHERE id=$1 AND sync_status<>'synced'",
              [addonId, message, actor],
            );
          },
          reply: (message) => ({
            ok: false,
            pending: true,
            addonId,
            syncStatus: "pending",
            message: `Add-on saved. ${message} Retry sync from the Add-ons tab.`,
          }),
        });
        if (addonAccess.pending) return addonAccess.pending;
        const stripe = addonAccess.stripe;
        try {
          const synced = await syncAddonToStripe(pool, stripe, addonId, actor, environment, {
            budgetMs: 20000,
          });
          if (synced.sync_status !== "synced" || !synced.stripe_price_id) {
            throw new ApiError(
              "Stripe add-on price was not created. Retry sync after fixing the provider error.",
              503,
            );
          }
          result = {
            ok: true,
            addonId: synced.id,
            product: synced.stripe_product_id,
            price: synced.stripe_price_id,
            syncStatus: synced.sync_status,
          };
        } catch (syncError) {
          // The add-on row already records the failure; record it on the operation too.
          await pool.query(
            "UPDATE private.billing_admin_operations SET state='failed',error=$2,result=$3,updated_at=now() WHERE id=$1",
            [
              operation,
              syncError instanceof ApiError
                ? syncError.message
                : "Stripe add-on synchronization failed.",
              JSON.stringify({ addonId, syncStatus: "failed" }),
            ],
          );
          throw syncError instanceof ApiError
            ? syncError
            : new ApiError(
                "Stripe add-on synchronization failed. The add-on was saved locally as failed — use Sync again.",
                503,
              );
        }
      } else if (action === "addon-sync-all") {
        if (input.confirmStripeSync !== true) {
          throw new ApiError(
            "Confirm Stripe sync to create or refresh add-on products and prices in the connected Stripe account.",
            400,
          );
        }
        const environment =
          typeof stripeEnvironment === "function" ? await stripeEnvironment() : "unknown";
        await db.query("COMMIT");
        committed = true;
        const allAccess = await stripeForMutation({
          reply: (message) => ({
            ok: false,
            pending: true,
            syncStatus: "pending",
            message: `Add-ons unchanged. ${message}`,
          }),
        });
        if (allAccess.pending) return allAccess.pending;
        const stripe = allAccess.stripe;
        const results = await syncAllAddonsToStripe(pool, stripe, actor, environment, {
          budgetMs: 40000,
        });
        result = {
          ok: true,
          results,
          message: "Add-on Stripe sync finished. Purchase remains gated until ADDON_BILLING_VALIDATED.",
        };
      } else if (action === "publish") {
        if (input.confirmLiveStripe !== true)
          throw new ApiError(
            "Confirm publishing to create new Stripe prices for new enrollments. Existing subscriber prices are never rewritten.",
            400,
          );
        const id = uuid(input.draftId);
        // Phase 1: read and validate the draft under the catalog lock, then end the
        // transaction. No Stripe call may run while that lock is open.
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended('subscription-catalog-v1',0))");
        const draft = (
          await db.query(
            "SELECT * FROM private.billing_catalog_versions WHERE id=$1 FOR UPDATE",
            [id],
          )
        ).rows[0];
        if (!draft || draft.state !== "draft") throw new ApiError("Choose an unpublished draft.", 409);
        const catalog = validateCatalog(draft.catalog),
          version = "release-" + id;
        await db.query("COMMIT");
        committed = true;

        const publishAccess = await stripeForMutation({
          details: { draftId: id },
          reply: (message) => ({
            ok: false,
            pending: true,
            draftId: id,
            version,
            syncStatus: "pending",
            message: `Draft kept unpublished. ${message}`,
          }),
        });
        if (publishAccess.pending) return publishAccess.pending;
        const stripe = publishAccess.stripe;

        // Phase 2: create only the prices that do not exist yet, and store each id
        // on the draft so a retry reuses it instead of creating a second price.
        const priceIds: Record<string, string> = {
          ...((draft.catalog?.stripePrices || {}) as Record<string, string>),
        };
        try {
          for (const offer of catalog.offers) {
            if (priceIds[offer.id]) continue;
            const price = await stripe.prices.create(
              {
                product: "zenvio_" + offer.id + "_v3",
                currency: "usd",
                unit_amount: offer.monthly,
                recurring: { interval: "month" },
                metadata: { zenvio_offer: offer.id, catalog_version: version },
              },
              {
                idempotencyKey: "catalog-" + id + "-" + offer.id,
                timeout: 8000,
                maxNetworkRetries: 0,
              },
            );
            priceIds[offer.id] = price.id;
            await pool.query(
              `UPDATE private.billing_catalog_versions
                  SET catalog = jsonb_set(
                    coalesce(catalog, '{}'::jsonb),
                    ARRAY['stripePrices',$2]::text[], to_jsonb($3::text), true)
                WHERE id=$1 AND state='draft'`,
              [id, offer.id, price.id],
            );
          }
        } catch (syncError) {
          const message =
            syncError instanceof Error
              ? syncError.message.replace(/\s+/g, " ").slice(0, 500)
              : "Stripe price creation failed.";
          const retryable = isRetryableSyncError(syncError);
          await pool.query(
            "UPDATE private.billing_admin_operations SET state='failed',error=$2,result=$3,updated_at=now() WHERE id=$1",
            [
              operation,
              message,
              JSON.stringify({ draftId: id, syncStatus: retryable ? "pending" : "failed" }),
            ],
          );
          if (retryable) {
            return {
              ok: false,
              pending: true,
              draftId: id,
              version,
              syncStatus: "pending",
              message: `Draft kept unpublished. ${message} Publish again to retry the remaining prices.`,
            };
          }
          throw new ApiError(
            `Stripe price creation failed: ${message}. The draft was kept unpublished.`,
            503,
            { draftId: id, syncStatus: "failed", retryable: true },
          );
        }

        // Phase 3: publish in one short transaction with no network work.
        try {
          await db.query("BEGIN");
          await db.query(
            "SELECT pg_advisory_xact_lock(hashtextextended('subscription-catalog-v1',0))",
          );
          const fresh = (
            await db.query(
              "SELECT state FROM private.billing_catalog_versions WHERE id=$1 FOR UPDATE",
              [id],
            )
          ).rows[0];
          if (!fresh || fresh.state !== "draft") {
            throw new ApiError(
              "This draft was published or replaced by another request. Reload the catalog.",
              409,
            );
          }
          for (const offer of catalog.offers) {
            const priceId = priceIds[offer.id];
            if (!priceId) {
              throw new ApiError(
                "A Stripe price is missing for this draft. Reload and publish again.",
                409,
              );
            }
            await db.query(
              "INSERT INTO private.subscription_prices(plan,period,stripe_price_id,catalog_version) VALUES($1,'monthly',$2,$3) ON CONFLICT(plan,period) DO UPDATE SET stripe_price_id=$2,catalog_version=$3",
              [offer.id, priceId, version],
            );
            await db.query(
              "INSERT INTO private.subscription_price_history(stripe_price_id,plan,period,catalog_version) VALUES($1,$2,'monthly',$3) ON CONFLICT DO NOTHING",
              [priceId, offer.id, version],
            );
          }
          await db.query(
            "UPDATE private.billing_catalog_versions SET state='superseded' WHERE state='published'",
          );
          await db.query(
            "UPDATE private.billing_catalog_versions SET state='published',published_at=now() WHERE id=$1",
            [id],
          );
          await db.query("COMMIT");
        } catch (publishError) {
          await db.query("ROLLBACK").catch(() => {
            /* transaction may already be closed */
          });
          throw publishError;
        }
        result = {
          ok: true,
          version,
          message: "Published for new enrollments. Existing subscriptions are unchanged.",
        };
      } else if (action === "promotion-status") {
        // The coupon row is durable. End the transaction before the provider call
        // so a slow pause/resume cannot keep a connection or lock open.
        await db.query("COMMIT");
        committed = true;
        const promotionAccess = await stripeForMutation({
          details: { couponId: input.couponId ?? null },
          reply: (message) => ({
            ok: false,
            pending: true,
            syncStatus: "pending",
            message: `No promotion change was made. ${message}`,
          }),
        });
        if (promotionAccess.pending) return promotionAccess.pending;
        const stripe = promotionAccess.stripe;
        // Prefer durable coupon id; fall back to legacy promotion id lookup.
        if (input.couponId) {
          const updated = await setPromotionActive(
            db,
            stripe,
            uuid(input.couponId),
            input.active === true,
            actor,
            operation,
          );
          result = {
            ok: true,
            couponId: updated.id,
            promotion: updated.stripe_promotion_code_id,
            active: updated.active,
            syncStatus: updated.sync_status,
          };
        } else {
          const id = string(input.promotionId, "promotion identifier", 100);
          const promo = await stripe.promotionCodes.retrieve(id);
          const couponId =
            typeof promo.promotion.coupon === "string"
              ? promo.promotion.coupon
              : promo.promotion.coupon?.id;
          if (!couponId) throw new ApiError("Promotion ownership could not be verified.", 409);
          const managed = (
            await db.query(
              `SELECT id FROM private.billing_coupons WHERE stripe_promotion_code_id=$1
               UNION
               SELECT NULL::uuid WHERE EXISTS(
                 SELECT 1 FROM private.billing_admin_operations
                  WHERE action='coupon' AND state='succeeded' AND result->>'promotion'=$1
               )`,
              [id],
            )
          ).rows[0];
          if (!managed) throw new ApiError("Only platform-created promotions can be managed here.", 403);
          if (typeof input.active !== "boolean") throw new ApiError("Choose a promotion status.");
          if (managed.id) {
            const updated = await setPromotionActive(
              db,
              stripe,
              managed.id,
              input.active,
              actor,
              operation,
            );
            result = {
              ok: true,
              couponId: updated.id,
              promotion: updated.stripe_promotion_code_id,
              active: updated.active,
              syncStatus: updated.sync_status,
            };
          } else {
            await stripe.promotionCodes.update(
              id,
              { active: input.active },
              { idempotencyKey: operation },
            );
            const live = await stripe.promotionCodes.retrieve(id);
            if (live.active !== input.active) {
              throw new ApiError(
                "This promotion status change was superseded by a newer pause/resume. Refresh and try again.",
                409,
              );
            }
            result = {
              ok: true,
              promotion: id,
              active: live.active === true,
              syncStatus: live.active ? "synced" : "disabled",
            };
          }
        }
      } else if (action === "preview" || action === "change") {
        const user = uuid(input.userId);
        // Session advisory locks serialize this customer's billing work and, unlike
        // transaction locks, survive the COMMIT below. No transaction is held while
        // Stripe is called, and the locks are released in the finally block.
        const locks: string[] = [];
        // Fail closed instead of blocking: a second change for the same customer
        // is refused at once, so a held lock can never turn into a stalled request.
        const holdLock = async (key: string) => {
          const acquired = (
            await db.query("SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS ok", [key])
          ).rows[0]?.ok;
          if (acquired !== true) {
            throw new ApiError(
              "Another billing change is in progress for this customer. Try again in a moment.",
              409,
            );
          }
          locks.push(key);
        };
        try {
          await holdLock("billing:" + user);
          const local = (
            await db.query("SELECT * FROM private.subscriptions WHERE user_id=$1 FOR UPDATE", [
              user,
            ])
          ).rows[0];
          if (!local?.subscription_id)
            throw new ApiError(
              "This customer has no recurring subscription. Use a customer-approved checkout.",
              409,
            );
          await holdLock("subscription:" + local.subscription_id);
          await db.query("COMMIT");
          committed = true;

          const subscriptionAccess = await stripeForMutation({
            details: { userId: user },
            reply: (message) => ({
              ok: false,
              pending: true,
              syncStatus: "pending",
              message: `No subscription change was made. ${message}`,
            }),
          });
          if (subscriptionAccess.pending) return subscriptionAccess.pending;
          const stripe = subscriptionAccess.stripe;

          const current = await stripe.subscriptions.retrieve(local.subscription_id, {
            expand: ["discounts"],
          });
        const customer =
          typeof current.customer === "string" ? current.customer : current.customer.id;
        if (customer !== local.customer_id || current.metadata.user_id !== user)
          throw new ApiError("Subscription ownership could not be verified.", 409);
        const dispatch =
          action === "change"
            ? (
                await db.query(
                  "SELECT * FROM private.billing_change_dispatches WHERE operation_id=$1",
                  [operation],
                )
              ).rows[0]
            : null;
        if (
          !dispatch &&
          (!["active", "trialing"].includes(current.status) ||
            current.pending_update ||
            current.schedule ||
            current.cancel_at_period_end)
        )
          throw new ApiError("Resolve the subscription's current or scheduled billing state first.", 409);
        if (action === "preview") {
          const plan = String(input.plan);
          const v4 = ["starter", "professional", "business"].includes(plan);
          if (!v4 && !["individual", "team"].includes(plan))
            throw new ApiError("Choose a current subscription plan.");
          const period =
            v4 && input.period === "annual" ? ("annual" as const) : ("monthly" as const);
          if (!v4 && input.period === "annual")
            throw new ApiError("Annual billing is available for Starter, Professional, and Team.");
          const seats =
            plan === "team" || plan === "business"
              ? integer(input.seats, "seats", 3, 1000)
              : 1;
          const members = (
            await db.query(
              "SELECT count(DISTINCT m.user_id)::int n FROM private.memberships m JOIN private.organizations o ON o.id=m.organization_id WHERE o.owner_id=$1 AND m.active",
              [user],
            )
          ).rows[0].n;
          if (members > seats)
            throw new ApiError("Deactivate or reassign teammates before reducing seats.", 409);
          const catalog = v4 ? null : await currentCatalog(),
            version = v4 ? pricingV4Version : catalog!.version,
            extraPlan = v4 ? "business_extra" : "team_extra",
            lines: { price: string; quantity: number }[] = [];
          for (const [name, quantity] of [
            [plan, 1],
            ...((plan === "team" || plan === "business") && seats > 3
              ? [[extraPlan, seats - 3]]
              : []),
          ] as [string, number][]) {
            const map = (
              await db.query(
                "SELECT stripe_price_id,catalog_version FROM private.subscription_prices WHERE plan=$1 AND period=$2",
                [name, period],
              )
            ).rows[0];
            const offer = v4
              ? name === "business_extra"
                ? pricingV4ExtraSeat
                : pricingV4Offer(name)
              : catalog!.offers.find((o) => o.id === name);
            if (!map || map.catalog_version !== version || !offer)
              throw new ApiError("Published price mapping is unavailable.", 409);
            const expectedAmount = Number(
              period === "annual"
                ? (offer as { annual?: number | null }).annual
                : (offer as { monthly?: number | null }).monthly,
            );
            if (!Number.isSafeInteger(expectedAmount) || expectedAmount < 0)
              throw new ApiError("Published price amount is unavailable.", 409);
            const price = await stripe.prices.retrieve(map.stripe_price_id);
            if (
              price.product !== `zenvio_${name}_${v4 ? "v4" : "v3"}` ||
              price.currency !== "usd" ||
              !price.active ||
              price.unit_amount !== expectedAmount ||
              price.recurring?.interval !== (period === "annual" ? "year" : "month") ||
              price.recurring.interval_count !== 1
            )
              throw new ApiError("Price verification failed.", 409);
            lines.push({ price: price.id, quantity });
          }
          const items = [
            ...current.items.data
              .filter((i) => !lines.some((l) => l.price === i.price.id))
              .map((i) => ({ id: i.id, deleted: true as const })),
            ...lines.map((l) => ({
              ...l,
              ...(current.items.data.find((i) => i.price.id === l.price)
                ? { id: current.items.data.find((i) => i.price.id === l.price)!.id }
                : {}),
            })),
          ];
          const prorationDate = Math.floor(Date.now() / 1000),
            preview = await stripe.invoices.createPreview({
              customer,
              subscription: current.id,
              subscription_details: { items, proration_date: prorationDate },
            });
          result = {
            ok: true,
            userId: user,
            subscription: current.id,
            fingerprint: fingerprint(current),
            items,
            seats,
            plan,
            period,
            catalogVersion: version,
            prorationDate,
            amountDue: preview.amount_due,
            currency: preview.currency,
            expiresAt: Date.now() + 300000,
          };
        } else if (dispatch) {
          if (
            dispatch.actor_id !== actor ||
            dispatch.user_id !== user ||
            dispatch.subscription_id !== current.id ||
            Date.now() - new Date(dispatch.created_at).getTime() > 23 * 3600000
          )
            throw new ApiError(
              "This attempted change requires manual Stripe reconciliation before retry.",
              409,
            );
          const targetSeats = Number(
            (dispatch.request as { targetSeats?: number } | null)?.targetSeats,
          );
          if (Number.isInteger(targetSeats) && targetSeats > 0) {
            // The transaction already ended, so an advisory xact lock here would
            // be released at the end of its own statement. The capacity triggers
            // and the fresh seat count keep this check honest.
            const occupied =
              (
                await db.query(
                  "SELECT count(DISTINCT m.user_id)::int n FROM private.memberships m JOIN private.organizations o ON o.id=m.organization_id WHERE o.owner_id=$1 AND m.active",
                  [user],
                )
              ).rows[0]?.n || 0;
            if (occupied > targetSeats) {
              throw new ApiError(
                "Team membership changed while this seat reduction was pending. Preview again before reducing seats.",
                409,
              );
            }
          }
          const dispatchRequest = { ...(dispatch.request as Record<string, unknown>) };
          delete dispatchRequest.targetSeats;
          await stripe.subscriptions.update(current.id, dispatchRequest as never, {
            idempotencyKey: operation,
          });
          const refreshed = await stripe.subscriptions.retrieve(current.id, {
            expand: ["discounts"],
          });
          await db.query("BEGIN");
          try {
            await saveSubscription(db, refreshed, user);
            await db.query("COMMIT");
          } catch (saveError) {
            await db.query("ROLLBACK").catch(() => {});
            throw saveError;
          }
          result = {
            ok: true,
            message: "Previously attempted Stripe change reconciled without another charge.",
          };
        } else {
          const preview = (
            await db.query(
              "SELECT result,actor_id FROM private.billing_admin_operations WHERE id=$1 AND action='preview' AND state='succeeded'",
              [uuid(input.previewId)],
            )
          ).rows[0];
          const p = preview?.result;
          if (
            !p ||
            preview.actor_id !== actor ||
            p.userId !== user ||
            p.subscription !== current.id ||
            p.expiresAt < Date.now() ||
            p.fingerprint !== fingerprint(current) ||
            input.confirm !== true ||
            input.amountDue !== p.amountDue
          )
            throw new ApiError(
              "The preview expired or changed. Preview and confirm the current amount again.",
              409,
            );
          // Same as the recovery path: no transaction is open here, so an
          // advisory xact lock would protect nothing.
          const occupied =
            (
              await db.query(
                "SELECT count(DISTINCT m.user_id)::int n FROM private.memberships m JOIN private.organizations o ON o.id=m.organization_id WHERE o.owner_id=$1 AND m.active",
                [user],
              )
            ).rows[0]?.n || 0;
          if (occupied > p.seats)
            throw new ApiError("Team membership changed. Preview again before reducing seats.", 409);
          const request = {
            items: p.items,
            payment_behavior: "pending_if_incomplete" as const,
            proration_behavior: "always_invoice" as const,
            proration_date: p.prorationDate,
            targetSeats: p.seats,
          };
          await pool.query(
            "INSERT INTO private.billing_change_dispatches(operation_id,actor_id,user_id,subscription_id,request) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
            [operation, actor, user, current.id, JSON.stringify(request)],
          );
          const { targetSeats: _ignoredTargetSeats, ...stripeChange } = request;
          const updated = await stripe.subscriptions.update(current.id, stripeChange as never, {
            idempotencyKey: operation,
          });
          await db.query("BEGIN");
          try {
            await saveSubscription(db, updated, user);
            await db.query("COMMIT");
          } catch (saveError) {
            await db.query("ROLLBACK").catch(() => {});
            throw saveError;
          }
          result = {
            ok: true,
            message: updated.pending_update
              ? "Payment is required before the change takes effect."
              : "Subscription updated; Stripe webhooks will reconcile subsequent changes.",
          };
        }
        } finally {
          for (const key of locks.reverse()) {
            try {
              const unlocked = (
                await db.query("SELECT pg_advisory_unlock(hashtextextended($1,0)) AS ok", [key])
              ).rows[0]?.ok;
              if (unlocked !== true) discardConnection = true;
            } catch {
              discardConnection = true;
            }
          }
          if (discardConnection) {
            // Fail closed: a connection that may still hold this customer's lock
            // must never go back to the pool. Closing it releases every session
            // lock it holds, so the next request cannot inherit it.
            console.error(
              "Zenvio billing: session lock release failed; the connection will be discarded.",
            );
          }
        }
      } else throw new ApiError("Unknown billing action.");
    }
    await db.query(
      "UPDATE private.billing_admin_operations SET state='succeeded',result=$2,error=NULL,updated_at=now() WHERE id=$1",
      [operation, JSON.stringify(result)],
    );
    await db.query(
      "INSERT INTO private.operation_log(actor_id,action,details) VALUES($1,'admin_billing_'||$2,$3)",
      [actor, action, JSON.stringify({ operation, reason, userId: input.userId || null, result })],
    );
    await db.query("COMMIT");
    committed = true;
    return result;
  } catch (e) {
    if (!committed) {
      try {
        await db.query("ROLLBACK");
      } catch {
        /* transaction may already be closed */
      }
      await db.query(
        "UPDATE private.billing_admin_operations SET state='failed',error=$2,updated_at=now() WHERE id=$1 AND actor_id=$3 AND payload_hash=$4 AND state<>'succeeded'",
        [
          operation,
          e instanceof ApiError
            ? e.message
            : "Provider synchronization failed; retry the same operation identifier.",
          actor,
          payload,
        ],
      );
    }
    throw e instanceof ApiError
      ? e
      : new ApiError(
          "Billing synchronization failed. No successful local change was committed. Retry the same operation identifier.",
          503,
        );
  } finally {
    db.release(discardConnection ? true : undefined);
  }
}
