# Security audit — dependencies, client exposure, auth configuration

Scope: `package.json` / `package-lock.json`, `next.config.ts`, `src/lib/auth.ts`,
`src/app/api/auth/**`, `src/middleware.ts`, `NEXT_PUBLIC_*`, `src/components/**`,
`public/**`, `.github/workflows/**`, `vercel.json`.
Read-only audit. No dependency was installed, upgraded or modified.

Verified against production `https://gozenvio.com` with non-destructive GET/OPTIONS
requests and one POST to a non-existent auth path (invalid payload, no account created).

## Summary

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| C1 | Medium | `next@15.5.28` has 3 published moderate advisories; `15.5.29` fixes all | Fix available, not applied |
| C2 | Medium | `better-auth@1.7.13` is below the `1.7.16` fix for two account-takeover advisories | Fix available, not applied; affected routes not exposed |
| C3 | Low | `node-forge@1.4.3` (via `passkit-generator`) RSA multi-prime advisory | No app-controlled trigger found |
| C4 | Medium | CSP allows `script-src 'unsafe-inline'`; no nonce/hash | Hardening gap |
| C5 | Low | HSTS lacks `includeSubDomains`/`preload`; no COOP/CORP | Hardening gap |
| C6 | Low | Auth `baseURL` silently falls back to `http://localhost:3000` | Misconfiguration risk |
| C7 | Low | Push `notificationclick` navigates to an unvalidated payload URL | Requires VAPID-signed push |
| C8 | Low | CI uses floating action tags (`@v4`) in the PR workflow | Supply-chain hardening |
| C9 | Info | Registration-gate bypass via `/api/auth/[...all]` — **not present** | Verified 405/404 |
| C10 | Info | Session cookie flags could not be observed without signing in | Unverified, defaults look correct |
| C11 | Info | No client-bundle secrets; no cross-user service-worker cache | Pass |
| C12 | Info | `npm audit` gate in CI is `--audit-level=high`, so moderate regressions pass CI | Process gap |

`npm audit` totals: **0 critical, 0 high, 1 moderate (next), 1 low (node-forge)**.
`npm audit --omit=dev` reports the same two; both are production dependencies.

---

## C1 — Next.js 15.5.28 advisories (Medium)

`package.json`: `"next": "15.5.28"`.

`npm audit --json` reports one moderate package with three advisories:

| Advisory | CVE | Affected | Patched | Applies to Zenvio? |
|---|---|---|---|---|
| `GHSA-f3mh-rxg3-f5g2` — HttpOnly cookie value duplicated in `x-middleware-set-cookie` on **Edge runtime** routes | CVE-2026-119346 | `>=15.0.0 <=15.5.28` | 15.5.29 | **No.** `src/middleware.ts` sets `runtime: "nodejs"`; no route declares `runtime = "edge"`; Better Auth sets cookies in Node route handlers. |
| `GHSA-7qx7-33qx-rqx2` — SVG rejection bypass in the image optimizer | CVE-2026-119347 | `>=15.0.0 <=15.5.28` | 15.5.29 | **Unlikely.** No `next/image` import anywhere in `src/`; deployment is Vercel, whose image CDN handles `/_next/image`; `images.dangerouslyAllowSVG` is not enabled. |
| `GHSA-pc58-hwjq-p385` — cross-client response injection when a route returns a fetched response unchanged | CVE-2026-119348 | `<=15.5.28` | 15.5.29 | **No.** No route returns an upstream `fetch` `Response` directly (grep found none); the app parses JSON/text first. |

Even though none of the three is currently reachable, the patched version is a
non-breaking patch release and the lockfile is the only thing that keeps the app
exposed to future combinations:

```bash
npm install next@15.5.29   # lockfile-only patch bump; no API changes
npm test && npm run typecheck && npm run build
```

