# ZENVIO PRODUCTION RELEASE HANDOFF

**Prepared:** 2026-11-30
**Status:** Release candidate committed locally. **Not pushed, not merged, not deployed.**
**No production system was modified during this preparation.** Stripe, Vercel, Neon and Resend were read only.

---

## 1. Release identity

| Item | Value |
|---|---|
| Repository | `tylperry1/Zenvio` |
| Working branch | `freebuff/d284f4d9288638dd76612b7a` |
| Base commit | `3cdcf8c321bc3250a982cc15bac6aa71a3ea5c9d` — "Shorten the Professional capacity bullet." |
| Base = current `origin/main`? | **Yes.** `cloud_git fetch` returned `FETCH_HEAD = 3cdcf8c…`; the base is an ancestor of `main` and `main` has no commit the branch lacks. |
| Release commit | `a02ef55bb79f1ea3094e9b3194e9da8ab8df0cd4` — "fix: harden email verification and clear launch layout defects" |
| Branch HEAD at handoff | `a02ef55` plus one docs commit containing this file |
| Commits ahead of main | 2 |
| Production deployment at audit time | Vercel project `zenvio` (team `tyler-perrys-projects`), production deployment `dpl_GDaYEU2MjWnYazDnq1APfUhkub4r`, alias `gozenvio.com`, serving `3cdcf8c` |

No rebase, merge or force operation was performed. The branch is a clean fast-forward of `main`.

---

## 2. Files in the release commit (26)

**Modified (24)**

| File | Purpose |
|---|---|
| `.env.example` | Documents vault-first email config and fail-closed signup |
| `src/lib/auth.ts` | Single readiness source, async cached instance, `resetAuth()`, 24 h verification expiry, hard failure on unready send |
| `src/lib/mail.ts` | Vault-first `mailReady()` with env fallback; requires provider message id |
| `src/app/api/auth/route.ts` | Signup mail gate, `verify-resend`, `EMAIL_NOT_VERIFIED` handling, accurate failure copy |
| `src/components/auth-form.tsx` | Controlled email field, resend-verification button |
| `src/app/api/admin/operations/route.ts` | Drops cached auth instance when a sender is saved |
| `src/app/api/admin/users/route.ts` | Awaits `mailConfigured()` and async auth |
| `src/app/admin/layout.tsx`, `src/app/admin/page.tsx`, `src/app/app/page.tsx` | Await async `getAuth()` |
| `src/app/api/admin/team/route.ts`, `src/app/api/owner/setup/route.ts`, `src/app/api/teams/route.ts`, `src/app/api/auth/[...all]/route.ts` | Await async `getAuth()` |
| `src/lib/server.ts`, `src/lib/shell-session.ts`, `src/lib/theme-session.ts`, `src/lib/studio/shopper.ts`, `src/middleware.ts` | Await async `getAuth()` |
| `src/components/public-chat.tsx` | Launcher removed from auth pages and `/pricing` |
| `src/app/globals.css` | Single-column invite banner ≤760 px; 112 px mobile auth clearance |
| `src/app/marketing.css` | Pricing bottom clearance 84 → 132 px |
| `src/components/entitlement-admin.tsx` | Removes stale v3/v4 preview copy |
| `tests/resend-delivery.test.mjs` | Corrects a test that pinned the old bypass behavior |

**New (2)**

| File | Purpose |
|---|---|
| `tests/launch-email-verification.test.mjs` | 139-line regression suite (6 tests) |
| `ZENVIO_FINAL_LAUNCH_EXECUTION_REPORT.md` | Prior execution record |

**Review result:** 196 insertions / 57 deletions in source and tests before the docs; no schema file, dependency, lockfile, workflow, `vercel.json`, Stripe object or secret touched. Every `getAuth()` edit is a mechanical `await` of the same call. The only behavior changes are the email/verification path, the launcher page set and three CSS rules.

### Secret scan

The complete diff and the new test file were scanned for `sk_live`, `sk_test`, `rk_live`, `whsec_`, Resend `re_…` keys, connection strings, JWTs and private-key blocks: **no matches**. No credential, token or customer identifier is present. Production environment values were read as names and types only, never used or copied.

### Unapproved production changes

None included. Not performed in this preparation: push, merge, deploy, migration, Stripe mutation, Resend change, dashboard write. The only writes were to this workspace.

---

