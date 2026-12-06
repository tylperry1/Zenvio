import type { LegalDocument } from "../types";

/**
 * Public subprocessor list and retention schedule.
 *
 * This is the page the DPA points to, so it must stay limited to providers the
 * code actually calls. Microsoft Calendar is intentionally absent: it is
 * described in the Privacy Policy as "once available" and is not active.
 */
export const subprocessors: LegalDocument = {
  slug: "subprocessors",
  title: "Subprocessors and Data Retention",
  version: "1.0",
  effective: "December 20, 2026",
  summary:
    "The providers Zenvio uses to run the service, what each one handles, and how long different kinds of information are kept. This is the subprocessor list referenced by our Data Processing Addendum.",
  blocks: [
    {
      h: "Purpose of this page",
      id: "purpose",
      p: [
        "Zenvio relies on a small number of service providers to host the application, store data, send email and text messages, process payments, generate assistant responses, connect calendars and fulfill print orders. This page lists them and explains how long information is kept.",
        "It covers information in a business’s workspace and information Zenvio holds about its own account holders. The [Privacy Policy](/privacy) explains what is collected and why; the [Data Processing Addendum](/dpa) explains the processor relationship for business client data.",
      ],
    },
    {
      h: "Current subprocessors",
      id: "providers",
      p: [
        "These providers are active when the related feature is used. Each is bound by terms that limit it to providing its service to Zenvio.",
      ],
      table: {
        head: ["Provider", "Purpose", "Data", "Location"],
        rows: [
          [
            "Vercel",
            "Application hosting and content delivery",
            "Requests and responses handled by the application, including page requests and API calls; server logs",
            "United States and other countries where the provider operates",
          ],
          [
            "Neon",
            "PostgreSQL database",
            "Account, workspace, client, appointment, message, document and payment-status records",
            "United States and other countries where the provider operates",
          ],
          [
            "Cloudflare",
            "Private object storage (R2); bot protection (Turnstile) when enabled on public forms",
            "Uploaded files, photos, documents and generated files; bot-check challenges and tokens",
            "United States and other countries where the provider operates",
          ],
          [
            "Resend",
            "Transactional email delivery and inbound email",
            "Email addresses, message content and delivery metadata for account, booking, reminder, document and client emails",
            "United States and other countries where the provider operates",
          ],
          [
            "Telnyx",
            "SMS delivery when text messaging is enabled",
            "Phone numbers, message content and delivery metadata",
            "United States and other countries where the provider operates",
          ],
          [
            "Stripe",
            "Subscription billing; Connect payments between a business and its clients",
            "Billing contact details, plan and invoice data, payment status, amounts and Stripe references; card data is handled by Stripe, not stored by Zenvio",
            "United States and other countries where the provider operates",
          ],
          [
            "Anthropic",
            "AI assistant inference when the assistant is used",
            "The question asked and the workspace information needed to answer it",
            "United States and other countries where the provider operates",
          ],
          [
            "Google",
            "Calendar API when a business connects Google Calendar",
            "Calendar identifiers, busy-time information and the events Zenvio creates, updates or cancels",
            "United States and other countries where the provider operates",
          ],
          [
            "Gelato and print/fulfillment suppliers",
            "Producing and shipping marketplace print orders",
            "Order details, shipping name and address, and the artwork needed to produce the order",
            "United States and other countries where the provider operates",
          ],
        ],
      },
    },
    {
      h: "Providers that are not active",
      id: "not-active",
      p: [
        "Microsoft Calendar connection is described in our Privacy Policy as available “once available”. It is not active, and no Microsoft calendar data is processed today. If it becomes available, it will be added to the list above before it is enabled.",
        "Zenvio does not use advertising networks, data brokers or third-party analytics services. Website measurement is first-party; see the [Cookie and Tracking Policy](/cookies).",
        "Some internal adapters exist for providers that are not used for delivery. Where a feature is not enabled, the product reports it as unavailable rather than sending through another provider.",
      ],
    },
    {
      h: "How we choose and review providers",
      id: "review",
      p: [
        "We choose providers that can meet the security and confidentiality needs of the information they handle, and we limit each one to the data its feature requires. We review the list when a feature changes and remove providers that are no longer used.",
        "A provider that cannot meet these expectations is not enabled for customer data.",
      ],
    },
    {
      h: "Notice of changes",
      id: "changes",
      p: [
        "We will update this page before adding a subprocessor that processes business client data, and we will give businesses reasonable notice so they can object on data protection grounds. If a business objects and the concern cannot be resolved, it may stop using the affected feature or end its subscription.",
        "Material changes to this page are reflected in the version and effective date shown at the top.",
      ],
    },
    {
      h: "Data retention schedule",
      id: "retention",
      p: [
        "Retention depends on what the information is and why it is kept. The table below describes current practice; where a period is configurable, the configured value applies.",
      ],
      table: {
        head: ["Data", "Retention"],
        rows: [
          [
            "Account and workspace content (client records, appointments, messages, files)",
            "While the account is active; deleted when the account is deleted, except the records listed below",
          ],
          [
            "Documents, signatures and estimate approvals",
            "Retained after account deletion where needed for legal, tax or dispute purposes and for the people who rely on them",
          ],
          [
            "Payment status, amounts and Stripe references",
            "Retained for legal, tax and dispute purposes",
          ],
          [
            "Website analytics events and daily rollups",
            "90 days by default; the retention window is configurable per deployment",
          ],
          [
            "Rate-limit counters",
            "About 2 days",
          ],
          [
            "Client portal links",
            "30 days or until revoked",
          ],
          [
            "Document signing links",
            "14 days, or until the document is completed",
          ],
          [
            "Queued email content",
            "Cleared after sending; retry links are deleted within 30 days",
          ],
          [
            "Assistant conversations",
            "Until deleted by the account holder or the account is closed",
          ],
          [
            "Provider webhook ledgers and message delivery records",
            "Kept for reconciliation and abuse prevention",
          ],
          [
            "Backups",
            "Managed by our hosting and database providers; we do not publish a fixed backup retention window",
          ],
        ],
      },
    },
    {
      h: "Deletion and export",
      id: "deletion",
      p: [
        "Account holders can export workspace data as JSON and delete the account from Settings. Deletion requires the account password and is blocked while records that must be kept — such as open financial or signature records — are still being resolved; the product explains the specific blocker.",
        "When an account is deleted, information is removed from the active service and from subprocessors under their own deletion schedules. Backup copies expire under our providers’ schedules.",
        "A business’s clients should contact that business about their information. Zenvio assists the business with requests as described in the [Data Processing Addendum](/dpa).",
      ],
    },
    {
      h: "Where data is stored",
      id: "location",
      p: [
        "Zenvio and its providers process information in the United States and other countries where they operate. Where applicable law requires safeguards for an international transfer, we rely on an approved mechanism such as the Standard Contractual Clauses and will provide information about it on request.",
      ],
    },
    {
      h: "Contact",
      id: "contact",
      p: [
        "Questions about a provider, a retention period or a deletion request: [hello@gozenvio.com](mailto:hello@gozenvio.com).",
      ],
    },
  ],
};
