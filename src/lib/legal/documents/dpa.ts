import type { LegalDocument } from "../types";

/**
 * Data Processing Addendum.
 *
 * Scope note: this addendum covers business-customer workspace data, where the
 * business is the controller and Zenvio is the processor. Account-level data
 * (billing, security, platform analytics) is covered by the Privacy Policy.
 */
export const dataProcessingAgreement: LegalDocument = {
  slug: "dpa",
  title: "Data Processing Addendum",
  version: "1.0",
  effective: "December 20, 2026",
  summary:
    "This addendum applies when a business uses Zenvio to process information about its own clients. It sets out what Zenvio processes, on whose instructions, how it is protected, which providers are involved, and what happens when the relationship ends.",
  blocks: [
    {
      h: "Parties and scope",
      id: "parties",
      p: [
        "This Data Processing Addendum (“Addendum”) forms part of the agreement between the business that subscribes to Zenvio (“Business”, “you”) and Zenvio (“we”, “us”) for the Zenvio workspace. It applies to personal information that Zenvio processes on the Business’s behalf when the Business uses the workspace to manage its own clients.",
        "It does not apply to information Zenvio processes for its own account administration, billing, security, platform analytics or support. Zenvio acts as the controller (and, under California law, as a business) for that information, and our [Privacy Policy](/privacy) explains it.",
        "If a term in this Addendum conflicts with the main agreement specifically about the processing of Business client data, this Addendum controls.",
      ],
    },
    {
      h: "Definitions",
      id: "definitions",
      p: [
        "“Personal information” means information about an identified or identifiable person that the Business submits to Zenvio or that Zenvio processes for the Business through the workspace.",
        "“Processing” means any operation performed on personal information, such as storing, organizing, reading, sending, disclosing, deleting or combining it.",
        "“Business client data” means the personal information described in the processing details below, including client records, bookings, messages, uploaded files, documents, signatures, estimates and payment status connected to the Business’s clients.",
        "“Subprocessor” means a third party that Zenvio engages to process Business client data as part of providing the service.",
        "“Data subject” means the individual the personal information is about — typically a client or prospective client of the Business.",
        "“Applicable data protection law” means the privacy and data protection laws that apply to the processing described here, based on where the Business and its clients are located.",
      ],
    },
    {
      h: "Roles of the parties",
      id: "roles",
      p: [
        "For Business client data, the Business is the controller (or the “business” under California law) and decides what is collected, why, how long it is kept and who it is shared with. Zenvio is the processor (or “service provider”) and processes that information only to provide the service and as described in this Addendum.",
        "Zenvio does not sell Business client data, does not share it for cross-context behavioral advertising, and does not use it for its own marketing or to build profiles of people who are not Zenvio account holders. Zenvio does not combine Business client data with information from other businesses except as needed to operate and secure the platform.",
        "The Business is responsible for having a lawful basis for the information it collects, for the notices it gives its clients, and for the accuracy of the information it enters. Zenvio is responsible for processing that information in line with this Addendum and applicable law.",
      ],
    },
    {
      h: "Processing instructions",
      id: "instructions",
      p: [
        "Zenvio processes Business client data on the Business’s documented instructions: using the features of the workspace, configuring settings, sending messages, uploading files, creating documents and requesting payments. Using a feature is an instruction to process the information that feature needs.",
        "Zenvio will tell the Business if an instruction appears to conflict with applicable data protection law, unless the law forbids us from doing so. We may suspend the affected processing until the conflict is resolved.",
        "Zenvio may process Business client data where required by law. Where legally permitted, we will tell the Business about that requirement before processing, unless the law prohibits notification.",
        "Zenvio will not disclose Business client data to a third party except to the subprocessors listed below, when the Business directs us to, or when required by law.",
      ],
    },
    {
      h: "Details of processing",
      id: "details",
      p: [
        "This table describes the processing this Addendum covers. It is the Annex to this Addendum.",
      ],
      table: {
        head: ["Item", "Detail"],
        rows: [
          [
            "Subject matter",
            "Providing the Zenvio workspace: scheduling and booking, client records, messaging, client portals, documents and signatures, estimates and approvals, payment requests and connected calendars.",
          ],
          [
            "Duration",
            "For as long as the Business’s workspace is active, plus the retention period described in this Addendum and in [Subprocessors and Data Retention](/subprocessors).",
          ],
          [
            "Nature and purpose",
            "Collecting, storing, organizing, reading, displaying, transmitting, securing, exporting and deleting information as needed to provide the features the Business uses, to support the Business, to keep the service secure and to meet legal obligations.",
          ],
          [
            "Data categories",
            "Account and profile details of the Business’s team; client names, email addresses, phone numbers and addresses; appointment and booking details; intake answers; message content and delivery metadata; uploaded files and photos; documents, signature records and estimate approvals; payment status, amounts and Stripe references (never full card numbers); calendar connection tokens; technical and security logs.",
          ],
          [
            "Data subjects",
            "The Business’s clients, prospective clients, guests who book or request service, signers and approvers, and the Business’s team members.",
          ],
          [
            "Special categories",
            "Zenvio is not designed to process government identifiers, health information, payment card numbers or other sensitive categories through free-text fields. The Business should not request them through booking questions, notes, messages or uploads.",
          ],
        ],
      },
    },
    {
      h: "Confidentiality",
      id: "confidentiality",
      p: [
        "Zenvio limits access to Business client data to personnel and contractors who need it to provide, support or secure the service. Those people are bound by confidentiality obligations.",
        "Access to a Business’s workspace is restricted by the workspace’s own permissions. Zenvio staff do not browse client records for their own purposes.",
      ],
    },
    {
      h: "Security measures",
      id: "security",
      p: [
        "Zenvio uses technical and organizational measures that match the risk of the information it processes. The measures currently implemented include:",
      ],
      ul: [
        "Encrypted connections (TLS) between browsers and Zenvio, and between Zenvio and its providers.",
        "Passwords stored only as secure hashes, never in readable form.",
        "Integration and provider credentials encrypted at rest with AES-256-GCM.",
        "Per-workspace authorization checks on every path that reads or writes business data, so one workspace cannot reach another’s records.",
        "Row-level security on private database tables, with access revoked from unauthenticated and end-user database roles.",
        "Rate limiting on authentication, public forms, messaging and analytics intake.",
        "Re-encoding of uploaded images, which removes embedded metadata such as location data.",
        "Queued message content encrypted while waiting to send and cleared after sending.",
        "Logging of administrative and security-relevant actions for investigation.",
      ],
    },
    {
      h: "Subprocessors",
      id: "subprocessors",
      p: [
        "Zenvio uses the subprocessors listed on [Subprocessors and Data Retention](/subprocessors) to provide the service. Each is engaged under terms that require it to protect the information it handles and to process it only to provide its service to Zenvio.",
        "Zenvio remains responsible to the Business for its subprocessors’ performance of their data protection obligations. We will give notice of new subprocessors as described on that page, and the Business may object on reasonable data protection grounds.",
      ],
    },
    {
      h: "Assistance with data-subject requests",
      id: "requests",
      p: [
        "The Business is the first point of contact for its clients’ privacy requests. Zenvio provides in-product tools to access, correct, export and delete records, and will assist the Business with a request where reasonably possible.",
        "If a client contacts Zenvio directly about information held in a Business’s workspace, we will refer the request to the Business unless the law requires otherwise, and we will tell the client that we have done so.",
        "Where a request requires action by Zenvio, contact [hello@gozenvio.com](mailto:hello@gozenvio.com). We will not respond to the client on the Business’s behalf without instruction.",
      ],
    },
    {
      h: "Data protection impact assessments",
      id: "dpia",
      p: [
        "Zenvio will provide the information the Business reasonably needs to carry out a data protection impact assessment or a similar assessment required by applicable law, taking into account the nature of the processing and the information available to us.",
      ],
    },
    {
      h: "Security incidents",
      id: "incidents",
      p: [
        "If Zenvio becomes aware of a personal data breach affecting Business client data, we will notify the Business without undue delay and as required by applicable law, and will provide the information the Business reasonably needs to meet its own notification obligations.",
        "Notification will describe what happened, the categories and approximate volume of information involved, the likely consequences, and the steps taken or proposed to address the incident and reduce harm.",
        "Zenvio will investigate, take reasonable steps to contain and remediate the incident, and cooperate with the Business’s reasonable requests. This Addendum does not set a fixed notification deadline beyond what the law requires.",
      ],
    },
    {
      h: "International transfers",
      id: "transfers",
      p: [
        "Zenvio and its subprocessors may process information in the United States and other countries where they operate. Where applicable law requires safeguards for a transfer, Zenvio will rely on an approved mechanism, such as the Standard Contractual Clauses, and will provide information about it on request.",
        "The Business is responsible for telling Zenvio about any transfer restriction that applies to the information it submits.",
      ],
    },
    {
      h: "Return and deletion of data",
      id: "deletion",
      p: [
        "The Business can export its workspace data from Settings while the account is active. On account deletion, Zenvio deletes the workspace and its content, except records we must keep or that others rely on — such as payment records, completed signatures, estimate approvals and records needed for legal, tax or dispute purposes.",
        "Subprocessors delete information in line with their own retention obligations after it is removed from the active service. Backup copies are managed by our hosting and database providers and expire under their schedules; we do not promise a specific backup retention window.",
        "After the agreement ends, Zenvio will delete Business client data on the Business’s written request, subject to the exceptions above.",
      ],
    },
    {
      h: "Audit and information",
      id: "audit",
      p: [
        "Zenvio will make available the information reasonably needed to show that it meets the obligations in this Addendum, such as the security measures described above and the current subprocessor list.",
        "Where an audit is required by applicable law or by a regulator, Zenvio will cooperate with reasonable requests, subject to confidentiality and to protecting other customers’ information. On-site audits are available only where the law requires one and by prior agreement.",
      ],
    },
    {
      h: "Liability",
      id: "liability",
      p: [
        "Each party’s liability under this Addendum is subject to the limitations and exclusions in the main agreement, except where applicable law does not allow them to be limited.",
        "Nothing in this Addendum limits a data subject’s rights under applicable data protection law.",
      ],
    },
    {
      h: "Term and termination",
      id: "term",
      p: [
        "This Addendum applies for as long as Zenvio processes Business client data for the Business, and survives termination for as long as Zenvio retains that data under the retention terms above.",
        "If the Business stops using Zenvio, the deletion and return terms above apply.",
      ],
    },
    {
      h: "How this addendum is accepted",
      id: "acceptance",
      p: [
        "This Addendum is part of the agreement for the Zenvio workspace. Where your organization requires a separately executed addendum, contact [hello@gozenvio.com](mailto:hello@gozenvio.com) to arrange it before you submit client information that requires one.",
        "The version and effective date of this Addendum are shown at the top of this page. We keep previous versions and will give notice of material changes.",
      ],
    },
    {
      h: "Contact",
      id: "contact",
      p: [
        "Privacy and data protection questions, including subprocessor objections and security incidents: [hello@gozenvio.com](mailto:hello@gozenvio.com).",
      ],
    },
  ],
};

// NOT PUBLISHED — notes for the Zenvio owner and counsel:
// 1. A signed or click-through execution flow for this Addendum is not built
//    yet. Creating one (and recording accepted version + timestamp per business)
//    needs owner and counsel approval before it is offered in-product.
// 2. The governing-law and venue clause is intentionally omitted: the correct
//    jurisdiction cannot be determined from the repository and must be supplied
//    by the owner after counsel review.
// 3. The EU/UK representative question, the transfer mechanism actually relied
//    on, and any DPIA threshold are unresolved and require counsel.
