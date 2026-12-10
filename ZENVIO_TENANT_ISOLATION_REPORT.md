# Zenvio 2.0 — Tenant Isolation Report

- **Date:** 2026-12-06
- **Scope:** multi-tenant separation of customers, bookings, staff, calendars, settings, messages,
  documents, analytics, subscriptions, exports and API resources
- **Method:** static code and migration review; anonymous probes. **No two-tenant dynamic test was
  performed** (no database, no accounts, no authorized staging environment).

## 1. Architecture

Zenvio is a shared-schema multi-tenant application keyed on `user_id` (the workspace owner). A workspace
is the tenant; team members operate inside the owner's `user_id` scope.

Two data-access patterns exist:

1. **Legacy adapter** — `src/lib/postgres-backend.ts` opens a transaction, sets
   `zenvio.user_id = <server session user>`, then `set local role authenticated`. PostgreSQL RLS
   policies on `profiles`, `event_types`, `availability`, `contacts` and `bookings` compare
   `auth.uid()` (defined as `current_setting('zenvio.user_id')`) to the row owner. The user id comes
   only from the verified session, never from the request body.
2. **Direct SQL** — newer features use `getPool()` (database owner role) and must include explicit
   tenant predicates. Examples verified:
   - `/api/clients`: `WHERE c.user_id=$1` on list, detail, update and CSV export.
   - `/api/bookings/edit`: `bookingEditDetail(token, id)` scopes by host token.
   - `/api/documents`: `WHERE id=$1 AND user_id=$2`; activity is read only after that ownership check.
   - `/api/envelopes`: envelope scoped by `user_id`; recipients read only after the envelope is owned.
   - `/api/files`: `stored_files WHERE id=$1 AND user_id=$2 AND state='stored' AND scan_status='clean'`.
   - `/api/uploads`: `intake_uploads WHERE id=$1 AND user_id=$2 AND claimed`.
   - `/api/inbox/attachments`: file loaded, then `accessibleThread()` authorizes the thread.
   - `/api/portal/[token]/attachments`: joins thread and filters `t.user_id=$2 AND t.contact_id=$3`.
   - Support inbox/tickets: `t.user_id=$3` for customers; staff branch is capability-gated.
   - Brand Studio: `own()` and `ownerClause()` require either `user_id` or a hashed guest token with
     `user_id IS NULL`.

## 2. Database-level enforcement (the core gap)

- RLS policies exist only for **five legacy public tables**:
  `profiles` (2), `event_types` (4), `bookings` (2), `contacts` (1), `availability` (1).
- `grep -rn 'force row level' postgres/ supabase/` → **no matches**. The owner role therefore bypasses
  RLS on tables it owns.
- RLS is enabled on numerous `private.*` tables but with **no policies**; because the application
  queries them as the owner, RLS is not a backstop for those tables.
- No database check or CI rule asserts that a new tenant table is RLS-protected.

**Consequence:** tenant isolation for support, inbox, documents, envelopes, marketplace, studio, growth,
NFC, analytics and messaging is 100% dependent on every query author remembering a tenant predicate.
That is the single most important architectural risk in this audit (SEC-03).

## 3. Authorized cross-tenant access

These are by design and are not IDOR:

| Actor | Access | Controls |
|---|---|---|
| Master admin | All accounts, subscriptions, support, marketplace, audit | `adminSession()` (no permission) resolved from `private.platform_roles`; actions logged |
| Staff with permission | Delegated console areas | `adminSession(permission)` from `private.staff_members`, re-checked per request |
| Support staff | Tickets, customer intelligence | `adminSession("support")` + capability list; contact fields stripped without `customer_contact`; visitor token secrets redacted |
| Client portal token holder | Their own appointments, messages, documents, estimates, receipts | 256-bit token; every query filters `s.userId` + `s.contactId`; rate limited 120/min |
| Guest studio token holder | Their own designs/assets | 256-bit base64url cookie, SHA-256 hashed server-side; `user_id IS NULL` enforced |
| Guest booking holder | Their own booking via cancellation token | UUID token, function scoped by token |

## 4. Findings

### TEN-01 — No RLS backstop for the majority of tenant tables
- **Severity:** MEDIUM
- **Evidence:** no `FORCE ROW LEVEL SECURITY`; policies only on five public tables; direct pool queries
  in `src/lib/support.ts`, `src/app/api/clients/route.ts`, `src/app/api/documents/route.ts`, etc.
- **Impact:** a single missing `user_id` predicate becomes cross-tenant exposure.
- **Verification:** Confirmed by static review; no exploit found.
- **Remediation:** Open.

### TEN-02 — Support escalation/merge paths operate without tenant predicates
- **Severity:** INFORMATIONAL (authorized)
- **Evidence:** `src/lib/support-ops.ts` updates tickets by `id` only inside `adminSession("support")`
  with capability checks (`merge`, `escalate`). This is platform-staff functionality; the absence of a
  `user_id` predicate is intentional.
- **Impact:** none beyond the intended staff blast radius; the risk is a compromised staff account.
- **Remediation:** covered by MFA/step-up recommendation (SEC-02/SEC-15); no change to the queries.

### TEN-03 — Automated scan found no obvious unscoped tenant read
- **Severity:** INFORMATIONAL (assurance)
- **Method:** scripted extraction of SQL literals containing `WHERE …id=$n` without `user_id`/token,
  followed by manual review of every hit. All hits were either admin-authorized, webhook/provider
  records, or scoped through a parent row.
- **Caveat:** this is not proof of absence; dynamic two-tenant testing is still required.

### TEN-04 — Cross-tenant dynamic testing not performed
- **Severity:** INFORMATIONAL (verification gap)
- **Detail:** the audit could not create two workspaces, mutate records, or attempt object-id
  substitution through UI, API, search, filters or exports. The requirement to test this remains open.

### TEN-05 — Shared-schema keying makes ID substitution the primary attack class
- **Severity:** INFORMATIONAL
- **Detail:** all tenant resources are UUIDs. UUIDv4 randomness prevents enumeration, but authorization
  must still be checked (it is, in the reviewed paths). Add regression tests that request another
  tenant's UUID and assert 404/403 for bookings, clients, documents, envelopes, threads, designs,
  products/orders, smart cards and analytics.

## 5. What is verified vs not

| Claim | Status |
|---|---|
| Session-derived identity only (no body-supplied tenant) | Verified in reviewed routes; `input.userId` appears only in admin/support contexts after `adminSession` |
| Legacy tables protected by RLS | Verified in migrations + adapter role switch; live DB not verified |
| Newer tables protected by query predicates | Verified for sampled routes; not exhaustive |
| Cross-tenant read/write impossible | **Not verified** — no two-tenant test |
| Staff/admin cross-tenant access is authorized and logged | Verified by code; logging completeness partial |

## 6. Recommendation

1. Introduce RLS policies + `FORCE ROW LEVEL SECURITY` for every tenant table, or move all tenant
   queries onto a non-owner role that is subject to policies.
2. Add a CI migration lint: any table with `user_id`/`workspace_id` must have RLS enabled and a policy.
3. Add automated two-tenant integration tests (the repo already has isolated Postgres integration test
   patterns) covering every ID-bearing endpoint.
4. Keep the current explicit predicates as the first line of defense.