## 3. Verification results (re-run after the final edit)

| Command | Result |
|---|---|
| `npm ci` (deps had been dropped by the checkpoint restore) | 158 packages, lockfile preserved |
| `npm run typecheck` (`tsc --noEmit`) | **exit 0** |
| `npm test` (`node --test tests/*.test.mjs`) | **655 tests, 655 pass, 0 fail, 0 skipped**, 18.6 s |
| `npm run build` (`pdf worker → migrate --if-configured → next build`) | **exit 0** |
| `git diff --check` | **clean (0)** |

Not executable in this environment (unchanged from the execution report): PostgreSQL-backed integration suites, Playwright browser suites, real email delivery, Stripe sandbox acceptance, production DB inspection.

---

## 4. Email configuration requirements

### Current state — not determinable from here

The Integration Vault is encrypted and readable only through an authenticated Master Admin session. Its contents cannot be inspected from this workspace, and the Vercel production inventory contains **no `RESEND_API_KEY` and no `AUTH_EMAIL_FROM`**. Whether a verified sender exists is therefore **unknown**; do not assume either way.

### Required before deploy (blocking)

A sender must exist in the vault or the environment, or every new signup returns 503 after this release lands.

1. Sign in to `https://gozenvio.com/admin` as the owner.
2. Open **Connections** (integration settings).
3. Save **Resend API key** — a full-access key (`re_…`) for the Resend account that owns the sending domain.
4. Save **Sender address** — a `From` on a **verified** domain, e.g. `Zenvio <hello@gozenvio.com>`. A temporary `onboarding@resend.dev` sender only delivers to the account owner.
5. In the Resend dashboard confirm the domain shows **Verified** (SPF and DKIM green).
6. Saving either field drops the cached auth instance **in the instance that handled the save**. Other warm serverless instances keep their previous state until recycled. Because of that, **save the sender before merging**, or trigger a redeploy after saving.

Alternative (environment path): set `RESEND_API_KEY` and `AUTH_EMAIL_FROM` in Vercel → Project → Settings → Environment Variables → Production. Do not paste these values into chat, a file, or a commit.

### Verification-email test (after configuration, before or immediately after deploy)

1. Prepare a real mailbox you control that is **not** `MASTER_ADMIN_EMAIL` and not an existing account.
2. Confirm signup is open: `curl -s https://gozenvio.com/api/config` → `"accounts": true, "signupOpen": true`.
3. In a private window open `https://gozenvio.com/sign-up`, complete the form with that address.
4. Expected: HTTP 200 with `{"message":"Check your email to confirm your account, then sign in."}` and **no session cookie**. If you instead receive 503 "new workspaces can’t be created yet", the sender is not readable by the running instance — repeat step 4–6 above.
5. Check the inbox (and spam). The message subject is **"Verify your Zenvio email"**. Header `From` must equal the configured sender; check `Authentication-Results` for `spf=pass` and `dkim=pass`.
6. Before clicking the link, attempt sign-in with the same password. Expected: "Verify your email before signing in…" plus a **Resend verification email** action.
7. Click the link. It opens `/app`; the account is verified and sign-in now succeeds.
8. Click the same link again. Expected: it is consumed and cannot be reused (24 h expiry, single use).
9. Owner diagnostics (secret stays in your shell):
   `curl -s -H "Authorization: Bearer $CRON_SECRET" "https://gozenvio.com/api/jobs?probe=1"`
   Expected: `configured: true`, `emailDiagnostics.credentialStatus: "accepted"`, `emailDiagnostics.domainStatus: "verified"`.
10. Delete the test account from Master Admin → Users when finished.

### Public signup behavior after this release

| Sender state | `POST /api/auth` `sign-up` |
|---|---|
| Ready | Creates the pending account, sends the verification link, returns "Check your email…", no session |
| Not ready | **503** "We can’t send verification email right now, so new workspaces can’t be created yet." No account is created |
| Provider rejects or returns no message id | 503 generic "couldn’t finish setting up your account" — no false success |

Existing unverified accounts (created before this release) will be stopped at sign-in and offered a resend. `/api/config` still reports `signupOpen: true` when launch controls allow signups; that flag describes the launch switch, not mail readiness.

---

## 5. Stripe webhook requirements

