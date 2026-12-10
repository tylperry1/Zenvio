# Zenvio Privacy and Legal Implementation Audit

**Audit date:** 2026-12-06
**Repository:** tylperry1/Zenvio, branch `freebuff/7b634b9f79b7a73c242fdc3a`, HEAD `03be42e`
**Production:** https://gozenvio.com (read-only, anonymous)
**Method:** Manual source review of published policy pages, consent and deletion code, database-backed
retention paths, and anonymous HTTP checks. No accounts, database, or provider dashboards were available.
**Scope:** Whether published legal documents match actual software behavior. This is not a legal opinion,
not a compliance certification, and not a substitute for counsel.

---

## 1. Executive summary

The published Privacy Policy and Terms of Service are unusually specific for a product at this stage, and
most of their technical claims are reflected in code: consent-gated SMS, STOP handling, hashed rate-limit
keys, encrypted provider credentials, private portal/signing links with expiry, upload re-encoding, and a
real export/delete implementation. No third-party advertising or analytics scripts were found, which matches
the policy's "no advertising cookies or third-party analytics" statement.

The material gaps are not invented promises about security; they are **operational promises the software
does not yet fulfill**: honoring Global Privacy Control (claimed, no implementation), complete subprocessor
disclosure (Telnyx, Daily, Smarty and named print suppliers are used but not listed), and self-service
account deletion (advertised in Settings, but blocked for most active accounts by broad retention flags).
Policy versioning/acceptance and change notice are also promised but not implemented.

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 4 |
| Low | 5 |
| Informational | 4 |

No finding here is a confirmed legal violation. Several require qualified counsel before launch,
particularly TCPA consent evidence, CCPA/CPRA request handling, GDPR transfer terms, and the enforceability
of browsewrap terms.

---

## 2. Documents and disclosures reviewed

| Document | Location | Effective date | Notes |
|---|---|---|---|
| Privacy Policy | `src/app/privacy/page.tsx` | October 31, 2026 | 91 kB rendered HTML (production) |
| Terms of Service | `src/app/terms/page.tsx` | October 31, 2026 | 67 kB rendered HTML (production) |
| Cookie/local storage disclosure | Privacy §"Cookies and local storage" | — | No separate cookie policy |
| SMS terms | Privacy §"Text messages", Terms §"Email, text messages…" | — | STOP/HELP disclosed |
| Subscription/cancellation/refund | Terms §"Plans, billing and early-access offers" | — | Auto-renew, no refunds except law |
| Accessibility statement | **Not present** | — | `grep -rn "Accessibility" src/app src/components` → no statement page |
| Data Processing Agreement | **Not present in repo** | — | Business-customer gap |
| Subprocessor list | Privacy provider table, lines 5–14 | — | Incomplete (see LEGAL-02) |

The Privacy Policy's subprocessor table lists: Vercel, Neon, Resend, Stripe, Anthropic, Google, Microsoft
("once available"), Twilio, Cloudflare, and "Print and fulfillment suppliers". It does not name Telnyx,
Daily, Smarty, or the specific print supplier (Gelato). It also describes Microsoft as future work although
Microsoft calendar code exists.

---

## 3. Findings

### LEGAL-01 — Global Privacy Control is promised but not implemented
- **Severity:** MEDIUM
- **Category:** Privacy rights / disclosure accuracy
- **Component:** Privacy Policy; entire HTTP middleware stack
- **Affected route:** All routes
- **Description:** The policy states: "we honor Global Privacy Control signals as such a request"
  (`src/app/privacy/page.tsx:217`). No code reads `Sec-GPC`, `DNT`, or any equivalent signal
  (`grep -rn "Sec-GPC\|global privacy\|doNotTrack" src` returns nothing). Because Zenvio says it does not
  sell/share personal information, the practical consequence may be limited, but the statement is currently
  inaccurate.
- **Evidence:** `src/app/privacy/page.tsx:217`; empty grep result across `src/`.
- **Reproduction:** Send `Sec-GPC: 1` to any route; behavior is identical and no record is created.
- **Actual:** No recognition or logging. **Expected:** At minimum, acknowledgment and a documented handling path.
- **Impact:** Inaccurate privacy representation; California consumers may rely on a right the product does
  not operationalize. Regulatory/consumer-relations risk more than exploit risk.
- **Recommended correction:** Either implement a `Sec-GPC` middleware that records the signal and suppresses
  any future sale/share (and expose it in the privacy request log), or remove/reword the sentence to state
  that Zenvio does not sell or share data and therefore GPC requires no action.
