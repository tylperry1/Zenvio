# Zenvio Infrastructure and Deployment Audit

**Audit date:** 2026-12-06
**Repository:** tylperry1/Zenvio @ `03be42e` (branch `freebuff/7b634b9f79b7a73c242fdc3a`)
**Production:** https://gozenvio.com — anonymous, read-only probes only
**Method:** Source/config review + anonymous HTTP header/route probes. No Vercel, Neon, Stripe, GitHub
Actions, or DNS credentials were available, so control-plane state is **not verified**.

---

## 1. Summary

The deployment architecture is conventional and mostly sound: Next.js on Vercel, Neon Postgres accessed
through a small `pg` pool, production-only migrations guarded by an advisory lock and checksums, Stripe
webhooks with signature verification, GitHub OIDC for scheduled jobs, and an encrypted vault for provider
credentials. No secrets are committed, `.env*` is ignored, and preview deployments are prevented from
touching the database.

Two things stand out. First, **production is running an older build than HEAD**: the live CSP still allows
`script-src 'unsafe-inline'` without a nonce on `/app` and `/admin`, the live `/api/health` still discloses
`version` and `accounts: configured`, and `/api/catalog` is 404 even though the route exists in HEAD. This
is deployment drift, not a code defect, and it means the P1 nonce-CSP hardening is not actually protecting
users yet. Second, **operational resilience is asserted rather than demonstrated**: there is no external
error monitor, no database-aware readiness check, no scheduled backup job in the repository, and the only
restore evidence is a localhost integration test.

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 5 |
| Low | 6 |
| Informational | 4 |

No unauthorized production changes were made. All probes were GET/HEAD, sequential, and rate-limited.

---

## 2. What is configured

| Area | Configuration | Assessment |
|---|---|---|
| Hosting | Vercel, `framework: nextjs`, region `iad1` | Single region; no DR |
| Node | `engines.node: 22.x`; README says Node 24; local audit Node 24.22.1 | Mismatch (INFRA-10) |
| Build | `pdf-worker` → `migrate --if-configured` → `provision-subscription-packages` → `next build` | Migrations run at build (INFRA-05) |
| Migrations | `postgres/migrations/*.sql`, advisory lock, checksum table, per-file transaction | Sound forward-only model |
| Cron (Vercel) | `/api/calendars/google/retry` daily 06:00 | One daily job |
| Cron (GitHub) | `.github/workflows/scheduled-jobs.yml` every 5 min → `/api/jobs` OIDC | Job path depends on Actions (INFRA-07) |
| Auth to jobs | `lib/job-authorization.ts`: GitHub OIDC RS256 + claim pinning, or hashed `CRON_SECRET` | Strong |
| DB pooling | `max: 5`, idle 10 s, connect 15 s, statement 15 s (`src/lib/db.ts`) | Low per-instance; watch concurrency |
| Secrets | Env + AES-256-GCM integration vault; `.env*` gitignored | Key-loss risk documented |
| Preview DB | `databaseConfigured()` false when `VERCEL_ENV=preview`; migrations skip | Protects prod, reduces preview fidelity |
| Headers | HSTS, nosniff, DENY, Referrer-Policy, Permissions-Policy, CSP via middleware | HSTS lacks includeSubDomains (INFRA-08) |
| Health | `/api/health` returns `{status:"ok"}` only in HEAD | Liveness only, no DB check (INFRA-03) |
| Error reporting | `console.error("Zenvio request failed", error.name)` in `lib/server.ts`; in-app platform alerts | No external APM (INFRA-03) |
| Backups | `tests/backup-restore.integration.mjs` (localhost-only drill) | No scheduled backup evidence (INFRA-04) |
| Rollback | Vercel deployment rollback (platform); no down migrations | Partial (INFRA-05) |
| Observability docs | `docs/LAUNCH_OPERATIONS.md` covers jobs/providers, not uptime/backup | Gap |

---

## 3. Findings

### INFRA-01 — Production is running an older build than HEAD; P1 CSP hardening is not live
- **Severity:** MEDIUM
- **Category:** Deployment drift / security configuration
- **Component:** Vercel production deployment; `src/lib/csp.ts`, `src/middleware.ts`, `src/app/api/health/route.ts`
- **Affected routes:** `/app`, `/admin`, `/api/health`, `/api/catalog`
- **Description:** The live console responses carry
  `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com` with no nonce, while HEAD generates a
  per-request nonce and also emits `object-src 'none'` for `/app` and `/admin` (`src/lib/csp.ts:20-45`,
  `src/middleware.ts:9-36`). Production `/api/health` returns
  `{"status":"ok","accounts":"configured","version":"0.1.0"}` while HEAD's route returns only
  `{status:"ok"}` (`src/app/api/health/route.ts`). Production `/api/catalog` is 404 although the source
  route exists in HEAD. Three independent signals confirm the live deployment predates the audited commit.
