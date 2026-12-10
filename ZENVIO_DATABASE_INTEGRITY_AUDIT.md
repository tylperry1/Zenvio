# ZENVIO_DATABASE_INTEGRITY_AUDIT

**Audit date:** 2026-12-06
**Auditor:** Independent data-layer review (sub-audit, read-only)
**Repository:** tylperry1/Zenvio @ `03be42e`
**Scope:** All 109 files in `postgres/migrations/`, the legacy `supabase/migrations/`, the runtime data
access layer (`src/lib/db.ts`, `src/lib/postgres-backend.ts`, direct `pg` usage), and the migration runner
`scripts/migrate.mjs`.
**Method:** Static review of every migration and the data-access code. No database connection, no SQL was
executed, no migration was applied, and no production data was read. Runtime integrity is **not tested**.

---

## 1. Executive summary

The schema is unusually disciplined for a project of this size: money is stored in integer cents with
CHECK constraints, every timestamp is `timestamptz` (416 occurrences, zero naive `timestamp` columns),
double-booking is blocked by a Postgres exclusion constraint as well as application locking, and migrations
run under an advisory lock, one transaction per file, with SHA-256 checksum enforcement.

The material weakness is **not** table design but the **tenant boundary's last line of defence**. Of 214
tables, 68 enable RLS and only 5 public tables carry the 10 RLS policies in the repo; no table uses
`FORCE ROW LEVEL SECURITY`. The application's dominant data path opens the pool as the database owner and
filters by `user_id` in hand-written SQL, so RLS is bypassed for most queries. Tenant isolation therefore
rests on every query author remembering the ownership predicate. No confirmed cross-tenant leak was found
in this review, but there is no database-level backstop if one predicate is missed.

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 3 |
| Low | 3 |
| Informational | 2 |

---

## 2. Inventory

| Item | Measured value |
|---|---|
| Migration files | 109 (`postgres/migrations/001_postgres.sql` … `109_*`) |
| Legacy migrations | 4 SQL files in `supabase/migrations/` + `supabase/admin/assign_master_admin.sql` |
| Distinct tables created | 214 |
| Public tables | `user`, `session`, `account`, `verification`, `rateLimit`, `profiles`, `event_types`, `availability`, `contacts`, `bookings` |
| Private tables | 203 operational tables (billing, marketplace, support, messaging, documents, analytics, AI, NFC, growth, supplier, video) |
| RLS enabled | 68 tables |
| RLS forced | 0 tables |
| RLS policies | 10, covering 5 tables (`profiles`, `event_types`, `availability`, `contacts`, `bookings`) |
| SECURITY DEFINER functions | 35 files; every one sets `search_path` (verified with `grep -rL search_path`) |
| `timestamptz` columns | 416 |
| Naive `timestamp` columns | 0 |
| Integer-cents money columns | present with non-negative / range CHECKs |
| Migration prefix collisions | `034`, `037`, `095`, `096` (two files each) |

Core relationships verified in DDL:
- `profiles.id → user.id ON DELETE CASCADE`.
- `event_types.user_id → profiles.id`, unique `(user_id, slug)` and `(id, user_id)`.
- `bookings.(event_id, user_id) → event_types.(id, user_id)` — a booking cannot reference another tenant's event type.
- `contacts.user_id → profiles.id`, unique `(user_id, email)`.
- `session`/`account` → `user` with `ON DELETE CASCADE`; auth tables are `REVOKE ALL` from `anon, authenticated`.
- `bookings` exclusion: `EXCLUDE USING gist (user_id WITH =, tstzrange(starts_at, blocked_until, '[)') WITH &&) WHERE (status='confirmed')` (`001_postgres.sql:78`).

---

## 3. Findings

### DB-01 — Tenant isolation has no database-level backstop for the main query path
- **Severity:** MEDIUM (Impact: High if a predicate is missed; Likelihood: Low–Medium)
- **Category:** Authorization / tenant isolation / defence in depth
- **Component:** `src/lib/db.ts`, `src/lib/postgres-backend.ts`, direct `pg` queries in `src/lib` and `src/app/api`
- **Evidence:**
  - `src/lib/db.ts` creates one pool from `DATABASE_URL` with no `SET ROLE`; every route that imports
    `getPool()` executes as the connection's owner.
  - `src/lib/postgres-backend.ts:141-152` is the only place that does `set local role authenticated` and
    sets `zenvio.user_id`; that adapter serves a small set of legacy tables/RPCs, not the 200+ private tables.
  - Only `public.profiles`, `event_types`, `availability`, `contacts`, `bookings` have policies
    (`001_postgres.sql:88-104`). No `FORCE ROW LEVEL SECURITY` exists anywhere in 109 migrations.
  - `auth.uid()` reads `current_setting('zenvio.user_id')` (`001_postgres.sql:10`), so policies only work
    when the app explicitly enters the `authenticated` role.