- **Likelihood:** Medium (any GPC-enabled browser). **Impact:** Low–Medium.
- **Verification:** Confirmed by static analysis. Not tested with a live browser session.
- **Remediation status:** Open.

### LEGAL-02 — Subprocessor disclosure omits providers the product actually uses
- **Severity:** MEDIUM
- **Category:** Transparency / vendor disclosure
- **Component:** Privacy provider table (`src/app/privacy/page.tsx:5-14`)
- **Affected routes:** SMS (`/api/messaging/telnyx`, `/api/messaging/twilio`), video (`/api/video/*`),
  addresses (`/api/address/*`), marketplace/print fulfillment (`/api/marketplace/*`)
- **Description:** The table names Twilio for SMS but the codebase also contains a full Telnyx messaging
  path (`TELNYX_MESSAGING_ENABLED`, `src/app/api/messaging/telnyx/route.ts`, launch outbox). Video meetings
  use Daily (`DAILY_VIDEO_ENABLED`, `DAILY_WEBHOOK_HMAC`, `src/lib/launch/daily.ts`), address autocomplete
  uses Smarty (`SMARTY_*`, `src/lib/smarty`), and print fulfillment uses Gelato
  (`GELATO_API_KEY`, `src/lib/gelato`). Only a generic "Print and fulfillment suppliers" row covers print.
  Microsoft is described as "once available" though it is implemented.
- **Evidence:** `.env.example` provider keys; route/lib inventory above; privacy table lines 5–14.
- **Reproduction:** Compare the table to `grep -rhoE 'process\.env\.[A-Z0-9_]+' src | sort -u`.
- **Actual:** Incomplete list. **Expected:** Current subprocessors with purpose and trigger.
- **Impact:** Transparency gap for business customers and GDPR Art. 28/CCPA service-provider disclosures;
  may undermine "appropriate safeguards" statement for international transfers.
- **Recommended correction:** Add Telnyx, Daily, Smarty, Gelato/print supplier, and web-push delivery to the
  table (or state provider-neutral categories only if contracts allow). Add a subprocessor-change notice
  path. Have counsel confirm whether a DPA and SCC annex are required for business customers.
- **Likelihood:** Certain (static). **Impact:** Medium.
- **Verification:** Confirmed by static analysis; no provider contracts reviewed.
- **Remediation status:** Open.

### LEGAL-03 — Self-service deletion is advertised but blocked for most active accounts
- **Severity:** MEDIUM
- **Category:** Privacy rights / data deletion
- **Component:** `src/lib/account-data.ts` (`deletionBlockers`), Privacy §"Your choices and rights"
- **Affected route:** `/api/account` (DELETE), Settings UI
- **Description:** The policy says users can "Download your workspace data, and delete your account, from
  Settings" (`src/app/privacy/page.tsx:208`). `deletionBlockers` refuses deletion when *any* of a very broad
  set of ordinary records exists, including `private.message_records`, `private.stored_files`,
  `private.customer_balance_accounts`, `private.booking_series`, `private.appointment_waitlists`,
  `private.email_usage_events`, `private.sms_outbox`, and referral rows
  (`src/lib/account-data.ts:81`), surfaced as "Messaging, usage, stored files or credit history needs a
  retention review. Contact support" (`:91`). An active workspace will normally have at least one of these,
  so deletion becomes support-only in practice. The policy does not disclose that these categories block
  self-service deletion; it lists a narrower "records described below" set.
- **Evidence:** `src/lib/account-data.ts:81,91`; `/api/account` DELETE path; README's own admission that
  accounts with payment/order/sent-document records need support.
- **Reproduction:** With an account that has sent one message or uploaded one file, call the deletion
  endpoint with a valid password → HTTP 409 with the retention message.
- **Actual:** Deletion refused. **Expected:** Ordinary content is deleted with the account; only legally
  required records are retained, with a documented process.
- **Impact:** Users cannot exercise deletion without manual support; potential CCPA/GDPR response-time and
  "right to delete" friction; contradicts published copy.
- **Recommended correction:** Narrow blockers to genuinely retained records (payments, signed documents,
  tax/audit), anonymize or delete the rest through the existing cascade, and publish the retained-record
  list. Provide a support-mediated deletion SLA and log it. Update policy copy to match exactly.
- **Likelihood:** High for active accounts. **Impact:** Medium.
- **Verification:** Confirmed by code review; not executed against a live database.
- **Remediation status:** Open.