- **Evidence:**
  - `curl -sSI https://gozenvio.com/app` → public CSP, no nonce, no `object-src`.
  - `curl -sS https://gozenvio.com/api/health` → version + accounts fields.
  - `curl -sS -o /dev/null -w '%{http_code}' https://gozenvio.com/api/catalog` → `404`.
  - HEAD source: `src/lib/csp.ts`, `src/middleware.ts`, `src/app/api/health/route.ts`.
- **Reproduction:** Compare the three live responses to the HEAD implementations.
- **Actual:** Pre-hardening build is public. **Expected:** Production runs the reviewed commit (or a
  documented release tag) and its CSP/health behavior matches source.
- **Impact:** Authenticated consoles still rely on `unsafe-inline` rather than nonces; live health discloses
  version/configuration state; deployed API surface differs from the reviewed tree. No exploit was
  demonstrated, so this is defense-in-depth and release-integrity risk rather than a confirmed vulnerability.
- **Recommended correction:** Deploy HEAD through the normal reviewed pipeline (production deployment was
  explicitly **not authorized** in this audit), verify CSP/health/catalog behavior after deploy, and record
  the deployed commit in the release notes. If deployment must wait, pin and document the live commit and
  treat the CSP gap as an accepted temporary risk.
- **Likelihood:** Certain (observed). **Impact:** Medium.
- **Verification:** Confirmed by anonymous dynamic probing + source comparison.
- **Remediation status:** Open — deploy not authorized.

### INFRA-02 — The marketing homepage is served uncacheable
- **Severity:** MEDIUM
- **Category:** Performance / cost / availability
- **Component:** Vercel response caching; root layout/theme
- **Affected routes:** `/` (and likely other marketing pages)
- **Description:** Production `/` returns `cache-control: private, no-cache, no-store, max-age=0,
  must-revalidate` with `x-vercel-cache: MISS`, while hashed `_next/static` assets correctly return
  `public,max-age=31536000,immutable`. Every homepage request is therefore rendered by a function instead
  of the CDN. Single-sample TTFB was 0.70 s for `/` and 1.54 s for `/pricing`, versus 0.22 s for the
  static `/sign-in` shell. Root cause is probable rather than proven: the page is dynamically rendered
  (theme/session-aware layout), but no cookie-dependent content justifies `no-store` on a public marketing
  page.
- **Evidence:** Response headers above; `curl -w 'ttfb=%{time_starttransfer}'` samples.
- **Reproduction:** `curl -sSI https://gozenvio.com/ | grep -i cache-control`.
- **Actual:** No CDN caching for marketing HTML. **Expected:** Cacheable public HTML with a short
  `s-maxage`/SWR window, or a documented reason for personalization.
- **Impact:** Higher origin load and latency, worse Core Web Vitals under traffic, unnecessary Vercel
  function usage and cost; also reduces resilience during traffic spikes.
- **Recommended correction:** Identify the dynamic dependency (theme cookie, headers, session read) and
  move purely visual personalization client-side or into a cached shell; set explicit `s-maxage` +
  `stale-while-revalidate` for anonymous marketing routes and verify with `x-vercel-cache: HIT`.
- **Likelihood:** High. **Impact:** Medium.
- **Verification:** Confirmed by response headers; root cause Probable, not profiled.
- **Remediation status:** Open.

### INFRA-03 — No external error monitoring, uptime alerting, or database-aware readiness
- **Severity:** MEDIUM
- **Category:** Observability / incident response
- **Component:** `src/api/health`, `lib/server.ts`, `lib/platform-alerts.ts`
- **Affected routes:** `/api/health`, all API routes
- **Description:** `/api/health` is deliberately liveness-only and does not touch the database
  (`src/app/api/health/route.ts` comment). Unhandled API errors are logged as
  `console.error("Zenvio request failed", error.name)` — the error message, route, request id and stack are
  discarded (`src/lib/server.ts` failure handler). The only alerting is in-app `platform_alerts` + web push
  (`src/lib/platform-alerts.ts`), which cannot fire when the app or database is down. No Sentry/Datadog/
  OpenTelemetry/uptime-check integration exists in `package.json` or config.