Read live from Stripe (account `Zenvio, LLC`) on 2026-11-30. Destination **`we_1Ua4tqQMz0wiUqo0tvGA5VqC`**, URL `https://gozenvio.com/api/billing/webhook`, status `enabled`, `events_from: self`, last updated 2026-11-12. Do **not** recreate it and do **not** replace the event list.

### Currently enabled (24)

```
entitlements.active_entitlement_summary.updated
invoice.created
invoice.finalized
invoice.finalization_failed
invoice.paid
invoice.payment_action_required
invoice.payment_failed
invoice.upcoming
invoice.updated
payment_intent.created
payment_intent.succeeded
subscription_schedule.aborted
subscription_schedule.canceled
subscription_schedule.completed
subscription_schedule.created
subscription_schedule.expiring
subscription_schedule.released
subscription_schedule.updated
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
checkout.session.completed
checkout.session.async_payment_succeeded
charge.refunded
```

### Precise difference — 7 events handled by `src/lib/stripe-webhook.ts` but not subscribed

| Event | Code path | Impact if absent | Priority |
|---|---|---|---|
| `checkout.session.expired` | `handleEvent` terminal branch → `failAddon("expired")` | Abandoned add-on checkouts stay `pending` locally instead of `expired` | **Add** |
| `checkout.session.async_payment_failed` | terminal branch → `failAddon("failed")`, and subscription re-sync | Failed delayed payment never releases the order or corrects subscription state | **Add** |
| `charge.failed` | invoice lookup → subscription sync; else add-on payment failure | Past-due subscriptions and failed add-on charges are not reflected until a later event | **Add** |
| `customer.subscription.paused` | `SUBSCRIPTION_EVENTS` → `syncVerifiedSubscription` | A paused subscription can keep showing as active | **Add** |
| `customer.subscription.resumed` | `SUBSCRIPTION_EVENTS` → `syncVerifiedSubscription` | A resumed subscription can stay paused | **Add** |
| `invoice.payment_succeeded` | `INVOICE_EVENTS` | **No functional impact:** `invoice.paid` is already enabled and routes through the identical branch for the same invoice object | Optional |
| `customer.updated` | returns `"ignored"` | **No functional impact:** the handler deliberately never rewrites billing identity | Optional |

**Net:** add the 5 required events. The other 2 are legacy/duplicate coverage and can be added for log completeness or skipped.

### Owner procedure (needs approval; changes live settings)

Stripe Dashboard → Developers → Webhooks → `we_1Ua4tqQMz0wiUqo0tvGA5VqC` → **Update destination** → *Select events* → add the five names above, keeping every existing selection → Save. Do not change the URL or signing secret. Then send a test event (`invoice.paid`) and confirm `private.stripe_webhook_events` records it with `status = 'processed'` or `'ignored'` and never `'failed'`.

Nothing in this release requires the webhook change to function; paid enrollment stays closed regardless (see §9).

---

## 6. Neon database readiness

### Facts

- `npm run build` is `node scripts/pdf-worker.mjs && node scripts/migrate.mjs --if-configured && next build`. **Migrations run at Vercel build time**, not at request time.
- It connects to `DATABASE_URL_UNPOOLED || DATABASE_URL` (direct connection, not the pooler), takes `pg_advisory_lock('zenvio-migrations')`, and skips entirely when `VERCEL_ENV=preview`.
- Each file is applied in its own transaction and recorded in `private.schema_migrations(name, checksum)`. An applied file whose checksum changes aborts the build ("Applied migration changed").
- Migration 110 is forward-only: there is no rollback file for it.

### Migration 110 — exact effects

`postgres/migrations/110_single_billing_catalog.sql`:

1. **Additive:** copies `enrollmentEnabled` from the retired `pricing_v4` settings JSON into a new `billing` key, only if `billing` does not already exist (never overwrites).
2. **Destructive (settings only):** deletes `private.platform_settings` rows with keys `pricing` and `pricing_v3_launch_promotion`. No current code reads them; they are retired rate/promotion settings.
3. **Normalizes billing metadata:** any `catalog_targets` containing `v3` or `v4` (or NULL) becomes `ARRAY['plans']` on `private.billing_coupons` and `private.billing_addons`.
4. **Tightens constraints:** drops existing `catalog_targets` constraints on those two tables, sets the default to `ARRAY['plans']`, and adds `CHECK (catalog_targets = ARRAY['plans'])`.
5. **Untouched:** subscriptions, invoices, prices, price mappings, payment history, users, appointments.

