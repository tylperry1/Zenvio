# Security audit — database, RLS and secrets

Scope: `postgres/migrations/*.sql` (109 files), `scripts/migrate.mjs`, `src/lib/{db,postgres-backend,platform-settings,studio/assets,launch/r2,account-data}.ts`, all raw SQL in `src/`.
Method: static review of every migration and every `query(` call site; no live database was available, so runtime RLS behaviour is reasoned from the SQL and the adapter code.

## Summary

The database layer is materially stronger than typical Next.js/Postgres apps:

- All application SQL observed is parameterized; the only interpolated fragments are server-built allow-lists (`user_id=$n`, fixed column lists, fixed table names).
- `private` schema is fully revoked from `anon`/`authenticated`; tenant tables in `public` have RLS enabled with `user_id = auth.uid()` policies covering SELECT/INSERT/UPDATE (and DELETE where granted).
- Every `SECURITY DEFINER` function sets `search_path=''` (0 exceptions found across all 109 migrations).
- Admin RPCs re-check the platform role in SQL, not just in the route.
- Provider secrets are AES-256-GCM encrypted at rest with a random IV and auth tag; no secret is sent to a browser and none is committed.

No High or Critical database finding. Findings below are hardening items and one latent design fragility.

---

## D1 — RLS is not FORCEd; runtime role owns the schema (Low)

**Evidence**

`postgres/migrations/001_postgres.sql:8`
```sql
execute format('grant anon, authenticated to %I',current_user);
```
`postgres/migrations/001_postgres.sql:84-95`
```sql
alter table public.profiles enable row level security;
...
create policy profiles_own_select on public.profiles for select to authenticated using(id=(select auth.uid()));
...
create policy events_own on public.event_types for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
```
No `FORCE ROW LEVEL SECURITY` exists anywhere in the repo (`grep -rin "force row level security" postgres supabase` → 0 hits).

`src/lib/postgres-backend.ts:141-158` sets the tenant and switches role for the RPC/table adapter:
```ts
await db.query("select set_config('zenvio.user_id',$1,true)", [userId || ""]);
...
await db.query(userId ? "set local role authenticated" : "set local role anon");
```

**Why it matters**

RLS is enforced only because the adapter switches to the non-owner `authenticated` role. The connection itself is opened as the migration/table owner (`scripts/migrate.mjs` uses the same `DATABASE_URL`). Any future code path that queries a `public` table directly through `getPool()` without `set local role authenticated` silently bypasses every policy, because the owner is exempt from RLS. All current `private.*` access relies on this owner access plus hand-written `user_id=$n` predicates — correct today, but with no database backstop.

**Fix (defence in depth)**

1. Split roles: an owner role used only by migrations, and a runtime role with explicit `SELECT/INSERT/UPDATE/DELETE` grants and `NOBYPASSRLS`, used for `DATABASE_URL`.
2. Add `ALTER TABLE ... FORCE ROW LEVEL SECURITY` for every `public` tenant table so even the owner is filtered (with a separate migration role or `session_replication_role` if needed).
3. Add a CI check that fails when a new `public` table is created without `ENABLE` + `FORCE` RLS and at least one policy.

---

## D2 — Staff permissions alias to `master_admin` inside SQL; admin RPCs cannot tell areas apart (Low)

**Evidence**

`postgres/migrations/039_staff_access.sql:22-37`
```sql
when nullif(current_setting('zenvio.admin_scope', true), '') is not null and exists (
  select 1 from private.staff_members s join public."user" u on u.id=s.user_id
  where s.user_id=(select auth.uid()) and s.enabled and u."emailVerified"
    and current_setting('zenvio.admin_scope', true) = any(s.permissions)
) then 'master_admin'
```
`postgres/migrations/001_postgres.sql:203-207`, `235-238` — `admin_overview`, `admin_account_detail`, `admin_audit`, `admin_event_status` each authorize with only:
```sql
if (select public.current_platform_role()) <> 'master_admin' then raise exception 'admin_required'
```
`src/lib/postgres-backend.ts:150-153` sets the scope from the route's `adminScope` argument.

**Why it matters**

The SQL role check has no notion of *which* admin function is being called. Once a request sets `zenvio.admin_scope='accounts'` (a staff member with the `accounts` permission), that transaction is effectively master admin and may call any admin RPC, including full-account enumeration (`admin_overview`) and per-account PII (`admin_account_detail`). Today this is contained: `src/app/api/admin/route.ts:12-14` sets the scope from the requested view and calls only the matching RPC, and it is the only route passing an `adminScope` at all (`grep -rn adminScope src` → one call site). But the invariant is enforced by route discipline, not by the database, so a future route that reuses one scope for several RPCs becomes a cross-tenant data leak.

