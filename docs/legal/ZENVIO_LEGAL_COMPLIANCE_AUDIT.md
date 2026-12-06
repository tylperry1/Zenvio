# Zenvio legal, privacy and compliance audit

**Prepared:** December 6, 2026
**Scope:** all customer-facing legal documents, consent mechanisms, privacy disclosures and the software behaviour they describe, including the new Analytics Center, first-party website analytics, tracked links, QR codes, campaign attribution and text messaging.
**Status:** documentation prepared and code aligned in the development workspace. **This is not a legal opinion, and it does not certify compliance.** Sections marked **COUNSEL** require review by qualified U.S. privacy, technology and communications counsel before these documents are treated as final.

---

## 1. What was inspected

| Area | Where |
| --- | --- |
| Existing legal pages | `src/app/terms/page.tsx`, `src/app/privacy/page.tsx` (only two existed) |
| Legal links | `src/components/public-site-footer.tsx`, `src/components/auth-form.tsx`, `booking-page.tsx`, `booking-profile.tsx`, `client-portal.tsx`, `service-request.tsx`, `team-invitation.tsx`, `visitor-support.tsx` |
| Registration and acceptance | `src/app/api/auth/route.ts`, `src/lib/auth.ts`, `src/components/auth-form.tsx` |
| Analytics and tracking | `src/lib/analytics/*`, `src/components/analytics-tracker.tsx`, `src/app/api/analytics/collect/route.ts`, `src/app/l/[slug]/route.ts`, `src/app/api/analytics/links/qr` |
| Cookies and storage | full-repository search for `cookies().set`, `document.cookie`, `localStorage`, `sessionStorage` |
| Messaging consent | `src/lib/launch/sms-outbox.ts`, `src/app/api/messaging/telnyx/route.ts`, `src/app/api/messaging/consents/route.ts`, `postgres/migrations/037_messaging_platform.sql` |
| Email | `src/lib/mail.ts`, `src/lib/transactional-email.ts`, `src/app/api/early-access/route.ts`, `src/components/early-access-form.tsx` |
| Billing | `src/lib/pricing-catalog.mjs`, `src/lib/subscription-management.ts`, `src/app/api/billing/*` |
| Data rights | `src/lib/account-data.ts`, `src/app/api/account/route.ts` |
| Security | `src/lib/platform-settings.ts`, migrations (`private` schema grants), `src/lib/auth.ts` |
| Subprocessors | code references to Vercel, Neon, Cloudflare R2/Turnstile, Resend, Telnyx, Stripe, Anthropic, Google, Gelato |

---

## 2. Document inventory

| Existing document | Where it lived | Where users agreed | Decision |
| --- | --- | --- | --- |
| Terms of Service (v1, effective Oct 31 2026) | `/terms` | Passive sentence at signup; no checkbox, no record | **Replace** with v2.0 (same URL, new content, versioned) |
| Privacy Policy (v1, effective Oct 31 2026) | `/privacy` | Same | **Replace** with v2.0 (same URL, new content, versioned) |
| Cookie Policy | Did not exist | — | **Create** at `/cookies` |
| Cookie consent notice | Did not exist | — | **Create** UI + consent gating |
| Acceptable Use Policy | Section inside Terms | Terms acceptance | **Retain** as a Terms section (no separate document; avoiding duplicate agreements) |
| Subscription and Billing Terms | Section inside Terms | Terms acceptance | **Retain** as a Terms section, expanded with the real price table |
| Cancellation and Refund Policy | Section inside Terms | Terms acceptance | **Retain** as a Terms section |
| SMS Terms and Conditions | Did not exist | — | **Create** at `/sms-terms` |
| Email Communications Policy | Partial, inside Terms / Privacy | — | **Consolidate** into SMS and Communications Terms |
| Data Processing Agreement | Did not exist | — | **Create** at `/dpa` |
| Subprocessor disclosures | Inline table in Privacy v1, partly inaccurate | — | **Create** at `/subprocessors`, correct the list |
| Referral and Affiliate Terms | No customer-facing referral program document; referral codes exist in code | — | **Defer** — no published program to describe (owner decision) |
| Marketing and Communications Consent | Early-access checkbox only | Interest-list form | **Retain** there; documented in SMS/PCommunications Terms |
| Public Booking Terms | The booking page links the Privacy Policy only | Booking flow | **Retain**; covered by Terms "Public pages" and Privacy "What others can see" |
| Smart Card and Public Profile Terms | Did not exist | — | **Create** as a Terms section (not a separate page) |
| Account Deletion and Data Retention Policy | Partial, inside Privacy | — | **Consolidate** into Privacy + Subprocessors retention schedule |
| Legal notices/disclaimers | Inside Terms | — | **Retain** |

