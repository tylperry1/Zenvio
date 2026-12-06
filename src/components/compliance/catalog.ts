import { LEGAL_DOCUMENTS } from "@/lib/legal/documents";
import type { ComplianceStatus } from "./tabs";

/**
 * The checklist. Ids are stable, so a recorded assessment survives a deploy and
 * a renamed title. Statuses here are only defaults: the stored row (written by a
 * person) always wins.
 */
export type CatalogItem = {
  id: string;
  category: "legal" | "privacy" | "consent" | "accessibility" | "security" | "communications" | "billing" | "requests" | "incidents" | "subprocessors" | "evidence";
  title: string;
  detail: string;
  /** A fact read from the codebase or documents, not an assessment. */
  fact?: string;
  defaultStatus?: ComplianceStatus;
};

const legalItems: CatalogItem[] = LEGAL_DOCUMENTS.map((doc) => ({
  id: `legal:${doc.slug}`,
  category: "legal" as const,
  title: doc.title,
  detail: `Published at /${doc.slug}. Version ${doc.version}, effective ${doc.effective}.`,
  fact: `Version ${doc.version} is live; acceptance is recorded per version.`,
}));

export const COMPLIANCE_CATALOG: CatalogItem[] = [
  ...legalItems,
  {
    id: "privacy:notice-coverage",
    category: "privacy",
    title: "Privacy notice covers every category the product collects",
    detail: "Compare the Privacy Policy categories with the event catalog, cookies, messaging records and payment status stored.",
    fact: "Privacy v2.0 lists 14 categories, including first-party analytics, link clicks, QR interactions and delivery records.",
  },
  {
    id: "privacy:rights-process",
    category: "privacy",
    title: "Requests process is durable and verifiable",
    detail: "Every right (access, correction, deletion, portability, opt-out, appeal) needs intake, verification and a recorded outcome.",
    fact: "Intake at /privacy-request writes to private.privacy_requests; the queue is /admin/privacy.",
  },
  {
    id: "privacy:retention",
    category: "privacy",
    title: "Retention is enforced, not only described",
    detail: "Analytics retention is documented at 90 days. Confirm the purge is scheduled in the environment that matters.",
    fact: "private.purge_analytics() and scripts/analytics-maintenance.mjs exist; no schedule is configured in the repository.",
    defaultStatus: "in_progress",
  },
  {
    id: "consent:analytics",
    category: "consent",
    title: "Analytics waits for a choice",
    detail: "No analytics cookie or event before an explicit choice; GPC and DNT always override a stored grant.",
    fact: "Implemented in src/lib/consent.ts and src/components/analytics-tracker.tsx.",
  },
  {
    id: "consent:withdrawal",
    category: "consent",
    title: "Choices can be changed and identifiers cleared",
    detail: "A visitor must be able to withdraw consent without losing the product.",
    fact: "/privacy-choices changes the choice and clears zv_vid, zv_visitor and zv_session.",
  },
  {
    id: "consent:link-redirect",
    category: "consent",
    title: "Tracked-link measurement before a consent choice",
    detail: "The /l/{slug} redirect records a click and may set zv_vid before the banner is answered.",
    fact: "GPC and DNT are honored in the redirect; a first visit without a signal is still measured.",
    defaultStatus: "needs_attention",
  },
  {
    id: "accessibility:statement",
    category: "accessibility",
    title: "Accessibility statement is published",
    detail: "State the target, what was tested, known gaps and how to report a barrier.",
    fact: "Published at /accessibility; it states WCAG 2.2 AA as a target, not a certification.",
  },
  {
    id: "accessibility:audit",
    category: "accessibility",
    title: "Audit findings are recorded and triaged",
    detail: "Automated scans plus manual keyboard and screen-reader checks, with severity and evidence.",
    fact: "Findings live in private.accessibility_findings and are listed on the Accessibility tab.",
  },
  {
    id: "security:admin-authz",
    category: "security",
    title: "Every admin surface checks authorization on the server",
    detail: "Pages call requireAdminPage and APIs call adminSession; a hidden link is never the control.",
    fact: "Compliance APIs and pages follow the same rule; platform consoles are master-only.",
  },
  {
    id: "security:tenant-isolation",
    category: "security",
    title: "Tenant isolation and row-level security",
    detail: "Business data is scoped by session identity, and private tables enable RLS and revoke anon/authenticated.",
    fact: "New analytics, legal and compliance tables follow the private-schema pattern.",
  },
  {
    id: "security:rate-limiting",
    category: "security",
    title: "Public endpoints are rate limited",
    detail: "Ingestion, redirects, auth attempts and privacy intake must be throttled.",
    fact: "allowRequest is used on /api/analytics/collect, /l/[slug] and /api/privacy-request.",
  },
  {
    id: "security:audit-log",
    category: "security",
    title: "Administrative actions are audited",
    detail: "Status changes that affect legal or privacy records should name the actor and time.",
    fact: "Compliance and privacy-request updates write to private.admin_audit_log.",
  },
  {
    id: "security:secrets",
    category: "security",
    title: "No secrets in analytics or legal records",
    detail: "No passwords, card data, tokens or message contents in events, findings or evidence.",
    fact: "Event properties are allowlisted; evidence is free text and must be reviewed before saving.",
  },
  {
    id: "communications:sms-consent",
    category: "communications",
    title: "SMS consent is per scope and checked before sending",
    detail: "Appointment consent is not marketing consent, and a send without the matching scope is blocked.",
    fact: "private.contact_consents with scopes transactional/appointment/marketing; sms-outbox checks before queueing.",
  },
  {
    id: "communications:sms-stop",
    category: "communications",
    title: "STOP is recorded and START is scoped",
    detail: "STOP opts out of every scope; START restores transactional and appointment, never marketing.",
    fact: "Implemented in the Telnyx inbound webhook.",
  },
  {
    id: "communications:help-reply",
    category: "communications",
    title: "HELP is answered automatically",
    detail: "Carrier guidance expects a HELP response. The published SMS terms do not promise one because none exists.",
    fact: "No HELP keyword branch in the inbound webhook; the terms point to the business and hello@gozenvio.com.",
    defaultStatus: "needs_attention",
  },
  {
    id: "communications:email-unsubscribe",
    category: "communications",
    title: "Marketing email has one-click unsubscribe",
    detail: "A List-Unsubscribe header and a working link, honored promptly, before any promotional send.",
    fact: "No unsubscribe header or link is implemented; the terms disclose contacting hello@gozenvio.com.",
    defaultStatus: "needs_attention",
  },
  {
    id: "billing:terms-prices",
    category: "billing",
    title: "Published prices match the pricing catalog",
    detail: "Every plan and the extra seat must agree between src/lib/pricing-catalog.mjs and the Terms table.",
    fact: "Checked live on the Billing tab against the catalog module.",
  },
  {
    id: "billing:checkout-gated",
    category: "billing",
    title: "Paid checkout stays gated until acceptance",
    detail: "Checkout must remain off until Stripe test acceptance is completed and approved.",
    fact: "No billing flag or Stripe object is changed by this console.",
  },
  {
    id: "requests:queue",
    category: "requests",
    title: "Privacy requests are tracked to completion",
    detail: "Verification, status, dates and the resolution text are recorded before a request is called complete.",
    fact: "/admin/privacy supports received → verifying → in-progress → completed/refused with a resolution note.",
  },
  {
    id: "incidents:process",
    category: "incidents",
    title: "Incident response is documented and exercised",
    detail: "Assessment, containment, notification decision and a written record.",
    fact: "Incidents can be recorded here; whether notification is required is a human decision.",
  },
  {
    id: "subprocessors:published",
    category: "subprocessors",
    title: "Published subprocessors match the providers in use",
    detail: "The document is the source of truth and is updated when a provider changes.",
    fact: "The Subprocessors page lists nine active providers and separates inactive integrations.",
  },
  {
    id: "evidence:review",
    category: "evidence",
    title: "Assessments reference evidence",
    detail: "A status without a reference is an opinion. Attach the document, commit, scan or record that supports it.",
    fact: "Evidence rows are stored in private.compliance_evidence.",
  },
];

export function catalogItem(id: string): CatalogItem | undefined {
  return COMPLIANCE_CATALOG.find((item) => item.id === id);
}
