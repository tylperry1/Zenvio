import type { LegalDocument } from "../types";

export const privacyPolicy: LegalDocument = {
  slug: "privacy",
  title: "Privacy Policy",
  version: "2.0",
  effective: "December 20, 2026",
  summary:
    "What Zenvio collects, why, how long it keeps it, who processes it, and the choices and rights you have — including first-party website analytics, link and QR measurement, and text messages.",
  blocks: [
    {
      h: "Scope",
      id: "scope",
      p: [
        "This policy explains what information Zenvio collects, how we use it, who we share it with, how long we keep it, and the choices and rights you have. It covers our website, the Zenvio workspace, public booking and service-request pages, client portals, document signing pages, Smart Cards, tracked links and QR codes, and the Zenvio Assistant.",
        "Questions or requests: [hello@gozenvio.com](mailto:hello@gozenvio.com), or use our [privacy request form](/privacy-request). Our [Cookie and Tracking Policy](/cookies) describes cookies and identifiers in detail, and [Subprocessors and Data Retention](/subprocessors) lists every provider and retention period.",
      ],
    },
    {
      h: "Our role: controller and processor",
      id: "roles",
      p: [
        "Zenvio is responsible for account holders' information: your account, billing, security, support and how you use Zenvio. For that information we act as the controller (or, under California law, as a business).",
        "When a business uses Zenvio to work with its own clients — bookings, client records, messages, documents, estimates and payment requests — that business decides what it collects and why, and Zenvio processes that information on the business's behalf. For that information we act as a processor (or service provider), and the business's own privacy notice applies to its clients. Clients of a business should contact that business first; we help it respond.",
        "We do not sell personal information, do not share it for cross-context behavioral advertising, and do not use business customer data for our own advertising. Our [Data Processing Addendum](/dpa) sets out the processing terms for business customers.",
      ],
    },
    {
      h: "Information we collect",
      id: "collect",
      p: [
        "The table below groups what we collect, where it comes from, why we have it, and how long we keep it. Some categories only exist if you use the feature that creates them.",
      ],
      table: {
        head: ["Category", "Examples", "Source", "Why"],
        rows: [
          [
            "Account and registration",
            "Name, email, password hash, business name, profile photo, logo, headline, bio, links, location, timezone, business type, team memberships and invitations",
            "You",
            "Create and secure your account, run your workspace, show your public page",
          ],
          [
            "Business profile and public content",
            "Booking instructions, appointment types, availability, published pages, Smart Card content, public links",
            "You",
            "Provide your booking, request and profile pages",
          ],
          [
            "Customer records you enter",
            "Client names, contact details, notes, tags, tasks, intake answers, job details, uploaded files",
            "You (about your clients)",
            "Keep your client relationships and work in one place",
          ],
          [
            "Appointments and bookings",
            "Times, status, revision history, guest name, email, phone, job-site address, answers, cancellation and reschedule events",
            "You and your clients",
            "Schedule, confirm, remind and change appointments",
          ],
          [
            "Messages and documents",
            "Email and text content and delivery status, templates, documents, signatures, estimates and approvals",
            "You and your clients",
            "Communicate, deliver documents and record approvals",
          ],
          [
            "Payments and subscription",
            "Plan, seats, status, amounts, refunds, coupons, Stripe reference IDs, invoice and tax details",
            "Stripe and you",
            "Bill subscriptions, process payments, keep financial records",
          ],
          [
            "Website activity",
            "Page views, path, referrer host, UTM source/medium/campaign, link clicks, QR interactions, session and visitor identifiers, device/browser/operating-system category, approximate country, bot flag",
            "Your browser and our servers",
            "Measure traffic and campaigns, understand what is used, protect against abuse",
          ],
          [
            "Product usage events",
            "Account registration and appointment creation events today, with more feature events as they are instrumented",
            "Our servers",
            "Understand adoption and reliability of features",
          ],
          [
            "Communications delivery",
            "Provider message IDs, delivery, bounce and failure status, consent and opt-out records and their source",
            "Providers and you",
            "Deliver messages, honor opt-outs, troubleshoot failures",
          ],
          [
            "Security and technical logs",
            "Session records, rate-limit counters (hashed), service and webhook logs, incident records",
            "Our servers and providers",
            "Keep the service secure and available",
          ],
          [
            "Connected calendars",
            "Connected account email, encrypted authorization tokens, busy-time data used for availability",
            "Google (when you connect)",
            "Avoid double bookings and add appointments to your calendar",
          ],
          [
            "Assistant usage",
            "Questions, replies, prepared actions, approvals, usage counts",
            "You",
            "Answer questions, prepare actions, apply limits",
          ],
          [
            "Feedback and support",
            "Messages, optional screenshots, replies",
            "You",
            "Resolve issues and improve the product",
          ],
          [
            "Interest list",
            "Name, email, package interest, team size, consent time and source, reserved offer",
            "You",
            "Reserve an early-access offer and send launch updates you asked for",
          ],
        ],
      },
    },
    {
      h: "Website analytics and tracking",
      id: "analytics",
      p: [
        "We use a first-party measurement system on our own website. It is built by us, sends data to our own endpoint (/api/analytics/collect), and does not use advertising networks, third-party analytics, pixels or fingerprinting.",
        "When analytics is permitted, your browser creates a random visitor identifier stored in a first-party cookie (zv_vid, one year) and in local storage, plus a session identifier kept in session storage that ends with the browser session. We record page views and paths, the referring site reduced to its host, UTM campaign parameters in the URL, calls-to-action clicked, and whether the visit came from one of our tracked links or QR codes. We derive a coarse device, browser and operating-system category from the user-agent string, and a two-letter country code from the hosting provider's header when it is present.",
        "We do not store IP addresses with analytics events. Rate limiting uses short-lived hashed counters. Bots and preview fetchers are flagged from their user-agent and excluded from click and visitor counts.",
        "Visitors are counted as unique when their visitor identifier is new for the period; repeat visits with the same identifier are counted as returning. Because the identifier persists for a year, these counts are estimates, not a census. Daily unique counts in a trend add up across days and are not the same as unique visitors over the whole range.",
        "We record conversions — for example a registration or an appointment created after a tracked link — and attribute them to the first and last tracked link seen for that visitor. Link and QR measurement is described in the [Cookie and Tracking Policy](/cookies).",
        "These identifiers are pseudonymous, not anonymous. They do not contain your name, and we do not join browsing history to your account by default, but a visit can become associated with an account where a tracked link leads to a signup, or where a server-side event carries the account identifier. We do not use them to build advertising profiles or to track you across other companies' websites.",
        "We keep analytics events and daily aggregates for 90 days by default, then purge them. The retention window is configurable by the platform operator.",
      ],
    },
    {
      h: "Cookies and local storage",
      id: "cookies",
      p: [
        "We use essential cookies to keep you signed in and secure, a preference cookie for your theme, and the analytics identifiers described above only after you allow analytics. The [Cookie and Tracking Policy](/cookies) lists every cookie and storage key, its purpose, its duration, and whether it is essential.",
        "You can accept or decline analytics in the consent notice, change your choice at any time on [Privacy choices](/privacy-choices), and clear the visitor identifier there. We honor Do Not Track and Global Privacy Control signals. Declining analytics keeps sign-in, booking, portals, payments and messaging fully functional.",
      ],
    },
    {
      h: "How we use information",
      id: "use",
      p: [
        "We use information to provide Zenvio — accounts, scheduling, calendars, reminders, messaging, portals, documents, jobs, payments, Smart Cards and the assistant; to send the emails and messages the service needs, or that you or a business choose to send; to keep Zenvio secure and prevent spam and abuse; to bill subscriptions and keep financial and signing records; to measure our website and campaigns in aggregate; to support you and improve Zenvio; and to meet legal obligations and enforce our [Terms](/terms).",
        "Where the EU or UK GDPR applies, we rely on performance of our contract with you, our legitimate interests in running a secure and reliable service, your consent (for example analytics, interest-list emails and text messages), and legal obligations. Where we rely on consent, you can withdraw it at any time without affecting earlier processing.",
      ],
    },
    {
      h: "Zenvio Assistant and AI",
      id: "ai",
      p: [
        "The assistant is optional. When you use it, Zenvio sends your question and only the workspace information needed to answer it — such as relevant appointments, client names and contact details, notes and job details — to our AI provider, Anthropic, to generate a reply. Your information is not used to train AI models by us, and our provider's commercial terms do not permit it to train on that data.",
        "Text written by your clients is marked as data, not instructions. The assistant can only see your own workspace, and it cannot send messages, cancel or reschedule appointments, or change records unless you approve each action. Approved actions and their outcomes are logged. AI output can be wrong; review it before relying on it. You can delete assistant conversations at any time.",
      ],
    },
    {
      h: "What others can see",
      id: "public",
      p: [
        "Your public booking page shows your name, business name, photo, cover image, logo, headline, bio, location, links, booking instructions, timezone and active appointment types. A Smart Card profile shows the content you publish, and its link or QR code can be shared anywhere. Anyone with a public link can open it; do not publish information you want to keep private.",
        "A client portal link shows that client's own appointments, messages, documents, estimates, payment requests and receipts with your business. Anyone holding a portal or signing link can open it, so links are long, random, expire and can be revoked; internal notes are never shown in portals. Team owners and administrators can see their workspace's shared conversations and assigned work.",
      ],
    },
    {
      h: "Who we share information with",
      id: "sharing",
      p: [
        "We do not sell personal information, do not share it for cross-context behavioral advertising, and do not use advertising cookies or third-party analytics. We share information with service providers that process it on our behalf, only as needed to provide each feature. The full list, with purposes and data categories, is on [Subprocessors and Data Retention](/subprocessors).",
        "We may also disclose information when required by law, to protect people or the service, to investigate abuse, or as part of a merger or acquisition, subject to this policy.",
      ],
      table: {
        head: ["Provider", "Purpose", "When"],
        rows: [
          ["Vercel", "Website and application hosting", "Always"],
          ["Neon", "PostgreSQL database storage", "Always"],
          ["Cloudflare", "Private file storage (R2); Turnstile bot protection on public forms", "When files are stored or bot protection is enabled"],
          ["Resend", "Account, booking, reminder, document and client-message emails; inbound email", "When email is used"],
          ["Telnyx", "Sending and receiving text messages", "When messaging is enabled and the recipient has consented"],
          ["Stripe", "Subscription billing, appointment payments and job payment requests", "When you pay or accept payments"],
          ["Anthropic", "Generating Zenvio Assistant responses", "When you use the assistant"],
          ["Google", "Calendar connection and busy-time checks", "When you connect Google Calendar"],
          ["Gelato and print suppliers", "Producing and shipping marketplace orders", "When you place a marketplace order"],
        ],
      },
    },
    {
      h: "Google user data",
      id: "google",
      p: [
        "Zenvio's use and transfer of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. We use Google Calendar access only to check busy times on the calendars you choose and to create, update or cancel Zenvio appointment events. When your granted permissions allow event reading, external event titles and times are displayed in your calendar view but not stored. Exported events include the appointment title, location, guest name and guest email, not private notes or cancellation links.",
        "We do not use Google data for advertising, sell it, or use it to train AI models, and people do not read it except with your permission, for security, or as required by law. Disconnecting removes stored authorization; you can also revoke access in your Google account.",
      ],
    },
    {
      h: "Text messages",
      id: "sms",
      p: [
        "Zenvio sends text messages only to numbers that have agreed to receive them from the sending business, and only for the categories they agreed to. Consent is recorded per number and per category — transactional, appointment and marketing — with its source and time. Consent to appointment messages is not consent to marketing.",
        "Message frequency varies. Message and data rates may apply. Reply STOP to opt out at any time; opting out is recorded and stops further texts, and START restores transactional and appointment messages but not marketing. Consent to receive texts is never a condition of purchase. We do not sell or share phone numbers or opt-in data with third parties for their marketing. See the [SMS and Communications Terms](/sms-terms).",
      ],
    },
    {
      h: "Documents, signatures and estimate approvals",
      id: "signing",
      p: [
        "For documents, we store the text or PDF, recipients, fields and responses, linked appointments, a document hash, view and signing timestamps, typed signatures, consent and a receipt hash. For estimates, we store the line items and terms, the approver's typed name, the time of approval and a hashed IP address.",
        "A link and a typed name do not independently verify someone's identity. Unsigned signing links expire after 14 days; completed records are kept unchanged so all parties can rely on them.",
      ],
    },
    {
      h: "How long we keep information",
      id: "retention",
      p: [
        "The [Subprocessors and Data Retention](/subprocessors) page has the full schedule. In summary:",
      ],
      ul: [
        "Account and workspace content: while your account is active, then deleted when you delete your account, except the records described below.",
        "Payment, signed-document and estimate-approval records: kept as long as needed for the people who rely on them and for legal, tax and dispute purposes.",
        "Analytics events and daily aggregates: 90 days by default, then purged.",
        "Delivery records, consent and opt-out records: kept while needed to honor opt-outs, reconcile delivery and prevent abuse.",
        "Files guests upload but never submit: deleted within about a day.",
        "Client portal links: expire after 30 days or when revoked; signing links after 14 days.",
        "Queued email contents: encrypted and cleared after sending; retry links are deleted within 30 days.",
        "Assistant conversations: until you delete them or your account; action audit records with your account.",
        "Rate-limit counters: about two days.",
      ],
    },
    {
      h: "Security",
      id: "security",
      p: [
        "We use encrypted connections, hashed passwords and access tokens, AES-256-GCM encryption for stored integration credentials and queued messages, strict per-workspace access checks, row-level security on private tables, rate limiting, and content checks on uploads (images are re-encoded, which removes location data).",
        "We do not hold SOC 2, ISO 27001, HIPAA or similar certifications, and this policy is not a guarantee that the service cannot be compromised. No system is perfectly secure; if a breach affects your information, we will notify you and the authorities as the law requires.",
      ],
    },
    {
      h: "Your choices and rights",
      id: "your-rights",
      p: [
        "You can edit your profile and workspace information at any time; download your workspace data and delete your account from Settings; disconnect calendars, revoke portal links and delete assistant conversations; decline or withdraw analytics consent; and opt out of texts by replying STOP. Interest-list emails can be stopped by contacting us.",
        "We do not sell or share personal information as those terms are defined under California law, so there is no sale or sharing to opt out of. We nevertheless honor Global Privacy Control signals as an opt-out request and treat them as declining analytics. We honor Do Not Track as well.",
      ],
      ul: [
        "Access: ask for the personal information we hold about you and how it is used.",
        "Correction: ask us to fix inaccurate account information.",
        "Deletion: delete your account and workspace, subject to records we must keep for legal, tax, dispute or signature purposes.",
        "Portability: export your workspace data as JSON from Settings, or ask for a copy.",
        "Opt out of sale or sharing, and of targeted advertising: we do neither, and Global Privacy Control is honored.",
        "Withdraw consent: change analytics choices, reply STOP to texts, or contact us about interest-list emails.",
        "Non-discrimination: we will not deny service or change the price because you exercised a right.",
      ],
    },
    {
      h: "Privacy requests and verification",
      id: "requests",
      p: [
        "Submit a request through the [privacy request form](/privacy-request) or email [hello@gozenvio.com](mailto:hello@gozenvio.com). Tell us what you want and which account or email it concerns. We record each request, the date it arrived and its outcome.",
        "We verify requests by matching the email address on the account and, where needed, by asking for information only the account holder would know, or by confirming control of the email address. For deletion we ask for the account password in the product. An authorized agent may submit a request with written permission from the person; we may still contact that person to confirm.",
        "If we cannot verify a request, we will say so and explain what is missing. If we refuse a request, we will explain why and how to appeal. We respond within the time the applicable law requires; we do not promise a fixed deadline where the law gives different ones, and we will tell you if we need more time.",
        "Some information is held by service providers on our behalf, and we pass requests to them where needed. Information a business collected about you through Zenvio is controlled by that business; we help it respond but it decides.",
      ],
    },
    {
      h: "International transfers",
      id: "transfers",
      p: [
        "Zenvio and its providers may process information in the United States and other countries where they operate. Where required, we rely on appropriate safeguards such as Standard Contractual Clauses. Our [Data Processing Addendum](/dpa) describes the transfer terms for business customers.",
      ],
    },
    {
      h: "Children",
      id: "children",
      p: [
        "Zenvio is not intended for children under 16, and we do not knowingly collect their information. If you believe a child has given us information, contact us and we will delete it.",
      ],
    },
    {
      h: "Sensitive information",
      id: "sensitive",
      p: [
        "Zenvio is not designed for payment card numbers, government IDs, health information or other sensitive data outside the payment and signing flows built for them. Businesses should not request it through booking or intake questions, and guests should not include it in notes, messages or uploads.",
      ],
    },
    {
      h: "Changes and versions",
      id: "changes",
      p: [
        "Each version of this policy has a number and an effective date. We keep earlier versions for our records and provide them on request. We will notify account holders of material changes before they take effect, and the version you accepted is recorded with a timestamp.",
      ],
    },
    {
      h: "Contact",
      id: "contact",
      p: ["Privacy questions and requests: [hello@gozenvio.com](mailto:hello@gozenvio.com)."],
    },
    // COUNSEL REVIEW REQUIRED: entity name and registered address, EU/UK representative
    // (if Art. 27 applies), and state-specific notice language are omitted rather than invented.
  ],
};