- **Reproduction:** Static. Any new endpoint that queries `private.*` or `public.bookings` without
  `WHERE user_id = $sessionUser` returns another tenant's rows, and RLS will not stop it because the pool
  is the owner.
- **Actual vs expected:** Actual: isolation is enforced by application SQL. Expected (defence in depth):
  isolation should also be enforced by the database for authenticated sessions.
- **Impact:** A single missed ownership predicate, a future refactor, or SQL injection becomes a
  cross-tenant data breach rather than a contained error.
- **Recommended correction:** Run tenant-facing queries through a non-owner role with `FORCE RLS` and
  policies covering every tenant table, or add a query wrapper that always injects `user_id` and rejects
  raw `getPool()` use in routes. Add two-tenant integration fixtures that assert 404/empty for foreign IDs.
- **Verification:** Confirmed by static analysis. Runtime RLS behaviour **not tested** (no DB).
- **Remediation:** Open.

### DB-02 — RLS enabled on 63 private tables with no policies: safe today, fragile operationally
- **Severity:** LOW
- **Category:** Schema consistency
- **Evidence:** 68 `ENABLE ROW LEVEL SECURITY` statements vs. 10 `CREATE POLICY` statements; the 63
  policy-less tables are deny-all to `authenticated`/`anon`.
- **Impact:** Deny-all is the safe default, but if any future grant is added to `authenticated` for one of
  these tables, all rows become invisible rather than tenant-filtered — an outage that looks like data loss.
- **Correction:** Document the intended model (owner-only private schema) and add a migration lint that
  requires a policy whenever a private table is granted to `authenticated`.
- **Verification:** Confirmed static. **Remediation:** Open.

### DB-03 — No `FORCE ROW LEVEL SECURITY`, including on the five public tenant tables
- **Severity:** LOW
- **Category:** Defence in depth
- **Evidence:** 0 matches for `force row level security`; table owners bypass policies by default.
- **Impact:** Even the tables that do have policies are unprotected when accessed by the owner role — which
  is how the application normally connects.
- **Correction:** `ALTER TABLE ... FORCE ROW LEVEL SECURITY` after moving the app to a non-owner role
  (DB-01). Forcing RLS without that move would break the app.
- **Verification:** Confirmed static. **Remediation:** Open.

### DB-04 — Migration runner has no lock/statement timeout; DDL can block production
- **Severity:** MEDIUM
- **Category:** Migration safety / availability
- **Component:** `scripts/migrate.mjs`
- **Evidence:** The runner takes `pg_advisory_lock`, creates `private.schema_migrations`, and wraps each
  file in `begin`/`commit`, but sets no `lock_timeout` or `statement_timeout`; migrations run during
  `npm run build`, i.e. on every production deploy (`package.json` build script:
  `node scripts/migrate.mjs --if-configured`).
- **Impact:** A migration needing an `ACCESS EXCLUSIVE` lock on a large table (e.g. `ALTER TABLE ...
  ADD COLUMN ... DEFAULT`, index builds) can queue behind traffic and block reads/writes for the duration
  of the deploy, or fail the deploy mid-way. Each file is atomic, so partial application is avoided, but
  lock contention is unbounded.
- **Reproduction:** Static. Confirm on a staging copy with production-sized data before the next schema
  change.
- **Correction:** `SET LOCAL lock_timeout = '5s'` and a bounded `statement_timeout`; separate migrations
  from the build step (run as an explicit pre-deploy job); use `CREATE INDEX CONCURRENTLY` outside the
  per-file transaction where needed.
- **Verification:** Confirmed static; production timing **not tested**. **Remediation:** Open.

### DB-05 — Duplicate migration sequence numbers rely on lexical ordering
- **Severity:** LOW
- **Category:** Migration ordering / maintainability
- **Evidence:** `034_envelope_usage_billing.sql` + `034_request_limits.sql`;
  `037_ai_experience.sql` + `037_messaging_platform.sql`;
  `095_billing_stripe_hardening.sql` + `095_support_ops_center.sql`;
  `096_platform_alerts_web_push.sql` + `096_public_pricing_v4_display.sql`.
- **Actual vs expected:** The runner sorts full filenames, so the order is deterministic today, and
  `schema_migrations` records each filename. But two files sharing a number make the intended order
  ambiguous to humans and to any future tooling that sorts by numeric prefix only.