### LEGAL-04 — No terms/policy versioning, acceptance record, or change-notification mechanism
- **Severity:** MEDIUM
- **Category:** Contract formation / policy governance
- **Component:** Signup, auth, admin settings, email delivery
- **Affected routes:** `/sign-up`, `/api/auth/*`, `/terms`, `/privacy`
- **Description:** Terms say continued use after changes means acceptance and promise "reasonable notice of
  material changes" (`src/app/terms/page.tsx:163-165`) and price-change notice (`:93`). No acceptance table,
  policy version field, or broadcast/notice job exists (`grep -rn "terms_version\|accepted_terms\|policy_version"`
  finds only the Terms page text). Signup is browsewrap: "By creating an account … you agree."
- **Evidence:** Empty schema/code search; `src/app/terms/page.tsx:163-165`.
- **Reproduction:** Inspect signup flow and schema for a recorded acceptance → none.
- **Actual:** No proof of which terms a user accepted, no notice mechanism. **Expected:** Versioned terms,
  acceptance timestamp/user id, and an email/in-app notice for material changes.
- **Impact:** Weak enforceability of changed terms and price changes; inability to evidence acceptance in a
  dispute. Counsel item.
- **Recommended correction:** Add `terms_version`/`privacy_version` + `accepted_at` to the user record,
  capture at signup and on material re-acceptance, and add a notice job. Have counsel review browsewrap vs
  clickwrap for the target markets.
- **Likelihood:** Certain. **Impact:** Medium (legal, not runtime).
- **Verification:** Confirmed by static analysis.
- **Remediation status:** Open.

### LEGAL-05 — No accessibility statement
- **Severity:** LOW
- **Category:** Accessibility disclosure
- **Component:** Public site / legal pages
- **Affected route:** None (missing page)
- **Description:** The platform targets WCAG 2.2 AA per this audit's brief, but no accessibility statement,
  conformance claim, contact route, or known-limitations page exists. The audit request lists an
  Accessibility Statement among expected legal documents.
- **Evidence:** `grep -rln "Accessibility" src/app src/components` → no statement page.
- **Actual:** Absent. **Expected:** A statement with conformance status, date, feedback contact, and
  limitations, without claiming certification.
- **Impact:** Missing disclosure for public-sector/enterprise buyers; no feedback channel for disabled users.
- **Recommended correction:** Publish an honest statement after the accessibility audit is complete; do not
  claim AA conformance until tested.
- **Likelihood:** Certain. **Impact:** Low.
- **Verification:** Confirmed by static analysis.
- **Remediation status:** Open.

### LEGAL-06 — Cookie/local-storage disclosure is incomplete
- **Severity:** LOW
- **Category:** Transparency
- **Component:** Privacy §"Cookies and local storage" (`src/app/privacy/page.tsx` ~line 230)
- **Affected routes:** `/marketplace`, `/app`, `/app/inbox`, onboarding, PWA install prompt, support launcher
- **Description:** The policy discloses essential cookies, demo local storage, and inbox drafts. Code also
  persists a marketplace cart (`src/components/shop/cart-store.ts:28-37`), onboarding dismissals
  (`src/components/onboarding.tsx:36-43`), PWA prompt dismissal (`src/components/pwa.tsx:27-58`), and
  support launcher preferences (`src/components/platform-support.tsx:240`). These are first-party,
  non-advertising, and low risk, but undisclosed.
- **Evidence:** Grep results above; privacy paragraph.
- **Actual:** Partial disclosure. **Expected:** Complete first-party storage inventory (or a category statement).
- **Impact:** Minor transparency gap; low regulatory risk because no tracking/advertising storage exists.
- **Recommended correction:** Add a short "browser storage we use" list with purpose and lifetime; keep it
  accurate as features change.
- **Likelihood:** Certain. **Impact:** Low.
- **Verification:** Confirmed by static analysis.
- **Remediation status:** Open.

### LEGAL-07 — SMS consent evidence is operator-entered; marketing consent lacks consumer-proof capture
- **Severity:** LOW
- **Category:** TCPA/consent evidence
- **Component:** `src/app/api/messaging/consents/route.ts`, `ConsentPanel`, `src/lib/twilio.ts`
- **Affected routes:** `/api/messaging/consents`, booking SMS
- **Description:** Consent rows require scope, status, source (`written`/`verbal`), country, and an
  evidence statement, and are stamped with the recording user. Sending checks for an `appointment`
  opted-in record (`src/lib/twilio.ts:54-60`; launch outbox `:91,153`). STOP is honored by both Twilio and
  Telnyx inbound handlers, and START restores only transactional/appointment scopes (documented in
  `docs/LAUNCH_OPERATIONS.md:30`). However, "marketing" consent can be recorded from a staff member's
  statement alone, with no consumer-facing opt-in artifact, confirmation message, or timestamp of the
  consumer's action. That is weak TCPA evidence for marketing texts.
