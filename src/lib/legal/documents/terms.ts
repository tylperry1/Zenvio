import type { LegalDocument } from "../types";

export const termsOfService: LegalDocument = {
  slug: "terms",
  title: "Terms of Service",
  version: "2.0",
  effective: "December 20, 2026",
  summary:
    "The agreement between you and Zenvio: what the service does, what you are responsible for, how plans are billed, and how public pages, links, messages and analytics work.",
  blocks: [
    {
      h: "Agreement and scope",
      id: "agreement",
      p: [
        "These Terms of Service govern your use of Zenvio's website and services. By creating an account, or by using Zenvio, you agree to these terms and to our [Privacy Policy](/privacy) and [Cookie and Tracking Policy](/cookies).",
        "If you use Zenvio for a business, you accept these terms for that business and confirm you may bind it. Guests and clients who only book, request service, message, sign or approve through a link agree to the sections that apply to that use, including [SMS and Communications Terms](/sms-terms) for text messages.",
        "Business customers who process other people's personal information through Zenvio should also review our [Data Processing Addendum](/dpa), which describes Zenvio's role as a processor.",
      ],
    },
    {
      h: "Accounts",
      id: "accounts",
      p: [
        "You must be at least 18 and able to form a binding contract. Keep your credentials, booking management links, portal links, signing links and Smart Card links secure, and tell us about any unauthorized use. You are responsible for activity in your account and for the people you invite to your team.",
        "We may require email verification, apply rate limits, or suspend accounts that are compromised, abandoned, or used in ways that put other people at risk.",
      ],
    },
    {
      h: "What Zenvio is, and is not",
      id: "role",
      p: [
        "Zenvio is software that helps businesses schedule appointments, communicate with clients, keep records, send documents and estimates, share public profiles, measure their marketing links, and request payments. Zenvio is not a party to any service, estimate, agreement or payment between a business and its clients, and does not provide, supervise or guarantee those services.",
        "Businesses are solely responsible for their services and pricing; their licenses, permits, registrations, insurance and bonding; the content and enforceability of their estimates, contracts and work authorizations; taxes; refunds and cancellation policies; and compliance with consumer-protection and contractor laws, including required notices or cancellation rights. Nothing in Zenvio is legal, tax, financial or professional advice.",
      ],
    },
    {
      h: "Business responsibilities and customer data",
      id: "business-data",
      p: [
        "A business decides what client information it collects, why, and how long it keeps it. For that information Zenvio acts as a processor on the business's instructions; for account administration, billing, security and platform analytics Zenvio acts for itself. The [Privacy Policy](/privacy) explains the split and the [Data Processing Addendum](/dpa) sets out the processing terms.",
        "Businesses must have a lawful basis to collect and use their clients' information, provide any notices their clients are entitled to, honor their clients' requests, and not use Zenvio to collect information they are not allowed to collect. Clients of a business should contact that business first about their information; we help businesses respond.",
      ],
    },
    {
      h: "Acceptable use",
      id: "acceptable-use",
      p: ["You agree not to use Zenvio to:"],
      ul: [
        "send spam, or emails or texts to people who have not agreed to receive them;",
        "harass, deceive or harm anyone, or collect information you are not allowed to collect;",
        "upload unlawful, infringing or malicious content;",
        "request payment card numbers, government IDs or health information through notes, intake questions or messages;",
        "publish a Smart Card, booking page or link that impersonates another person or business, or that misrepresents your affiliation;",
        "create links or QR codes that redirect to malware, phishing pages, or content that breaks these terms;",
        "interfere with, probe, scrape or overload the service, or get around usage limits, consent requirements or security; or",
        "break any law, including privacy, anti-spam, telemarketing and consumer-protection laws.",
      ],
    },
    {
      h: "Public pages, Smart Cards, links and QR codes",
      id: "public",
      p: [
        "Booking pages, request forms, client portals, Smart Card profiles and shared links are reachable by anyone who has the link. A business controls what its public profile and pages show: name, business name, photo, logo, headline, bio, location, links, booking instructions, timezone, active appointment types and any content it publishes. Businesses are responsible for the accuracy of that content and for having the rights to publish it.",
        "Smart Cards and public pages can encode destinations in QR codes and NFC tags. Keep the destinations current: if you change a destination, previously printed codes and tags will follow the new destination. Do not point a card or code at a page you do not control or at content you would not want printed permanently.",
        "Zenvio may create its own tracked links and QR codes for campaigns. Those links redirect visitors to a destination and record the interaction as described in the [Cookie and Tracking Policy](/cookies). They are not endorsements of the destination.",
        "Zenvio does not verify every business, destination or piece of published content, and does not endorse any business by hosting its page. We may remove or disable pages, links or codes that break these terms, and we may block destinations that are unsafe or unlawful.",
      ],
    },
    {
      h: "Analytics and measurement",
      id: "analytics",
      p: [
        "Zenvio measures activity on its own website and on its campaign links using first-party identifiers, and provides platform operators with aggregate reports about traffic, referrers, campaigns, devices, approximate country, link clicks, QR interactions and product usage. These reports are used to operate, secure and improve Zenvio.",
        "The measurement is described in the [Cookie and Tracking Policy](/cookies), including the identifiers used, how long they last, and how to decline. Declining analytics does not limit scheduling, booking, portals, payments or messaging. Analytics reports are not a substitute for the business's own records, and no measurement is guaranteed to be complete: bots are filtered, blocked requests are not counted, and reports may contain gaps.",
      ],
    },
    {
      h: "Email, text messages and client communications",
      id: "messaging",
      p: [
        "You are responsible for the messages you send through Zenvio and for having a lawful basis and the consent the law requires. Commercial emails must follow applicable laws such as CAN-SPAM. Text messages may only be sent to people who have given the consent the law requires for the kind of message you send, including under the Telephone Consumer Protection Act and applicable state rules.",
        "Zenvio records consent per phone number and per message category, blocks sends that lack recorded consent for that category, and honors STOP and similar opt-out replies immediately. Consent to appointment reminders is not consent to marketing messages. Message and data rates may apply to recipients. See the [SMS and Communications Terms](/sms-terms) for the full rules.",
      ],
    },
    {
      h: "Zenvio Assistant",
      id: "ai",
      p: [
        "The assistant uses artificial intelligence to answer questions and prepare actions. Its output may be inaccurate, incomplete or out of date, and it is not legal, tax, financial or professional advice. The assistant only prepares actions; you decide whether to approve them, and you are responsible for what you approve and send.",
        "Do not rely on the assistant for decisions with legal or financial consequences without checking. We may apply usage limits, suspend the assistant for misuse, or change its capabilities. You may not use the assistant to generate unlawful content or to try to access another workspace.",
      ],
    },
    {
      h: "Electronic signatures and estimate approvals",
      id: "signatures",
      p: [
        "Zenvio lets people sign documents and approve estimates electronically. By signing or approving, a person agrees to do business electronically and that their typed name is their electronic signature, intended to have the same effect as a handwritten signature to the extent the law allows, including under the U.S. ESIGN Act and UETA. A signer may ask the sending business for a paper copy or to withdraw consent to electronic records before signing.",
        "Some documents cannot be signed electronically under applicable law; the sending business is responsible for choosing an appropriate method. Zenvio records signing events but does not independently verify a signer's identity and is not responsible for the contents or enforceability of any document.",
      ],
    },
    {
      h: "Plans, billing and renewal",
      id: "billing",
      p: [
        "Free accounts do not require payment. Paid plans are billed in advance through Stripe on a recurring monthly or annual basis and renew automatically until cancelled. The prices below are in U.S. dollars, exclude applicable taxes unless stated, and are the published prices as of the effective date of these terms.",
      ],
      table: {
        head: ["Plan", "Monthly", "Annual (billed once a year)", "Included seats"],
        rows: [
          ["Starter", "$9.99", "$95.88", "1"],
          ["Professional", "$19.99", "$191.88", "1"],
          ["Team", "$34.99", "$335.88", "3"],
          ["Additional Team seat", "$5.00", "$48.00", "adds 1"],
        ],
      },
    },
    {
      h: "Renewal, cancellation and refunds",
      id: "cancellation",
      p: [
        "Subscriptions renew automatically at the end of each billing period at the price shown in your account. You can turn off renewal from Plan and billing at any time. Cancellation takes effect at the end of the current billing period; you keep access until then, and fees already paid are not refunded except where required by law.",
        "We will give notice before changing the price of an existing subscription, and any change applies from your next renewal after the notice period. Promotional prices, discounts and coupons apply only for the period and conditions shown when they are offered, are limited to the account that received them, have no cash value, and may be withdrawn for new subscriptions at any time. Taxes are calculated at checkout based on the billing details you provide.",
        "If a payment fails, we may retry it and may limit paid features after a grace period while the account is past due. We do not delete your workspace immediately for a failed payment. Usage-based charges, such as additional document envelopes, are disclosed in the product before they apply.",
      ],
    },
    {
      h: "Payments between businesses and clients",
      id: "payments",
      p: [
        "Appointment payments, deposits and job payment requests are processed by Stripe through the business's own Stripe account and are subject to the [Stripe Connected Account Agreement](https://stripe.com/legal/connect-account) and Stripe's other terms. Zenvio does not hold funds and is not responsible for refunds, chargebacks or disputes between a business and its clients. Stripe's processing fees, and any platform fee shown in the product, are separate. Requesting a payment never charges a client until they choose to pay.",
      ],
    },
    {
      h: "Your content",
      id: "content",
      p: [
        "You own the information and files you submit. You give Zenvio permission to host, process, transmit and display them only as needed to provide and secure the service, including sending them to the providers listed in the [Subprocessors and Data Retention](/subprocessors) page. You confirm you have the rights and permissions needed for what you upload and for the personal information you collect from clients. Keep your own copies of important records. You can export your data from Settings.",
      ],
    },
    {
      h: "Third-party services",
      id: "third-parties",
      p: [
        "Calendar, payment, email, messaging and AI features rely on third-party services, which have their own terms. We are not responsible for third-party services, and features that depend on them may change or stop if those services change. Some features are marked unavailable, limited or coming soon; we do not promise any feature will be released.",
      ],
    },
    {
      h: "Disclaimers",
      id: "disclaimer",
      p: [
        "ZENVIO IS PROVIDED \u201cAS IS\u201d AND \u201cAS AVAILABLE.\u201d TO THE FULLEST EXTENT PERMITTED BY LAW, WE DISCLAIM ALL WARRANTIES, EXPRESS OR IMPLIED, INCLUDING MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NON-INFRINGEMENT, AND WE DO NOT WARRANT THAT THE SERVICE, REMINDERS, MESSAGES, CALENDAR SYNC, ANALYTICS REPORTS OR AI OUTPUT WILL BE UNINTERRUPTED, TIMELY, ACCURATE OR ERROR-FREE.",
      ],
    },
    {
      h: "Limitation of liability",
      id: "liability",
      p: [
        "TO THE FULLEST EXTENT PERMITTED BY LAW, ZENVIO WILL NOT BE LIABLE FOR INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL OR PUNITIVE DAMAGES, OR FOR LOST PROFITS, REVENUE, DATA OR GOODWILL, AND OUR TOTAL LIABILITY FOR ANY CLAIM IS LIMITED TO THE GREATER OF THE AMOUNT YOU PAID ZENVIO IN THE 12 MONTHS BEFORE THE CLAIM OR US $100. Some jurisdictions do not allow these limits, so they may not apply to you. Nothing in these terms limits rights you have under mandatory consumer-protection law.",
      ],
    },
    {
      h: "Indemnity",
      id: "indemnity",
      p: [
        "If you use Zenvio for a business, you will defend and indemnify Zenvio against claims arising from your services, your estimates, contracts and payments with clients, your messages, the content you publish or link to, or your breach of these terms or the law.",
      ],
    },
    {
      h: "Suspension and termination",
      id: "termination",
      p: [
        "You can stop using Zenvio and delete your account at any time from Settings. We may suspend or end access if you breach these terms, create risk for others, or if required by law, and we will give notice where reasonable. Sections that by their nature should survive, including content, payments, disclaimers, liability and indemnity, survive termination.",
        "After cancellation or deletion, paid features stop at the end of the period you paid for, and data is handled as described in the [Privacy Policy](/privacy) and [Subprocessors and Data Retention](/subprocessors). Records needed for legal, tax, dispute or signature purposes may be kept longer.",
      ],
    },
    {
      h: "Changes and versions",
      id: "changes",
      p: [
        "We may update these terms. Each version has a number and an effective date, and we keep previous versions available on request. We will give account holders notice of material changes before they take effect. Continuing to use Zenvio after the effective date means you accept the updated terms; if you do not agree, stop using the service and cancel before the effective date.",
        "The version you accepted when you created your account, and later versions you accept, are recorded with a timestamp. A material change is never applied silently to an earlier acceptance.",
      ],
    },
    {
      h: "Contact",
      id: "contact",
      p: [
        "Questions, notices and legal requests: [hello@gozenvio.com](mailto:hello@gozenvio.com). Privacy requests can also be submitted through our [privacy request form](/privacy-request).",
      ],
    },
    // COUNSEL REVIEW REQUIRED: governing law, venue, arbitration/class-action terms,
    // notice address and any consumer-specific cancellation rights are intentionally
    // omitted until qualified U.S. counsel confirms the entity, state of formation and
    // preferred dispute-resolution posture. Do not publish a jurisdiction guess.
  ],
};