- **Evidence:** Health route; `lib/server.ts` failure handler; `package.json` dependencies; no monitor config.
- **Reproduction:** Stop the database or make a route throw; the only signal is a Vercel function log line
  containing the error name, and `/api/health` still returns 200.
- **Actual:** Liveness only, minimal logs, in-app alerts. **Expected:** Readiness probe that checks the DB,
  structured error logs with request context, and external alerting for 5xx/latency/DB failure.
- **Impact:** Outages and data-layer failures can go unnoticed until users report them; slow diagnosis;
  breach/incident detection weakened. This is operational risk, not a vulnerability.
- **Recommended correction:** Add `/api/health/ready` (DB `select 1` with a short timeout, no secrets),
  keep `/api/health` liveness, send structured errors to an APM with PII scrubbing, and configure uptime
  checks/alerts (Vercel monitoring or an external service). Alert on job-queue age and webhook failures.
- **Likelihood:** High over time. **Impact:** Medium.
- **Verification:** Confirmed by static review; not exercised in production.
- **Remediation status:** Open.

### INFRA-04 — Backups and restore are not demonstrated for production
- **Severity:** MEDIUM
- **Category:** Data durability / disaster recovery
- **Component:** Neon Postgres; `tests/backup-restore.integration.mjs`
- **Description:** The repository contains a genuine `pg_dump`/`pg_restore` drill, but it requires
  `TEST_REAL_POSTGRES=true` and a localhost database, and it is not scheduled. There is no backup workflow,
  retention policy, PITR configuration, restore runbook, or RPO/RTO statement in `docs/`. Neon may provide
  PITR by plan, but that was not verifiable here.
- **Evidence:** `tests/backup-restore.integration.mjs` (localhost-only guard); absence of backup config/docs.
- **Actual:** Test exists; production backup posture unknown. **Expected:** Documented automated backups,
  PITR window, restore drill cadence, and an owner.
- **Impact:** Unquantified data-loss exposure; slow recovery from accidental deletion or migration error.
- **Recommended correction:** Confirm the Neon plan's PITR/backup retention in the provider console, record
  RPO/RTO, schedule a quarterly restore drill from a production-like snapshot, and document the runbook.
- **Likelihood:** Medium. **Impact:** High if realized (hence Medium severity pending verification).
- **Verification:** Unable to verify — no database/provider access.
- **Remediation status:** Not started.

### INFRA-05 — Forward-only migrations run automatically at build with no rollback path
- **Severity:** MEDIUM
- **Category:** Release safety / schema change management
- **Component:** `scripts/migrate.mjs`, `package.json` build script, `postgres/migrations`
- **Description:** Every production build applies pending migrations before `next build` (`package.json`
  build). The runner is well-built: previews skip, an advisory lock serializes, each file runs in a
  transaction, and changed checksums abort. But there are no down migrations, no dry-run/expand-contract
  discipline documented, and a failed migration blocks the build after the database may already be partially
  migrated. Vercel rollback restores code, not schema.
- **Evidence:** `scripts/migrate.mjs`; `package.json` `"build"`; 109 migrations, no `down`/`rollback` files.
- **Actual:** Automatic forward-only migration at deploy. **Expected:** Explicit migration step with backup,
  reviewed destructive changes, and a documented compatibility/rollback plan.
- **Impact:** A bad migration can break production with no code-level rollback; schema/code skew during
  partial rollout.
- **Recommended correction:** Keep the advisory lock and checksums, but move migrations to an explicit
  release step (or gate destructive ones), require expand/contract for breaking changes, capture a backup
  or PITR marker before deploy, and document manual recovery. Test migrations against a production-like
  snapshot.
- **Likelihood:** Medium. **Impact:** High if a destructive migration lands.
- **Verification:** Confirmed by source review; no migration was executed.
- **Remediation status:** Open.

### INFRA-06 — Background jobs depend on GitHub Actions with no dead-man's-switch
- **Severity:** LOW
- **Category:** Reliability
- **Component:** `.github/workflows/scheduled-jobs.yml`, `/api/jobs`, `vercel.json`
- **Description:** Email/lifecycle processing runs every 5 minutes from GitHub Actions, authenticated with
  GitHub OIDC (`lib/job-authorization.ts`). Google calendar retry runs once daily from Vercel cron. If the
  workflow is disabled, the OIDC provider changes, the repository is renamed, or Actions is unavailable,
  queued email/calendar work stalls. There is no heartbeat alert for "no successful run in N minutes".