- **Evidence:** Consent POST validation (`route.ts:19-24`); no double opt-in flow found.
- **Actual:** Staff-attested consent. **Expected (counsel to confirm):** Consumer-initiated opt-in with
  retained proof (web form, signed form, or confirmed message) for marketing.
- **Impact:** Potential TCPA exposure if marketing SMS is enabled; appointment/transactional messages are
  better supported. Marketing SMS is currently gated off by default, which limits present risk.
- **Recommended correction:** Before enabling marketing SMS, require a consumer-facing opt-in source and
  store its artifact; keep marketing disabled until counsel signs off. Do not infer marketing consent from
  START.
- **Likelihood:** Medium if enabled. **Impact:** Medium legal.
- **Verification:** Confirmed by code review; messaging is disabled in this environment.
- **Remediation status:** Open (feature gated).

### LEGAL-08 — Retention promises are qualified or unverified
- **Severity:** LOW
- **Category:** Retention accuracy
- **Component:** `src/lib/guest-uploads.ts`, `src/lib/lifecycle.ts`, `src/lib/portal.ts`
- **Description:** The policy promises unsubmitted guest files are "deleted within about a day"
  (`privacy:190`), portal links expire after 30 days (`:191`), and queued email contents are
  "cleared after sending" and retry links deleted within 30 days. Portal expiry is implemented
  (`src/lib/portal.ts:8`, default 30 days). Upload purging runs only probabilistically — 5% of upload
  requests trigger `purgeUnclaimedUploads` (`src/app/api/uploads/route.ts:35`), so a low-traffic day can
  leave unclaimed files beyond a day. No code was found that clears queued email bodies after send; the
  claim could not be verified from source.
- **Evidence:** `src/app/api/uploads/route.ts:35`; `src/lib/portal.ts:8`; `src/lib/lifecycle.ts` grep.
- **Actual:** Best-effort/probabilistic cleanup; email-body clearing unverified.
  **Expected:** Deterministic scheduled deletion matching the published window.
- **Impact:** Retention misstatement; minor data-minimization gap.
- **Recommended correction:** Move both purges to a deterministic scheduled job (the existing GitHub
  Actions/Vercel cron path), assert the windows in tests, and align copy.
- **Likelihood:** Medium. **Impact:** Low.
- **Verification:** Confirmed for upload purge; Unable to verify for email-body clearing.
- **Remediation status:** Open.

### LEGAL-09 — Privacy says Microsoft calendar is "once available", but it is implemented
- **Severity:** INFORMATIONAL
- **Category:** Disclosure accuracy (understatement)
- **Component:** Privacy provider table line 13
- **Description:** Microsoft Graph calendar code and OAuth routes exist. The "once available" qualifier may
  be stale or may reflect a disabled feature flag; either way the disclosure should match rollout state.
- **Evidence:** `src/lib/microsoft-calendar.ts`, `/api/calendars/microsoft/*`; privacy line 13.
- **Recommended correction:** Align copy with the enabled/disabled state at launch.
- **Verification:** Confirmed static. **Remediation status:** Open (cosmetic).

### LEGAL-10 — No DPA/SCC annex or business-customer privacy terms in the repository
- **Severity:** INFORMATIONAL
- **Category:** B2B privacy contracting
- **Description:** The policy correctly describes Zenvio as a processor for business client data, but there is
  no DPA, SCC annex, subprocessor change process, or security exhibit. Enterprise/regulated buyers will ask.
- **Evidence:** No DPA/legal document in repo; only privacy/terms pages.
- **Recommended correction:** Prepare a DPA with counsel before selling to businesses with EU/UK data or
  regulated clients.
- **Verification:** Confirmed absence. **Remediation status:** Not started (business decision).

### LEGAL-11 — "Strict per-workspace access checks" depends on unverified database enforcement
- **Severity:** INFORMATIONAL
- **Category:** Cross-reference to tenant isolation
- **Description:** The policy's security statement promises strict per-workspace checks. Application-layer
  scoping is extensive, but database RLS posture (FORCE, owner role, policies) could not be verified without
  a database. This report neither confirms nor denies the claim; see `ZENVIO_TENANT_ISOLATION_REPORT.md`.
- **Verification:** Unable to verify — no database. **Remediation status:** Dependent on tenant audit.