New public routes: `/legal` (index with versions), `/cookies`, `/sms-terms`, `/dpa`, `/subprocessors`, `/privacy-choices`, `/privacy-request`.

---

## 3. Findings: where the product and the documents disagreed

Each item was a real inconsistency found by reading the code, not a hypothetical.

| # | Finding | Evidence | Resolution |
| --- | --- | --- | --- |
| 1 | The Privacy Policy said Zenvio uses "only essential cookies" while the tracker set a one-year `zv_vid` cookie on every public page view | `privacy/page.tsx` v1 vs `analytics-tracker.tsx` | Consent gate added, policy rewritten, cookie policy published |
| 2 | No consent mechanism existed, so analytics ran before any choice | `analytics-tracker.tsx` v1 | Banner + `/privacy-choices`; tracker starts only after consent; GPC/DNT honored |
| 3 | Privacy promised "we honor Global Privacy Control signals" but nothing implemented it | v1 text vs codebase | Implemented client-side and in the `/l/{slug}` redirect (`sec-gpc`, `dnt`) |
| 4 | Signup said "by creating an account you agree" with no checkbox and no stored acceptance | `auth-form.tsx` v1 | Required checkbox, server rejects missing acceptance, append-only `legal_acceptances` rows |
| 5 | No document versions were tracked anywhere in the schema | repository search for version/acceptance fields | `109_legal_compliance.sql` + `src/lib/legal/acceptance.ts` |
| 6 | Privacy listed Microsoft Calendar and Cloudflare Turnstile in a way that implied both were always active; Microsoft Calendar is not implemented | `lib/` search | Subprocessor page separates active from inactive; Microsoft and Twilio are not presented as active |
| 7 | Telnyx sends texts but was absent from the legal text | `sms-outbox.ts`, `api/messaging/telnyx` | Listed as an active subprocessor; SMS terms published |
| 8 | Terms said Zenvio "honors STOP" without describing START or the marketing/appointment split | v1 text | SMS terms document STOP, START and per-scope consent; code verified |
| 9 | No HELP keyword handling exists, so promising "reply HELP for help" would have been false | `api/messaging/telnyx/route.ts` | Text directs people to the business or email; flagged as a software gap |
| 10 | No unsubscribe link or `List-Unsubscribe` header exists for interest-list email | `lib/mail.ts`, `lib/transactional-email.ts` | Disclosed accurately (contact us); flagged as a software gap |
| 11 | Retention of analytics data was documented nowhere and no purge was scheduled | `private.purge_analytics()` exists | 90-day retention documented; scheduling still an owner action |
| 12 | `/l/{slug}` set an identifier before any consent choice | redirect route | GPC/DNT now suppress it; the residual first-party link measurement is disclosed in the cookie policy (see §9) |
| 13 | Terms had no pricing at all, while billing is real and auto-renewing | v1 text vs `pricing-catalog.mjs` | Price table added and tested against the catalog |
| 14 | Ownership split (controller vs processor) was a single paragraph | v1 text | Expanded; DPA published; CCPA service-provider limits stated |

---

## 4. Consent and tracking, as implemented