Risk: if any code path still writes `catalog_targets` with `v3`/`v4`, that insert fails after 110. The current source writes the single catalog, so this is expected to be safe, but confirm with the queries below before approving.

### Verification queries (run in Neon SQL Editor — read only)

```sql
-- 0. Which database/role am I on?
select current_database(), current_user, version();

-- 1. Does the migration ledger exist at all?
select to_regclass('private.schema_migrations') as ledger;

-- 2. What is recorded? (compare against the repo)
select name, checksum, applied_at
from private.schema_migrations
order by name;

-- 3. The three recent migrations this release depends on
select name, applied_at
from private.schema_migrations
where name like '106%' or name like '107%' or name like '110%'
order by name;
-- Expected after deploy: 110_single_billing_catalog.sql present exactly once.

-- 4. Settings state (110's only deletions)
select key from private.platform_settings order by key;
-- Expected after deploy: 'billing' present; 'pricing' and
-- 'pricing_v3_launch_promotion' absent.

-- 5. Constraint state after 110
select conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid in ('private.billing_coupons'::regclass,'private.billing_addons'::regclass)
  and conname like '%catalog_targets%';
-- Expected: a single check constraint per table with = ARRAY['plans'::text].

-- 6. Any row that would violate the tightened constraint?
select 'coupons' as t, catalog_targets, count(*)
from private.billing_coupons group by 1,2
union all
select 'addons', catalog_targets, count(*)
from private.billing_addons group by 1,2;

-- 7. Baseline counts to compare after deploy
select
  (select count(*) from public."user")            as users,
  (select count(*) from private.subscriptions)    as subscriptions,
  (select count(*) from private.billing_coupons)  as coupons,
  (select count(*) from private.billing_addons)   as addons;

-- 8. Webhook health (last 20 deliveries)
select id, type, status, attempts, error, received_at
from private.stripe_webhook_events
order by received_at desc limit 20;
```

### Backup and restore requirements (must be recorded before merge)

1. **Note the PITR window** on the Neon project (Settings → Storage/History). Confirm it covers at least the deploy window plus 24 h.
2. **Create a manual restore point**: Neon → Branches → *New branch* → from `main`, at current time, name `pre-release-<date>`. This is the pre-110 snapshot.
3. **Rehearse the restore**: create a scratch branch from that snapshot, point a local `DATABASE_URL` at it, run `npm run build` (or `npm run db:migrate`) and confirm the app boots and 110 applies cleanly on a copy before touching production.
4. Record in the release ticket: PITR window, snapshot branch name, rehearsal result, and the count row from query 7.
5. Post-deploy, re-run queries 1–7 and confirm 110 is recorded once, `billing` exists, the two retired keys are gone, constraints match, and counts for users/subscriptions are unchanged.

**No production migration was applied during this preparation.** 110 applies during the next production build.

---

## 7. Exact deployment procedure (owner only)

Prerequisites: §4 sender confirmed; §6 snapshot branch created and recorded; §5 decision on webhook events.

```bash
# 0. Local pre-flight (already green, re-run only if anything changed)
npm ci
npm run typecheck && npm test && npm run build
git diff --check && git status --short   # must be clean

# 1. Publish the branch (owner approval required)
git push origin freebuff/d284f4d9288638dd76612b7a

# 2. Open the PR against main (base 3cdcf8c)
gh pr create --base main --head freebuff/d284f4d9288638dd76612b7a \
  --title "Harden email verification and clear launch layout defects" \
  --body-file ZENVIO_PRODUCTION_RELEASE_HANDOFF.md

# 3. Merge only after review; squashing is safe (no history dependency)
#    Vercel builds main automatically: migrate --if-configured -> next build

# 4. Confirm the deployment
#    Vercel -> zenvio -> Deployments: newest production build READY and PROMOTED
#    Build log must show the migration step and "everything up to date" or the
#    three new migrations applied, with no "Applied migration changed" error.
```

Do **not** run `npm run db:migrate` against production by hand; the build owns that step. Do not enable `BILLING_VALIDATED`, do not turn on enrollment, and do not toggle paid features as part of this release.

### Post-deployment smoke test

Run in order; stop and roll back on any failure marked **blocker**.