- **Correction:** Add a numbering check to CI; never renumber applied migrations (checksums would break).
  Document the applied order in `docs/`.
- **Verification:** Confirmed static. **Remediation:** Open.

### DB-06 — Mixed numeric representation for money in analytics
- **Severity:** LOW
- **Category:** Financial data integrity
- **Evidence:** Operational money columns are `integer` cents with CHECKs (e.g. `amount_cents`,
  `refunded_cents`, `monthly_amount_cents`), but `private.subscription_revenue_snapshots.mrr_cents` is
  `numeric(18,4)` (`043_subscription_revenue_snapshots.sql:5`).
- **Impact:** Two representations invite rounding drift between MRR snapshots and invoice totals. No
  incorrect value was demonstrated; this is a consistency risk.
- **Correction:** Standardise snapshots as integer cents, or explicitly document why MRR keeps fractional
  cents and round once at the reporting boundary.
- **Verification:** Confirmed static. **Remediation:** Open.

### DB-07 — Two parallel messaging stores (by design, divergence risk)
- **Severity:** INFORMATIONAL
- **Category:** Schema duplication
- **Evidence:** `private.messaging_threads` + `private.message_records` are the provider SMS/email ledger
  (`src/app/api/messages/route.ts:17,39,71,88`); `private.message_threads` + `private.thread_messages`
  are the product Inbox (`src/lib/messaging.ts:10,27,77`). Both are documented in code comments.
- **Impact:** The split is intentional (provider accounting vs. CRM inbox), but two thread models with
  similar names are easy to confuse and can drift (e.g. SMS outbox updates `thread_messages` while the
  provider ledger is separate, `src/lib/launch/sms-outbox.ts:95-111`).
- **Correction:** Keep the split, but add a schema comment/ERD and a test that a sent SMS appears in both
  stores when expected.
- **Verification:** Confirmed static. **Remediation:** N/A (documentation).

### DB-08 — No down migrations; checksum enforcement makes hotfixes fail closed
- **Severity:** INFORMATIONAL
- **Category:** Rollback / operations
- **Evidence:** `scripts/migrate.mjs` throws `Applied migration changed: <name>` when a checksum differs,
  and there are no `.down.sql` files.
- **Impact:** Correct for integrity, but rollback of a bad migration requires a new forward migration and
  the deploy cannot be rolled back at the schema layer alone.
- **Correction:** Document forward-only policy and rehearse restore-based rollback (backup restore is
  covered by `tests/backup-restore.integration.mjs`, not run here).
- **Verification:** Confirmed static. **Remediation:** N/A.

---

## 4. Integrity controls that passed review

| Control | Evidence | Result |
|---|---|---|
| Double-booking prevented per host | `EXCLUDE USING gist` on `bookings`, `001_postgres.sql:78` | Pass (static) |
| Booking event belongs to same tenant | composite FK `(event_id,user_id)`, `001_postgres.sql:77` | Pass |
| Booking time invariants | `CHECK (ends_at > starts_at)`, `blocked_until >= ends_at` | Pass |
| Unique booking slug per host | `UNIQUE (user_id, slug)` | Pass |
| Unique contact per host | `UNIQUE (user_id, email)` | Pass |
| Guest booking cannot write arbitrary host rows | guest path uses SECURITY DEFINER `reserve_booking*`, grants only SELECT/UPDATE(status) to `authenticated` (`001_postgres.sql:97-101`) | Pass (static) |
| Money cannot go negative | CHECK constraints on cents columns | Pass |
| Timestamps are zone-aware | 416 `timestamptz`, 0 naive | Pass |
| SECURITY DEFINER cannot be hijacked via search_path | `SET search_path=''` on all 35 definer files | Pass |
| Migration atomicity | per-file `begin`/`commit` + advisory lock + checksum (`scripts/migrate.mjs:14-33`) | Pass |
| Destructive DDL | no `DROP TABLE`/`TRUNCATE`/`DROP COLUMN` found in 109 migrations | Pass |

---

## 5. Not verified (no authorized database)

- Actual production schema state vs. `schema_migrations` (drift).
- Index usage, bloat, missing indexes on production-sized tables, slow-query plans.
- Orphaned rows, duplicate business/customer records, broken appointments, stale foreign keys.
- RLS behaviour at runtime, role membership, `rolbypassrls`, connection-user privileges.
- Backup/restore, PITR, migration rollback.
- The 203 private tables' real constraints (only the DDL text was reviewed; later `ALTER`s may change it).

**Verdict for this domain:** No critical or high data-integrity defect was demonstrated. The schema is
sound; the tenant boundary is application-enforced and should be hardened with a database backstop before
unrestricted release.