- **Essential:** authentication/session cookie, security rate limiting. Never gated.
- **Measurement (optional):** `zv_vid` cookie (1 year), `zv_visitor` (local storage), `zv_session` (session storage). Created only after "Allow analytics"; declined by default; `zenvio_analytics_consent` records the choice.
- **Signals:** Global Privacy Control and Do Not Track both suppress measurement and cannot be overridden by a stored "granted" choice.
- **Withdrawal:** `/privacy-choices` changes the choice at any time and clears the identifier; declining does not affect sign-in, booking, portals, payments or messaging.
- **No advertising technology:** no pixels, no third-party analytics, no data brokers, no cross-site identifiers, no fingerprinting. The tracker sends only page path, referrer host, UTM parameters, device class from the user agent, and the random ids.
- **Server side:** no IP addresses stored with events; country is a two-letter code from the CDN header when present; bots flagged from the user agent and excluded from click/visitor counts.

---

## 5. Data rights and privacy requests

Implemented:

- `/privacy-request` public form (rate limited, honeypot, 10-character minimum, no sensitive data prompt) writing to `private.privacy_requests`.
- `/admin/privacy` master-admin queue with status (`received → verifying → in-progress → completed/refused`) and a resolution note; status changes are written to `private.admin_audit_log`.
- `/privacy-choices` for analytics consent, identifier clearing and signal status.
- Existing self-service export (`/api/account?export=json`) and deletion (password + typed confirmation, with blockers for financial/signature records).
- Verification approach: match the email on file, confirm control of the address, and for deletion require the account password. Authorized agents require written permission.

Not promised: a specific response deadline. The documents say "within the time the applicable law requires" and that we will say if more time is needed. **COUNSEL:** confirm the deadlines that actually apply (CCPA 45 days with a 45-day extension; other states vary) and whether the appeal process needs a stated timeframe.

---

## 6. Roles and the DPA

- Business workspace data: business = controller/business, Zenvio = processor/service provider.
- Account, billing, security, support and platform analytics: Zenvio = controller.
- The DPA covers instructions, data categories, security measures actually implemented, confidentiality, subprocessors, assistance, incidents, transfers, deletion and audit.
- **COUNSEL:** a signed/countersigned execution flow does not exist; the DPA is offered on request. Governing law and venue are intentionally absent pending the entity and state of formation.

---

## 7. Email and SMS compliance review

| Requirement | Status |
| --- | --- |
| Separate consent per message category | Implemented (`private.contact_consents`, scopes `transactional`, `appointment`, `marketing`) |
| Consent records with source and timestamp | Implemented (`source` written/verbal/keyword, `recorded_at`, evidence text) |
| Sends blocked without consent for that scope | Implemented in `sms-outbox.ts` (SQL checks consent before queueing) |
| STOP opts out | Implemented for all three scopes |
| START restores | Implemented for transactional + appointment only, never marketing |
| HELP | **Not implemented** — disclosed, flagged |
| Marketing consent separate from appointment | Implemented; marketing is never implied by appointment consent |
| Consent not a condition of purchase | Stated; no product flow conditions purchase on messaging consent |
| Sender identification | Messages are sent from the business's connected number; the terms say so |
| Suppression lists | `sms_outbox` suppresses without consent; opt-outs persist in `contact_consents` |
| One-click unsubscribe for marketing email | **Not implemented** — disclosed |
| CAN-SPAM physical postal address in commercial email | **Not present** — no commercial email template claims one; **COUNSEL/owner** must add one before any promotional email campaign |
| TCPA quiet hours / time-of-day restrictions | **Not implemented** — appointment reminders are user-triggered or scheduled by the business; counsel must confirm whether restrictions apply |

---

## 8. Security and retention claims checked