Also note `/api/admin/route.ts` maps `view=insights` to the `accounts` permission, not an `insights` permission.

**Fix**

- Pass the required area into each RPC (`admin_overview(..., required_scope text)`) and compare it to `current_setting('zenvio.admin_scope')` and `s.permissions` inside the function, or expose one wrapper per area.
- Or stop aliasing staff to `master_admin`: give staff a distinct role string and let each function accept the exact permission it needs.
- Map `view=insights` to its own permission.

---

## D3 — Encrypted secrets are not bound to their key name (Info)

**Evidence** — `src/lib/platform-settings.ts:76-95`
```ts
export function sealSecret(value: string) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv);
  ...
  return [iv, cipher.getAuthTag(), data].map(x => x.toString("base64")).join(".");
}
```
`saveIntegration` stores `ciphertext` with `key=$1`; `integrationValue` selects by key and calls `unsealSecret`. GCM authenticates the ciphertext but not the row's `key` (no AAD, no key-name check).

**Impact** — an attacker with write access to `private.integration_secrets` could swap two ciphertexts (e.g. place the Stripe key material in a slot read by a lower-privilege code path). Requires DB write access, so this is post-compromise hardening only.

**Fix** — `cipher.setAAD(Buffer.from(name))` on seal/unseal, and store a key-version byte prefix.

---

## D4 — No key rotation/versioning for `INTEGRATION_ENCRYPTION_KEY` (Info)

**Evidence** — `src/lib/platform-settings.ts:69-74`
```ts
const secret = process.env.INTEGRATION_ENCRYPTION_KEY;
if (!secret) throw new Error("Integration encryption is not configured.");
return createHash("sha256").update(secret).digest();
```
No version tag and no re-encrypt path. Rotating the env var makes every vault secret undecryptable; an absent var is a hard failure (good), but there is no documented rotation procedure.

**Fix** — prefix ciphertext with a key id, keep previous keys for decrypt-only, and add a re-seal migration.

---

## D5 — ~145 `private.*` tables have no RLS, protected only by schema REVOKE (Info, verified OK)

**Evidence**

`postgres/migrations/001_postgres.sql:169`
```sql
revoke all on schema private from public, anon, authenticated;
```
Repeated bulk revokes: `006_platform_operations.sql:8` (`REVOKE ALL ON ALL TABLES IN SCHEMA private FROM anon, authenticated;`) plus per-table revokes in every later migration that creates a `private` table. `grep -rinE "grant .*on (all tables in )?schema private|grant .*on private\."` → **0 hits**, i.e. no grant was ever added back.

**Assessment** — `anon`/`authenticated` cannot resolve `private.*` at all, so missing RLS there is not reachable through the app's role switch. This is safe today; the residual risk is operational (a future `GRANT USAGE ON SCHEMA private` for a reporting tool would expose every table at once, since none of them have RLS). Keep the schema-level revoke and add a CI assertion that it stays absent.

---

## D6 — Tenant identity is a settable GUC (Info)

`auth.uid()` is `select nullif(current_setting('zenvio.user_id',true),'')::uuid` (`001_postgres.sql:10`). Any role that can execute SQL can call `set_config('zenvio.user_id', <victim>, true)`, so tenant isolation ultimately depends on there being no arbitrary SQL execution path.

**Assessment** — no such path was found: `postgresBackend` only allows an allow-listed table/column map and an allow-listed RPC map (`src/lib/postgres-backend.ts:3-136`), and every route query is parameterized. This is the correct design for a single-tenant-per-request adapter, but it means any future SQL-injection bug is an immediate full cross-tenant compromise, not a single-table leak.

---

## D7 — Migration runner and runtime share one database role (Info)

`scripts/migrate.mjs:12`
```js
const pool = new Pool({connectionString:postgresConnectionString(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL), ...});
```
The same connection string family is used by the app (`src/lib/db.ts`). Migrations own every table; runtime connections are owners too and rely on `SET LOCAL ROLE` for RLS. See D1 for the fix (separate owner/migrator and runtime roles).

Related: the migration runner hashes applied files and refuses changes (`scripts/migrate.mjs:25-27`), which is good integrity control.

---

## SQL injection review — no finding

Every request-derived value reaches SQL as a bind parameter. The only `${...}` interpolation is server-generated:

| Location | Interpolated value | Why safe |
|---|---|---|
| `src/lib/studio/service.ts:14-21` | `own()` → `user_id=$n` or `guest_hash=$n AND user_id IS NULL` | fixed literal chosen by presence of a session/guest token |
| `src/lib/studio/service.ts:72,236` | `where` | built only from `own()` output |
| `src/lib/account-data.ts:131` | `table` | fixed array of 6 literal table names |
| `src/app/api/admin/users/route.ts:120` | `table` | fixed literal array |
| `src/app/api/admin/activity/route.ts:46-55` | `base`, `where`, `filters[status]`, `PAGE` | static SQL strings; `search`/`action`/`page` are bound/validated (`string`, `integer`) |
| `src/lib/launch/daily.ts:32,49` | `user_id=$2` vs `cancel_token::text=$2` | boolean choice between two literals |
| `src/lib/support.ts:154` | `staff_read` vs `customer_read` | boolean choice between two literals |
| `src/app/api/admin/marketplace/route.ts:195`, `smart-profiles/route.ts:205-221` | column names from `%w` maps | column allow-lists, values bound |

`postgresBackend` validates every column against a fixed per-table array and rejects filters that are not `eq.` (`src/lib/postgres-backend.ts:167-186`). No string-concatenated query with request data was found.

## Destructive statements review — no finding

Unscoped writes are intentional maintenance jobs, not user-triggered tenant data:
- `src/lib/guest-uploads.ts:31` — purge unclaimed uploads older than 1 day (no booking/job binding).
- `src/lib/booking-protection.ts:31` — purge expired rate-limit windows.
- `src/lib/account-data.ts:131-137` — account self-deletion, fixed table list + `WHERE user_id=$1`, then `DELETE FROM public."user" WHERE id=$1` (cascades). Password re-verified first.
- `src/app/api/admin/users/route.ts:60-121` — master-admin account deletion, fixed literal table list, `WHERE user_id=$1`.

Every tenant-scoped `DELETE`/`UPDATE` inspected carries `user_id`/`owner_id`/`organization_id` in the predicate.

## Secret handling — verified secure

- `.env` is not tracked (`git ls-files | grep -i env` → `.env.example` only; `git log --all -- .env*` → empty). `.env.example` contains names and comments only.
- No `NEXT_PUBLIC_*` secret: the only public variable is `NEXT_PUBLIC_APP_URL`.
- No secret value is returned by an API. `src/app/api/admin/operations/route.ts:48-58` returns `{key,label,configured,updatedAt}` only, never the value.
- No token/secret logging: every `console.*` call passes only an error name or a static message; the one structured log (`src/lib/google-calendar.ts:381`) explicitly allow-lists `{code,status}` and comments that provider bodies, tokens and email are never logged.
- Bearer tokens are stored hashed: portal links (`src/lib/portal.ts:9`), signing documents (`documentHash`), inbound reply tokens (`src/lib/launch/inbound-email.ts:11-14`), gift-card codes (`code_hash`), class cancel tokens.
- R2 object keys are validated against `owners/<uuid>/<uuid>` and URL lifetimes capped at 300s (`src/lib/launch/r2.ts:9-17`).
- Uploads are content-sniffed, re-encoded and size-capped (`src/lib/uploads.ts`, `src/lib/studio/assets.ts`), and SVG scripts/external refs are rejected before rasterization (`unsafeSvgReason`).
- Admin secret reads go through `integrationValue()` server-side only; the `admin/connections` UI passes `secret: true` for password inputs.

## Verified secure — RLS and function privileges

- `public.session`, `public.account`, `public.verification`, `public."rateLimit"`, `private.owner_bootstrap` — `REVOKE ALL ... FROM public,anon,authenticated` (`001:40`).
- Tenant policies use `auth.uid()` with `WITH CHECK` on writes; `event_types` DELETE is revoked and replaced by the ownership-checked `delete_event_type()` (`005:8,26-36`).
- `admin_overview`, `admin_account_detail`, `admin_event_status`, `admin_audit`, `admin_insights` all re-check `current_platform_role()` in SQL and raise `42501` otherwise.
- `delete_event_type(target_event)` scopes by `user_id = auth.uid()` and returns `not_found` for foreign IDs.
- All 109 migrations: `security definer` occurrences are matched by `set search_path=''` (0 mismatches).
- No `using (true)`, `to public`, `to anon` policies and no `DISABLE ROW LEVEL SECURITY` anywhere.
- `public.profiles` column-level grants restrict what `authenticated` may update (`001:98`, `005:5`).

## Suggested database hardening backlog

1. Separate migrator/runtime roles + `FORCE ROW LEVEL SECURITY` (D1) — highest-value structural change.
2. Make admin RPC authorization area-specific instead of a `master_admin` alias (D2).
3. Add AAD key binding and a key-version prefix for the integration vault (D3, D4).
4. Add CI checks: new `public` table requires RLS + policy; `private` schema must stay ungranted; no new `security definer` without `search_path`.
5. Document and rehearse `INTEGRATION_ENCRYPTION_KEY` rotation.