### LEGAL-12 — Marketing email unsubscribe relies on contact, not self-service
- **Severity:** LOW
- **Category:** CAN-SPAM / consent withdrawal
- **Description:** Privacy says users can "Unsubscribe from early-access or launch emails by contacting us"
  (`privacy`, choices section). Early-access signup requires explicit consent and stores consent time, but
  there is no self-service unsubscribe link/preference center in the repository for launch/early-access
  mail. CAN-SPAM requires a functioning opt-out mechanism in commercial email; "contact us" may be
  insufficient if those emails are commercial.
- **Evidence:** `/api/early-access` consent check; no unsubscribe route/token found.
- **Recommended correction:** Add a signed unsubscribe link to every early-access/launch email and a
  suppression list checked before send, or classify these as transactional and document why.
- **Verification:** Confirmed static. **Remediation status:** Open.

---

## 4. Promise-to-implementation matrix

| Published promise | Implementation evidence | Status |
|---|---|---|
| Passwords stored only as hash | Better Auth credential provider; `verifyPassword` in deletion | Consistent (static) |
| Hashed IP rate-limit counters | `lib/auth-rate-limit.ts` SHA-256 keys; `lib/booking-protection.ts` | Consistent |
| Encrypted integration credentials | `platform-settings` AES-256-GCM vault | Consistent (static) |
| SMS only with recorded consent | `lib/twilio.ts:54-60`; launch outbox checks appointment consent | Consistent |
| STOP stops texts; START limited | Twilio/Telnyx inbound handlers; docs line 30 | Consistent (static) |
| No sale/share; no ad cookies/analytics | No GA/pixel/analytics scripts found | Consistent |
| Honor Global Privacy Control | No implementation | **Gap (LEGAL-01)** |
| Delete account from Settings | Broad blockers force support | **Gap (LEGAL-03)** |
| Notice of material terms/price changes | No version/notice mechanism | **Gap (LEGAL-04)** |
| Unsubmitted files deleted ~1 day | Probabilistic purge (5% of uploads) | Partial (LEGAL-08) |
| Portal links 30 days; signing 14 days | `portal.ts` default 30; signing expiry code | Consistent (static) |
| Queued email cleared after send | Not found | Unable to verify |
| Subprocessor list current | Missing Telnyx/Daily/Smarty/Gelato naming | **Gap (LEGAL-02)** |
| Public profile visibility controls | `smart_profiles` flags / booking profile | Out of scope here; see tenant/API reports |
| Team owners see shared conversations | team permission model | Out of scope here |
| Breach notification as law requires | No incident runbook found | Recommend adding runbook |

---

## 5. Items requiring qualified counsel

1. TCPA/state SMS consent sufficiency for marketing, including written consent capture and revocation.
2. CCPA/CPRA: request verification, authorized agents, appeal process, GPC handling, and service-provider
   contract terms.
3. GDPR/UK GDPR: controller/processor allocation, DPA/SCCs, transfer impact assessment, and whether the
   provider list is adequate.
4. Browsewrap vs clickwrap enforceability, limitation of liability, arbitration/venue, and consumer
   cancellation rights (especially for annual plans).
5. Electronic signature enforceability (ESIGN/UETA) and identity-assurance limits for documents where
   identity matters.
6. Accessibility statement wording and conformance claims (do not claim WCAG AA without testing).

---

## 6. What was not tested / limitations

- No live account, so no end-to-end signup consent capture, unsubscribe, export, deletion, or privacy
  request was executed.
- No database, so retention jobs, cascade behavior, and deletion blockers were reviewed statically only.
- No Resend/Twilio/Telnyx/Daily/Smarty/Gelato dashboards or contracts; provider data practices were not
  independently verified.
- No legal review; this report flags issues, it does not conclude compliance.
- Policy pages were fetched anonymously in production (91 kB / 67 kB HTML) but not compared to a deployed
  build hash; production is known to lag HEAD (see infrastructure report).

---

## 7. Recommended sequence

1. Fix the two copy-vs-code contradictions before any paid launch: GPC (LEGAL-01) and deletion
   (LEGAL-03). Both are user-visible promises.
2. Complete subprocessor disclosure (LEGAL-02) and add an unsubscribe path (LEGAL-12).
3. Add terms/policy versioning and acceptance records (LEGAL-04), with counsel review.
4. Publish an honest accessibility statement after testing (LEGAL-05).
5. Start the DPA/SCC pack for business customers (LEGAL-10).
6. Move retention purges to deterministic jobs (LEGAL-08) and verify against a staging database.