| Claim in the documents | Verified? |
| --- | --- |
| TLS in transit | Yes (hosting/platform configuration) |
| Passwords hashed | Yes (better-auth) |
| Provider credentials encrypted | Yes, AES-256-GCM in `platform-settings.ts` |
| Per-workspace authorization | Yes, `session()`/ownership checks across API routes |
| Row-level security on `private` tables | Yes, migration pattern; new tables follow it |
| Rate limiting | Yes (`allowRequest`, auth rate limit) |
| Upload re-encoding strips metadata | Yes for images |
| Queued email content cleared after send | Yes, per existing queue behaviour |
| SOC 2 / ISO / HIPAA | **Not held** — no such claim is made |
| Backups with a stated window | **Not claimed** — provider-managed, no published window |
| Breach notification within N hours | **Not promised** — "without undue delay and as required by law" |

---

## 9. Known residual gaps (disclosed, not hidden)

1. **Link measurement before a consent choice.** `/l/{slug}` is a redirect on our own domain. It records a click and may set `zv_vid` for a first-time visitor who has not answered the banner. The cookie policy says this plainly rather than pretending the redirect is consent-gated. If counsel requires consent before any link measurement, the redirect must stop setting the cookie until a choice exists (small change, not made because it would break attribution for campaign links).
2. **HELP is not answered automatically.** The SMS terms do not promise it.
3. **No one-click unsubscribe** for interest-list email; the terms say to contact us.
4. **Analytics purge is not scheduled.** `private.purge_analytics()` and `scripts/analytics-maintenance.mjs` exist; a daily cron is an owner action. Until then, 90-day retention is a policy statement the operator must enforce.
5. **Acceptance recording is best-effort at the HTTP layer.** Signup fails closed if the checkbox is missing, but if the acceptance insert fails after account creation the account exists without a recorded acceptance (the error is logged). Recommended follow-up: alert on any failure.
6. **No legal entity, registered address, governing law, venue, DPO or EU/UK representative** is stated anywhere, because none was verifiable from the repository. These are placeholders deliberately left empty, not omissions by accident.

---

## 10. Jurisdictional analysis

Applicability depends on facts the repository cannot establish: entity, revenue, number of consumers, and whether EU/UK users are deliberately targeted. Treat the following as a checklist for counsel, not conclusions.

**Federal (United States)**

- **FTC Act §5** — unfair or deceptive practices. The main risk is a policy that overstates what the software does; this audit removed the specific overstatements found (see §3). No "compliance" claim is made.
- **CAN-SPAM** — applies to commercial email. Transactional account and booking email is largely outside its promotional-content rules, but any promotional campaign needs accurate headers, a physical postal address, a clear opt-out and honor within 10 business days. No promotional email pipeline exists; the early-access list is consent-based. **Gap:** postal address and automated unsubscribe.
- **TCPA and FCC rules** — appointment and transactional texts generally require prior express consent (written for marketing). Zenvio records consent per scope and blocks sends without it; STOP is honored. **Open:** whether the consent script meets "clear and conspicuous" disclosure for autodialed/prerecorded calls or marketing texts, quiet-hours rules, and carrier 10DLC registration obligations.

**California**

- **CCPA/CPRA** — applies if the business meets a threshold (annual gross revenue over $25 million, or 100,000+ consumers/households, or 50%+ revenue from selling/sharing data). Zenvio's figures are not in the repository, so applicability is **unconfirmed**. If it applies: notice at collection, rights to know/delete/correct/opt out/limit sensitive data, non-discrimination, service-provider contract terms (the DPA covers this), and honoring GPC as an opt-out of sale/sharing. Zenvio does not sell or share; GPC is honored anyway.

**Other state comprehensive laws** (Virginia, Colorado, Connecticut, Utah, Texas, Oregon, and others with staggered effective dates) — thresholds and rights differ; several require recognition of universal opt-out signals, appeal processes and data-protection assessments. The request form and appeal path are built; **counsel** must confirm state-specific notice content.

**International**

- **GDPR / UK GDPR** — may apply if Zenvio offers services to people in the EU/UK or monitors their behaviour. Website analytics that measure EU visitors can constitute monitoring. There is no evidence in the repository of EU/UK targeting, but the product is publicly reachable. If it applies: lawful basis for analytics is consent, an Art. 27 representative may be required, transfers need SCCs, and records of processing are needed. **COUNSEL.**

