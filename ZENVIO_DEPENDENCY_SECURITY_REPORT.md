# Zenvio Dependency and Supply Chain Security Report

- Audit date: 2026-12-06
- HEAD `03be42e`; lockfile `package-lock.json` (npm v3 lockfile, 157 installed packages)
- Tools: `npm ci`, `npm audit --json`, `npm outdated`, `npm ls`, lockfile license extraction
- No dependency was upgraded, removed, or added during the audit

## 1. Summary

| Metric | Result |
|---|---|
| Direct runtime dependencies | 14 |
| Direct dev dependencies | 6 |
| Installed packages (incl. transitive) | 157 |
| npm audit critical | 0 |
| npm audit high | 0 |
| npm audit moderate | 0 |
| npm audit low | 1 (`node-forge`) |
| Build after clean install | Pass (`npx next build`, exit 0) |
| Typecheck | Pass |
| Test suite | 650/650 pass |
| Deprecated packages | 1 transitive (`node-domexception`) |
| Outdated direct dependencies | 13 (including major upgrades available) |
| License families present | MIT, ISC, BSD, Apache-2.0, MPL-2.0, LGPL-3.0 (libvips), CC-BY-4.0, Unlicense |

No known high or critical vulnerability is present in the locked tree at audit time. That is a
point-in-time result from the npm advisory database, not a guarantee.

## 2. Findings

### DEP-01 — One low-severity advisory in `node-forge` via `passkit-generator`
- **Severity:** LOW
- **Category:** Known vulnerability (transitive)
- **Component:** `passkit-generator@3.7.0` → `node-forge@1.4.3`
- **Advisory:** GHSA-w73w-hhm4-q25p, CVSS 3.7
  (`AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N`), CWE-20/CWE-325. RSA multi-prime private keys are read as
  two-prime keys, and signatures can leak a factor of the modulus.
- **Evidence:** `npm ls node-forge` shows the single path
  `zenvio → passkit-generator@3.7.0 → node-forge@1.4.3`; `npm audit` reports 1 low, fix available.
- **Exposure:** `passkit-generator` is used for Apple Wallet pass signing. Exploitation requires
  attacker-controlled multi-prime RSA keys or repeated signature observations against a key the
  attacker does not control; Zenvio signs passes with its own Apple Wallet certificate. Real-world
  exploitability is low, but the package is on a signing path.
- **Recommended correction:** Upgrade `node-forge` within the passkit dependency (or upgrade
  `passkit-generator`) and re-run the Wallet pass tests. Do not bump a major version during launch
  freeze without regression testing.
- **Verification:** Confirmed by `npm audit` and `npm ls`. No exploit attempt was made.
- **Remediation:** Open.

### DEP-02 — Thirteen direct dependencies are outdated; several majors are available
- **Severity:** LOW
- **Category:** Patch hygiene / upgrade risk
- **Component:** `package.json`
- **Evidence (`npm outdated`):**
  - `better-auth` 1.7.16 → 1.7.29 (patch/minor within 1.x; security-sensitive auth library)
  - `google-auth-library` 11.3.1 → 11.3.4
  - `sharp` 0.35.5 → 0.35.6
  - `stripe` 23.0.1 → 23.2.0
  - `pdfjs-dist` 6.4.299 → 6.5.438
  - `@anthropic-ai/sdk` 1.3.0 → 1.17.0
  - `playwright` 1.64.1 → 1.65.2 (dev)
  - `react`/`react-dom` 19.1.1 → 19.3.1 (major-minor)
  - `typescript` 5.9.3 → 7.0.2 (major, not recommended pre-launch)
  - `next` 15.5.29 → 16.5.0 (major; 15.5.29 is the current patched 15.x line)
  - `@types/node` 24.19.2 vs 26.x, `@types/react` 19.3.0 vs 19.3.3, `@types/qrcode` 1.5.5 vs 1.5.6
- **Impact:** No advisory is attached to these versions in the audit result. Auth and payment SDKs lag
  patch releases, which is the main risk. Major upgrades (Next 16, TypeScript 7, React 19.3) carry
  regression risk and should not be rushed.