- **Evidence:** Workflow + `vercel.json`; no heartbeat/monitor code.
- **Actual:** External scheduler without liveness detection. **Expected:** Queue-age alert and/or a
  redundant scheduler trigger.
- **Impact:** Silent delivery delays for booking emails/reminders and calendar sync; support burden.
- **Recommended correction:** Record last successful run, alert when queue age exceeds a threshold, and
  document a manual trigger. Consider moving to a platform cron with retries if possible.
- **Verification:** Confirmed static. **Remediation status:** Open.

### INFRA-07 — Missing/weak edge hardening: HSTS scope, COOP/CORP, security.txt
- **Severity:** LOW
- **Category:** Browser/edge security configuration
- **Component:** Vercel headers, `public/.well-known`
- **Description:** Production sends `strict-transport-security: max-age=63072000` without
  `includeSubDomains` or `preload`; no `Cross-Origin-Opener-Policy` or `Cross-Origin-Resource-Policy`; and
  `/.well-known/security.txt` returns 404. CSP, frame-ancestors, nosniff, Referrer-Policy and
  Permissions-Policy are present and reasonable.
- **Evidence:** Live headers; `curl /.well-known/security.txt` → 404.
- **Actual:** Partial hardening. **Expected:** Decide HSTS scope (only after confirming all subdomains are
  HTTPS), add COOP/CORP where compatible, and publish a security contact.
- **Impact:** Reduced defense-in-depth and no formal vulnerability-disclosure channel; low direct risk.
- **Recommended correction:** Add `includeSubDomains` once DNS is confirmed, set COOP `same-origin` and a
  suitable CORP, and add `security.txt` with a monitored contact and expiry.
- **Verification:** Confirmed dynamic/static. **Remediation status:** Open.

### INFRA-08 — `/api/health` in production discloses version and account-configuration state
- **Severity:** LOW
- **Category:** Information disclosure
- **Component:** Deployed health route
- **Description:** Live `/api/health` returns `version: "0.1.0"` and `accounts: "configured"`; HEAD has
  already reduced this to `{status:"ok"}`. The disclosure is minor and useful to attackers only for
  fingerprinting, and it is a symptom of INFRA-01.
- **Evidence:** Live JSON; HEAD route.
- **Recommended correction:** Covered by deploying HEAD (INFRA-01). Keep detailed readiness behind admin
  auth or an unauthenticated boolean only.
- **Verification:** Confirmed. **Remediation status:** Mitigated in code, not deployed.

### INFRA-09 — Node runtime mismatch (engines 22.x vs documented/local 24)
- **Severity:** LOW
- **Category:** Runtime consistency
- **Component:** `package.json`, README, Vercel project settings
- **Description:** `engines.node` is `22.x`; README instructs Node 24; the audit environment runs 24.22.1
  with only an `EBADENGINE` warning. Build and tests pass on 24, but the deployed runtime version could not
  be confirmed from outside.
- **Evidence:** `package.json`; README; `npm ci` warning.
- **Actual:** Ambiguous supported runtime. **Expected:** One pinned major, documented and enforced in Vercel.
- **Impact:** Subtle runtime differences between local/CI/production; support confusion.
- **Recommended correction:** Pick 22 or 24, set it in Vercel and `engines`, and record it in the runbook.
- **Verification:** Confirmed static. **Remediation status:** Open.

### INFRA-10 — Single region and small pool limit capacity and failover options
- **Severity:** LOW
- **Category:** Capacity / availability
- **Component:** `vercel.json` (`iad1`), `src/lib/db.ts` (`max: 5`)
- **Description:** One region and a 5-connection pool per instance are reasonable for early traffic but
  bound concurrency and give no regional failover. No load test was performed (explicitly out of scope).
- **Evidence:** `vercel.json`; `src/lib/db.ts`.
- **Impact:** Latency for non-US users and potential pool exhaustion under bursts; no measured capacity.
- **Recommended correction:** Establish a load baseline, monitor pool wait/timeout, and revisit region
  placement and pool sizing when traffic justifies it.
- **Verification:** Confirmed static; capacity Not tested.
- **Remediation status:** Open (capacity planning).

### INFRA-11 — Build is coupled to production database and optionally Stripe
- **Severity:** INFORMATIONAL
- **Category:** Build design
- **Component:** `package.json` build, `scripts/migrate.mjs`, `scripts/provision-subscription-packages.mjs`
- **Description:** Production builds require `DATABASE_URL` (migrations) and may call Stripe when
  `BILLING_CHECKOUT_ENABLED=true` or `BILLING_CATALOG_SYNC_ENABLED=true`. Both scripts are guarded and
  idempotent; catalog provisioning is skipped when checkout is off and preserves an existing published
  catalog. The coupling still means a database outage blocks a deploy and a Stripe latency spike can slow
  a build.