| # | Check | Expected |
|---|---|---|
| 1 | `curl -sS -o /dev/null -w '%{http_code}' https://gozenvio.com/api/health` | `200`; body `"status":"ok"` |
| 2 | `curl -s https://gozenvio.com/api/config` | `accounts: true`; signup state as intended |
| 3 | `curl -s https://gozenvio.com/api/pricing` | `previewOnly: true`; $9.99/$19.99/$34.99 exact |
| 4 | **Blocker** — open `https://gozenvio.com/pricing` at 390 px | No floating chat over Enterprise text; page scrolls to the footer |
| 5 | **Blocker** — register the test mailbox (§4 steps 3–8) | Email arrives, link verifies, unverified sign-in is blocked, resend works |
| 6 | Sign in, complete onboarding, publish a booking page | Booking page renders publicly |
| 7 | **Blocker** — book, reschedule, cancel with a second browser | Appointment recorded, confirmation email arrives, no cross-tenant visibility |
| 8 | `/api/jobs?probe=1` with `CRON_SECRET` | `configured: true`, scheduler healthy |
| 9 | Neon queries §6 (1–7) | 110 recorded once; counts unchanged |
| 10 | Stripe send test event `invoice.paid` | Recorded `processed`/`ignored`, never `failed` |
| 11 | Vercel runtime logs for 10 min | No 5xx on `/api/auth`, `/api/billing/webhook`, `/app` |

If step 5 or 7 fails, roll back before announcing launch.

---

## 8. Rollback procedure

**Application (fast):** Vercel → `zenvio` → Deployments → select `dpl_GDaYEU2MjWnYazDnq1APfUhkub4r` (the last deployment serving `3cdcf8c`) → **Promote to Production**. Alias `gozenvio.com` returns to the prior build in under a minute. Confirm with `/api/health` and one sign-in.

**Note on the database:** rolling the code back does **not** revert migration 110, and 110 is not reversed by the build. In practice this is safe because 110 only removes unread settings keys and tightens `catalog_targets` to `plans` — but any older code that writes `v3`/`v4` targets would fail after 110. If that is a real risk, restore instead of rolling back code alone.

**Database (only if data is wrong):**
1. Stop writes (promote the previous deployment; optionally enable maintenance mode in Master Admin).
2. In Neon, create a branch from the `pre-release-<date>` snapshot (or PITR to a timestamp before the build).
3. Repoint `DATABASE_URL` / `DATABASE_URL_UNPOOLED` at the restored branch, redeploy, verify with queries §6.
4. Keep the damaged branch for inspection; do not delete it during the incident.

**Stripe:** no Stripe object is changed by this release, so no provider rollback is needed. If the webhook event list was edited, restore the previous selection manually; event delivery history is unaffected.

---

## 9. What this release does *not* enable

| Item | State after deploy |
|---|---|
| Paid enrollment | **Closed.** `previewOnly: true`, no enrollment plans, `BILLING_VALIDATED` unset, no recorded sandbox acceptance. `BILLING_CHECKOUT_ENABLED=true` in Vercel is inert without the other gates. |
| Live billing catalog | Unchanged: 8 canonical v4 prices active; v3 prices already inactive and retained for historical invoices. |
| Advertising / affiliate | Not implemented; nothing to enable. |
| Any new env var | Not required by this release. Saving a sender uses the existing vault or existing variable names. |

---

## 10. Sign-off checklist

- [ ] Base commit `3cdcf8c` confirmed as `origin/main`
- [ ] Release commit `a02ef55` reviewed; 26 files, no secrets, no schema or dependency change
- [ ] `typecheck` 0, `test` 655/655, `build` 0, `diff --check` 0
- [ ] Sender confirmed in Admin → Connections (or Vercel env) and a test email delivered
- [ ] Webhook: 5 required events added to `we_1Ua4tqQMz0wiUqo0tvGA5VqC`
- [ ] Neon snapshot branch + PITR window recorded; restore rehearsed
- [ ] Migration 110 implications reviewed (settings deletions, `catalog_targets` constraint)
- [ ] Rollback target `dpl_GDaYEU2MjWnYazDnq1APfUhkub4r` recorded
- [ ] Owner approval to push / merge / deploy
- [ ] Post-deployment smoke test §7 completed

**Verdicts for this release:** core scheduling product — **GO once email sender and smoke test pass**; paid enrollment — **NO-GO**; advertising/affiliate — **NO-GO**.