Evidence: `npm audit --json`; Next.js November 2026 security release
(https://nextjs.org/blog/november-2026-security-release).

## C2 — better-auth 1.7.13 is behind the 1.7.16 security release (Medium)

`package.json`: `"better-auth": "1.7.13"`. `npm audit` does **not** list better-auth,
so this must be tracked manually.

Two advisories affect `< 1.7.16` (patched `1.7.16` / `1.8.0-beta.5`):

- `GHSA-9hm7-xhfp-cx58` (moderate, CWE-287/290) — OAuth sign-in can treat an unverified
  provider email (`email_verified: "false"` string) as verified and link to an existing
  account. Requires OAuth/social or generic OAuth sign-in.
- `GHSA-hwq2-v29r-p69r` (moderate, CWE-287/294) — an email-change link stays valid after
  the old address is released and re-registered; opening it acts on the new owner's account.
  Requires `user.changeEmail.enabled` plus verification email configured.

Current exposure: `src/lib/auth.ts` configures **only** `emailAndPassword`; no social
providers, no `genericOAuth`, no `admin` plugin. `changeEmail` has no route exposure:
`src/app/api/auth/[...all]/route.ts` exports **GET only** and allowlists `ok`,
`verify-email`, and `/reset-password/`; `src/app/api/auth/route.ts` allowlists
`sign-out | recover | reset | sign-up | sign-in`. So the vulnerable paths are not
reachable today — but any future OAuth/change-email addition silently inherits them.

Fix: bump to `better-auth@1.7.16` in the same dependency PR as C1. Re-run
`tests/accounts.integration.mjs`, `tests/upgrade.integration.mjs`, and the sign-up /
sign-in / recovery flows. Note `1.7.16` also fixes the email-OTP race
(`GHSA-2f9c-7xj7-gh55`) and admin `user:update` phone change (`GHSA-g95c-wqvr-8c3j`);
neither plugin is enabled here.

## C3 — node-forge 1.4.3 (Low, transitive)

`npm audit`: `node-forge <=1.4.3`, low. Path: `passkit-generator@3.7.0` →
`node-forge@1.4.3`. The advisory is about parsing RSA **multi-prime** private keys and
signature factor leakage. Zenvio uses this to sign its own Apple Wallet passes with its
own key; key material is not attacker-supplied, so exploitability is low. Upgrade
`passkit-generator` when a release pulls `node-forge >=1.4.4`, or accept as accepted risk.

## C4 — CSP allows inline scripts (Medium, hardening)

`next.config.ts` sends:

```
script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com
style-src  'self' 'unsafe-inline'
```

There is no nonce/hash, so any HTML-injection bug becomes XSS. I checked every
`dangerouslySetInnerHTML` sink and found no user-controlled input:

- `src/app/page.tsx:447` — `QRCode.toString(appOrigin() + "/demo")`, server-generated.
- `src/components/theme-boot.tsx` — static script constant.
- `src/components/marketing-center.tsx:239`, `smart-cards.tsx:483`,
  `identity-qr-center.tsx:87` — QR strings generated from the signed-in user's own
  public link, rendered through `qrcode` (SVG text, no markup passthrough).

So this is not currently exploitable, but it removes the last line of defense if any
future sink reflects a guest name, booking note, or document title. Recommended
follow-up: move to a per-request nonce (Next `headers()` middleware + `nonce` prop) and
drop `'unsafe-inline'` from `script-src`. Keep `style-src` inline unless styles are
externalized. Production headers verified:

```
content-security-policy: default-src 'self'; script-src 'self' 'unsafe-inline' …
frame-ancestors 'none'; base-uri 'self'; form-action 'self'
```

## C5 — Transport / isolation headers (Low)

Production responses include `strict-transport-security: max-age=63072000`,
`x-content-type-options: nosniff`, `x-frame-options: DENY`,
`referrer-policy: strict-origin-when-cross-origin`, `permissions-policy` and the CSP
above. Missing/weak:

- HSTS has no `includeSubDomains` and no `preload`. Add at the edge if every subdomain is
  HTTPS-only (`app.`, `www.` already redirect to apex).
- No `Cross-Origin-Opener-Policy` or `Cross-Origin-Resource-Policy`. `COOP: same-origin`
  and `CORP: same-origin` are cheap and do not affect the Stripe/Google/Microsoft
  server-side flows (they are not popups).
- HTML is served `cache-control: private, no-cache, no-store, max-age=0, must-revalidate`
  — good; authenticated pages cannot be stored by a shared cache.

## C6 — Auth baseURL fallback (Low)

`src/lib/auth.ts:19-24`:

```ts
baseURL: process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
```

If both env vars are missing in a deployment, Better Auth derives cookie `Secure` from
`http://localhost:3000`, password-reset links point at localhost, and origin checks use
the wrong origin. Recommend failing closed (throw when `VERCEL_ENV === "production"` and
no HTTPS baseURL) and setting `advanced.useSecureCookies: true` explicitly rather than
relying on URL inference. This is a configuration guard, not a current production defect
(production reset links resolve on `gozenvio.com`).

## C7 — Push notification deep link (Low)

`public/sw.js` `notificationclick` does:

```js
const target = (event.notification.data && event.notification.data.url) || "/admin";
… client.navigate?.(target); … self.clients.openWindow(target);
```

The URL is not restricted to same-origin. A push payload can therefore open an arbitrary
site. Sending push requires the VAPID private key, so this needs a compromised or
malicious server-side sender. Cheap fix: `new URL(target, self.location.origin).origin ===
self.location.origin ? target : "/admin"`.

Positive: the service worker caches **only** `/_next/static/` and `/brand/`; navigations
are network-first with a static offline page; APIs and `text/event-stream` are never
intercepted. No cross-user cache risk found.

## C8 — GitHub Actions supply chain (Low)

`.github/workflows/scheduled-jobs.yml` pins `actions/checkout` by full SHA (good) and
uses `permissions: contents: read, id-token: write` only for the job that needs OIDC.
`.github/workflows/upgrade-validation.yml` uses floating tags:

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
- uses: actions/upload-artifact@v4
```

It runs on `pull_request` (not `pull_request_target`), defines only fixture credentials,
and receives no repository secrets, so a fork cannot exfiltrate real secrets. Pinning
these three to SHAs is still recommended. No `pull_request_target`, no `secrets: inherit`,
no write-all permissions found.

## C9 — Registration gate bypass: NOT present (verified)

`src/app/api/auth/[...all]/route.ts` exports GET only. A direct POST to
`/api/auth/sign-up/email` returns **405** in production (probe used an invalid email and
did not create an account). `GET /api/auth/get-session` returns **404** because of the
allowlist. The only signup path is `POST /api/auth {action:"sign-up"}`, which enforces:

- `publicRegistrationOpen(controls)` (`src/app/api/auth/route.ts:36`)
- the `MASTER_ADMIN_EMAIL` reservation (`:37-38`)
- per-email attempt throttling (`allowAuthAttempt`, `:13-14`) on top of Better Auth's
  DB-backed 20/min limiter.

`/api/config` currently reports `signupOpen: true`, so the gate is open by configuration
today; the enforcement itself is correct.

## C10 — Session cookie attributes: unverified

I could not observe a `Set-Cookie` without valid credentials, and no `Set-Cookie` is
emitted by `GET /api/auth/ok` or the 404/405 probes. Better Auth defaults are
`httpOnly: true`, `sameSite: "lax"`, `secure` when `baseURL` is HTTPS, `path: "/"`, with
the `__Secure-` prefix on HTTPS; `src/lib/auth.ts` does not override them and disables
the cookie cache (`cookieCache.enabled: false`), so session state is read from the DB each
request and a revoked session takes effect immediately. Recommend making this explicit
(`advanced.useSecureCookies: true`, `advanced.defaultCookieAttributes.sameSite: "lax"`)
and adding one signed-in browser assertion to CI that checks `HttpOnly`, `Secure`,
`SameSite=Lax`, and the `__Secure-` prefix.

## C11 — Client bundle and secret exposure: pass

- Every `NEXT_PUBLIC_*` reference is `NEXT_PUBLIC_APP_URL` only (URL, not a secret).
- No `"use client"` module imports `lib/db`, `lib/platform-settings`,
  `lib/postgres-backend`, `lib/auth` or `lib/server`.
- `git ls-files` tracks only `.env.example`; `.gitignore` covers `.env*` and allows the
  example. No `.env` file appears in any branch history.
- No `console.log` of tokens/secrets in `src/` or `scripts/`; the one catalog script log
  prints only which configuration names are missing.
- `public/widget.js` validates `data-zenvio-host` against `^[a-z0-9-]{1,80}$`, hardcodes
  the origin from `script.src`, and uses `rel="noopener"`.
- QR sinks are server-generated; no user text reaches `dangerouslySetInnerHTML`.
- API responses send no CORS headers (`OPTIONS /api/auth` with `Origin: evil.example`
  returned none), so browsers block cross-origin reads.

## C12 — CI audit threshold (Info, process)

`.github/workflows/upgrade-validation.yml` runs:

```yaml
- run: npm audit --omit=dev --audit-level=high
```

This is why C1/C2 shipped: moderate advisories do not fail CI. Recommend a separate
non-blocking `npm audit --omit=dev --json` artifact plus a monthly review, or lower the
gate to `--audit-level=moderate` once the C1/C2 bumps land. Keep `npm ci` and the
lockfile (no `npm update` in CI).

---

## Recommended order

1. Patch bump `next@15.5.29` + `better-auth@1.7.16`; run tests, typecheck, build.
2. Explicit cookie flags + production baseURL fail-closed.
3. Same-origin guard in `public/sw.js` `notificationclick`.
4. Add `includeSubDomains`/`preload` to HSTS, COOP/CORP headers.
5. Plan the nonce-based CSP migration (needs a tested rollout; do not flip blind).