- **Evidence:** Script guards; build script order.
- **Assessment:** Acceptable for now, but move provisioning out of the request/build path as billing
  activation approaches.
- **Verification:** Confirmed static. **Remediation status:** Informational.

### INFRA-12 — Preview deployments intentionally have no database
- **Severity:** INFORMATIONAL
- **Category:** Environment isolation
- **Component:** `src/lib/db.ts`
- **Description:** `databaseConfigured()` returns false when `VERCEL_ENV=preview`, and migrations skip for
  previews. This protects production data but means previews cannot exercise account, booking, or admin
  flows. Reviewers may mistake the resulting "Account services are temporarily unavailable" for a bug.
- **Assessment:** Good safety default; add a banner or documentation so preview limitations are explicit.
- **Verification:** Confirmed static. **Remediation status:** Informational.

### INFRA-13 — Credential vault has a single-key failure mode
- **Severity:** INFORMATIONAL
- **Category:** Secret management
- **Component:** `src/lib/platform-settings.ts`
- **Description:** Provider credentials are AES-256-GCM encrypted with a key derived from
  `INTEGRATION_ENCRYPTION_KEY`. Losing or rotating that key without re-encryption makes stored credentials
  unreadable; this is documented in the README. No `NEXT_PUBLIC_*` secret values exist — the only public
  env usage is the app URL.
- **Assessment:** Sound design with an operational caveat; store the key in a managed secret store with
  backup and document rotation.
- **Verification:** Confirmed static. **Remediation status:** Informational.

### INFRA-14 — No edge/WAF rate limiting beyond application counters
- **Severity:** INFORMATIONAL
- **Category:** Abuse resistance
- **Component:** Vercel project; `lib/booking-protection.ts`, `lib/auth-rate-limit.ts`
- **Description:** Abuse controls are application-level, Postgres-backed counters (booking per IP, auth
  pair/IP, portal/waitlist scopes). There is no evidence of a Vercel WAF, bot challenge, or edge rate limit.
  Application counters are reasonable but consume database capacity under attack and do not protect static
  assets.
- **Assessment:** Acceptable at current scale; consider edge rules before broad marketing.
- **Verification:** Confirmed static; no load/abuse test performed.
- **Remediation status:** Informational.

---

## 4. Deployment checklist gaps

| Check | Status |
|---|---|
| Deployed commit recorded | **No** — production lags HEAD (INFRA-01) |
| Post-deploy smoke (headers, health, catalog) | Not evidenced |
| Migration dry run on production-like data | Not evidenced |
| Backup/PITR confirmed before migration | Not evidenced |
| Rollback plan for schema | Missing (INFRA-05) |
| Error monitor/uptime alert configured | Missing (INFRA-03) |
| Security contact/security.txt | Missing (INFRA-07) |
| Runtime version pinned in Vercel | Unverified (INFRA-09) |
| Cron/job heartbeat | Missing (INFRA-06) |
| Load baseline | Not performed |

---

## 5. What could not be verified

- Vercel project settings, environment variable presence/values, build logs, deployment history, WAF,
  analytics, and rollback state (no account access).
- Neon plan, PITR window, backup schedule, connection limits, and actual role/RLS configuration.
- GitHub Actions run history, secrets, and whether the scheduled workflow is enabled.
- DNS/subdomain inventory (relevant to HSTS `includeSubDomains`).
- Actual production runtime version and memory/CPU behavior.
- Any load, failover, or disaster-recovery exercise. No such test was performed or implied.

---

## 6. Recommended sequence

1. **Deploy or explicitly pin** the audited commit; verify CSP nonce, `/api/health`, and `/api/catalog`
   afterward (INFRA-01/08). This is the single highest-value infrastructure action.
2. Confirm and document production backups/PITR, then schedule a restore drill (INFRA-04).
3. Add readiness + external monitoring/alerting and structured error logs (INFRA-03).
4. Document the migration/rollback procedure and require a backup marker for destructive changes (INFRA-05).
5. Fix marketing cacheability and re-measure TTFB (INFRA-02).
6. Add job heartbeat, security.txt, HSTS/COOP decisions, and runtime pinning (INFRA-06/07/09).