- **Recommended correction:** Take patch/minor updates for `better-auth`, `stripe`,
  `google-auth-library`, `sharp`, and `pdfjs-dist` behind a full test/build pass. Schedule framework
  majors as a separate project with visual and integration regression.
- **Verification:** Confirmed via `npm outdated`; no upgrade was executed.
- **Remediation:** Open (scheduled).

### DEP-03 — Runtime engine contract contradicts the documented deployment runtime
- **Severity:** LOW
- **Category:** Build/deployment configuration
- **Component:** `package.json` (`engines.node: "22.x"`), `README.md` ("Node 24")
- **Description:** A clean install on Node 24.22.1 emits `EBADENGINE` because the manifest pins 22.x,
  while the README instructs Node 24 for Vercel. The audit build passed on 24, so this is not a
  functional failure, but the contract is ambiguous and tooling treats it as unsupported.
- **Impact:** CI or a future Vercel runtime change can fail on an avoidable engine check; operators
  cannot tell which version is authoritative.
- **Recommended correction:** Choose one supported line (22 LTS or 24), update `engines`, README, and
  Vercel project settings together, then verify a clean install/build on that version.
- **Verification:** Confirmed (install warning, README comparison).
- **Remediation:** Open.

### DEP-04 — License review needed for LGPL/MPL/CC-BY transitive packages
- **Severity:** INFORMATIONAL
- **Category:** License compliance
- **Component:** transitive tree
- **Description:** `@img/sharp-*` / `libvips` are LGPL-3.0-or-later; `web-push` is MPL-2.0;
  `caniuse-lite` is CC-BY-4.0; `node-forge` is dual BSD-3-Clause or GPL-2.0. No GPL-only dependency is
  present in the installed tree. LGPL binaries are dynamically linked through sharp's prebuilt
  platform packages.
- **Impact:** No known incompatibility for a hosted SaaS, but redistribution of a desktop/native build
  (the `native/capacitor` folder) warrants counsel review of LGPL notice/relink obligations.
- **Recommended correction:** Generate a third-party notices file and have counsel confirm obligations
  for any distributed client.
- **Verification:** Derived from lockfile `license` fields; not legal advice.
- **Remediation:** Informational.

### DEP-05 — One deprecated transitive package
- **Severity:** INFORMATIONAL
- **Category:** Maintenance
- **Component:** `node-domexception@1.0.0`
- **Description:** npm reports the package as deprecated in favor of the platform `DOMException`.
  It arrives transitively and no runtime failure was observed.
- **Recommended correction:** Remove it when the parent dependency next updates; do not add a direct
  dependency.
- **Verification:** `npm ci` warning output.
- **Remediation:** Informational.

### DEP-06 — No dependency confusion or unpinned-install evidence found
- **Severity:** INFORMATIONAL (positive control)
- **Category:** Supply chain
- **Description:** All imports resolve to registry packages; `package-lock.json` is committed and
  `npm ci` installs exactly the lock. No git URL, tarball URL, or filesystem dependency was found in
  the manifest. Scoped packages are official (`@anthropic-ai`, `@types`, `@img`).
- **Verification:** Manifest and lockfile inspection. Install scripts were not exhaustively audited;
  `npm ci` completed without a postinstall failure.
- **Remediation:** None.

## 3. Not verified

- No SCA beyond `npm audit` (for example Socket, Snyk, OSV-Scanner, or Sigstore provenance) was run.
- No container or Vercel build-artifact dependency diff was possible.
- No malware review of individual package contents was performed.
- Whether production runs the same lockfile as HEAD is unknown; production was serving an older build
  during the audit (see the infrastructure report).
- No upgrade was tested, so the compatibility impact of DEP-02 is unmeasured.

## 4. Verdict

The dependency posture is acceptable for a pre-launch SaaS: zero high/critical advisories, a committed
lockfile, a small direct dependency set, and a clean build. DEP-01 should be patched before enabling
Apple Wallet issuance at scale, and DEP-03 should be resolved so CI and production agree on Node.