**Not assumed:** HIPAA (no BAAs, and the product is not marketed for health data), COPPA (under-16 statement exists; no child-directed service), GLBA, FERPA, PCI DSS beyond Stripe's scope.

---

## 11. Required owner decisions

1. Legal entity name, registered address, state of formation, and a notice address for legal correspondence.
2. Whether to publish now with the December 20, 2026 effective date (notice period) or hold publication.
3. Whether the DPA is click-through or countersigned, and who signs.
4. Whether EU/UK users are targeted; if so, appoint a representative and adopt SCCs.
5. Whether a consent banner is required for the markets served (it is published and defaults to off).
6. Analytics retention period (90 days default) and a cron for `purge_analytics()`.
7. Whether to publish a referral/affiliate program document (none exists today).
8. Whether to add one-click unsubscribe and a postal address to email before any promotional send.

## 12. Required counsel review

- Governing law, venue, arbitration/class-action waiver, and consumer cancellation rights in the Terms.
- Whether the analytics/consent model satisfies GDPR/UK GDPR and each applicable state law, including the link-redirect measurement in §9.1.
- TCPA consent script, HELP handling, quiet hours, and carrier registration.
- CAN-SPAM physical address and unsubscribe mechanics.
- CCPA/CPRA applicability and service-provider terms; state-law notice and appeal requirements.
- International transfer mechanism, Art. 27 representative, and records of processing.

---

## 13. Software changes made for consistency

- `src/lib/legal/types.ts`, `documents/{terms,privacy,cookies,sms,dpa,subprocessors}.ts`, `documents/index.ts` — canonical, versioned legal content.
- `src/components/legal-document-view.tsx` — renders documents with a real table of contents and links.
- `src/app/{terms,privacy,cookies,sms-terms,dpa,subprocessors,legal}/page.tsx` — published pages.
- `src/lib/consent.ts`, `src/components/legal-consent-banner.tsx`, `src/app/privacy-choices/page.tsx` — consent state, GPC/DNT, withdrawal, identifier clearing.
- `src/components/analytics-tracker.tsx` — gated on consent; no cookie before a choice.
- `src/app/l/[slug]/route.ts` — GPC/DNT suppression.
- `src/app/api/auth/route.ts`, `src/components/auth-form.tsx` — required checkbox, server enforcement, acceptance recording.
- `postgres/migrations/109_legal_compliance.sql` — `legal_documents`, `legal_acceptances`, `privacy_requests` (RLS, revoked from `anon`/`authenticated`).
- `src/lib/legal/acceptance.ts` — append-only acceptance writes and status reads.
- `src/app/privacy-request/page.tsx`, `src/app/api/privacy-request/route.ts`, `src/app/api/admin/privacy-requests/route.ts`, `src/app/admin/privacy/*`, `src/components/privacy-queue.tsx` — request intake and master-admin queue.
- `src/app/api/account/route.ts`, `src/components/account-data.tsx` — policy links and accepted versions in settings.
- `src/components/public-site-footer.tsx`, `src/lib/admin-console-nav.ts` — legal links and the admin entry.
- `scripts/legal-docs.mjs` — generates the review copies in this folder from the same source.
- `tests/legal.test.mjs` — pins content, prices, subprocessors, consent and acceptance behaviour.

## 14. Verification performed

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | pass |
| `node --test tests/legal.test.mjs` | 12/12 pass |
| `npm test` (full suite) | see the delivery message for the count |
| `npm run build` | see the delivery message |
| Document review copies generated | 6 files in `docs/legal`, regenerated from source |

Not performed: authenticated walk-through of `/admin/privacy` (no database or session in this workspace), screen-reader review of the consent banner, and substantive legal review.

## 15. Deployment status

Nothing in this audit is deployed until the branch is merged and the migration runs. Migration `109_legal_compliance.sql` is additive: three new `private` tables, RLS enabled, grants revoked; no existing table, row or agreement is modified, and no historical acceptance data is deleted.
