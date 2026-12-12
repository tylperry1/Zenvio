import type { LegalDocument } from "../types";

/**
 * SMS and Communications Terms, version 1.0.
 *
 * Facts verified against the implementation at the time of writing:
 * - private.contact_consents (scopes: transactional, appointment, marketing;
 *   status opted_in/opted_out; source written/verbal/keyword; evidence; country;
 *   recorded_at) in migration 037, altered by 041.
 * - src/app/api/messaging/telnyx/route.ts: STOP opts out all scopes; START
 *   restores transactional and appointment only; no HELP auto-reply.
 * - src/lib/launch/sms-outbox.ts: sends require matching scope consent; reminder
 *   body includes "Reply STOP to opt out".
 * - src/lib/sms.ts: Telnyx transport; Twilio adapter is legacy and disabled.
 * - The retired interest-list form required an explicit marketing consent checkbox.
 * - src/lib/mail.ts and transactional senders: no automated unsubscribe link.
 */
export const smsTerms: LegalDocument = {
  slug: "sms-terms",
  title: "SMS and Communications Terms",
  version: "1.0",
  effective: "December 20, 2026",
  summary:
    "How text messages and emails are sent through Zenvio, what consent is required, and how to stop receiving them.",
  blocks: [
    {
      h: "Scope",
      id: "scope",
      p: [
        "These terms apply to text messages and emails sent through Zenvio. They sit alongside our [Terms of Service](/terms), [Privacy Policy](/privacy) and [Cookie and Tracking Policy](/cookies).",
        "Two groups of people are involved: businesses that use Zenvio to contact their own clients, and people who receive those messages. Zenvio provides the sending tools and keeps the consent records; the business chooses who to message and why.",
      ],
    },
    {
      h: "Who sends messages",
      id: "who-sends",
      p: [
        "Messages to a business's clients are sent by that business through Zenvio. The business is the sender for legal purposes, and its name should be clear in the message or in the surrounding booking or appointment context.",
        "Zenvio sends account emails directly to account holders: address verification, password reset, receipts, security notices, team invitations and similar service messages. Zenvio does not send marketing text messages today.",
      ],
    },
    {
      h: "Message categories",
      id: "categories",
      ul: [
        "Transactional: messages needed to deliver something the recipient asked for, such as a booking confirmation, a document to sign, a receipt or a security notice.",
        "Appointment: reminders, confirmations, reschedules and cancellations for a booked appointment or service visit.",
        "Marketing: offers, promotions, re-engagement and announcements. Marketing is a separate category and always requires its own consent.",
      ],
    },
    {
      h: "Consent",
      id: "consent",
      p: [
        "A business may only text someone who has agreed to receive messages from that business, for the category of message being sent. Zenvio checks for a recorded consent that matches the phone number, the business and the message category. If no matching consent exists, the message is blocked.",
        "Agreeing to appointment messages is not agreement to marketing. A person can receive appointment texts and still refuse marketing texts, and the reverse is also true. Consent to receive texts is never a condition of buying anything, booking anything, or using Zenvio.",
        "Businesses must collect consent themselves, in the way the law requires for the messages they send. Zenvio provides the fields to record it; it does not obtain consent on a business's behalf.",
      ],
    },
    {
      h: "Consent records",
      id: "consent-records",
      p: [
        "Each consent record stores the phone number, the business, the category (transactional, appointment or marketing), whether the person opted in or out, how consent was given (written, verbal or by text keyword), the country, a short description of what the person agreed to, and the time it was recorded. Opt-outs also record when they were revoked.",
        "Businesses can view and add consent records for their own clients from the messaging area of their workspace. Records are scoped to the business that collected them.",
      ],
    },
    {
      h: "Opting out (STOP)",
      id: "stop",
      p: [
        "Reply STOP to any text to stop receiving texts from that business. Standard variants such as STOPALL, UNSUBSCRIBE, CANCEL, END and QUIT are treated the same way. An opt-out applies immediately to all three categories, including marketing, and is recorded with the time it was received.",
        "After opting out, the number is suppressed for that business. A business cannot text it again unless the person opts back in. Opting out of texts does not affect emails, account access, bookings already made, or messages sent through the client portal.",
      ],
    },
    {
      h: "Restarting messages (START)",
      id: "start",
      p: [
        "Reply START to restore transactional and appointment messages from that business. START deliberately does not restore marketing consent; marketing requires a fresh, separate opt-in.",
      ],
    },
    {
      h: "Help",
      id: "help",
      p: [
        "We do not currently send an automated reply to HELP. If you need help with messages from a business, contact that business directly. For help with Zenvio itself, email [hello@gozenvio.com](mailto:hello@gozenvio.com).",
        "Every appointment reminder includes a line telling the recipient to reply STOP to opt out.",
      ],
    },
    {
      h: "Sender identification and delivery",
      id: "sender",
      p: [
        "Businesses must identify themselves in their messages, either in the message body or in the appointment or booking context the recipient already has. Zenvio sends through Telnyx, a messaging provider, using a number registered for the workspace. Delivery depends on mobile carriers and can be delayed, filtered or refused; we do not guarantee delivery times.",
      ],
    },
    {
      h: "Message frequency, rates and carriers",
      id: "frequency",
      p: [
        "Message frequency varies with the appointments and activity of each business. Message and data rates may apply, according to the recipient's mobile plan. Carriers are not liable for delayed or undelivered messages.",
      ],
    },
    {
      h: "Email communications",
      id: "email",
      p: [
        "Account emails are transactional and contain no advertising. They are sent because you have an account or a booking, or because you asked for something such as a password reset.",
        "Launch and early-access updates are sent only to people who joined the interest list and ticked a separate, unchecked-by-default consent box. That consent is not bundled with account creation and is not a condition of using Zenvio.",
        "To stop receiving launch or early-access emails, email [hello@gozenvio.com](mailto:hello@gozenvio.com) and ask to be removed. We do not yet provide a one-click unsubscribe link in those emails; this page will be updated when we do.",
      ],
    },
    {
      h: "Marketing consent is separate",
      id: "marketing",
      p: [
        "Marketing consent must be given separately for texts and for emails. It is never pre-ticked, never a condition of purchase or registration, and never inferred from an appointment, a booking or a support conversation. Withdrawing marketing consent does not affect service messages about appointments or your account.",
      ],
    },
    {
      h: "Business customer responsibilities",
      id: "business-responsibilities",
      p: [
        "If you use Zenvio to message clients, you are responsible for: having a lawful basis and the consent the law requires for each category; identifying your business in messages; honoring opt-outs promptly; keeping your consent records accurate; sending only content you are allowed to send; and following telemarketing, anti-spam and consumer-protection laws that apply to you, including the Telephone Consumer Protection Act and applicable state rules.",
        "Do not upload a contact list you do not have permission to message, and do not use Zenvio to send messages to people who have opted out.",
      ],
    },
    {
      h: "Prohibited uses",
      id: "prohibited",
      ul: [
        "Sending marketing without separate marketing consent.",
        "Messaging people who opted out, or using another number or workspace to get around an opt-out.",
        "Sending unlawful, deceptive, harassing or misleading content.",
        "Impersonating another business or person.",
        "Sending messages about illegal goods or services.",
        "Buying or scraping phone numbers to message through Zenvio.",
      ],
    },
    {
      h: "Records and suppression",
      id: "records",
      p: [
        "Zenvio keeps consent records, opt-out history and message delivery records for as long as needed to honor opt-outs, resolve disputes and meet legal obligations. Opt-outs are enforced at send time, not just recorded. Deleting a workspace does not erase an opt-out that a carrier or the law requires us to keep.",
      ],
    },
    {
      h: "Changes",
      id: "changes",
      p: [
        "We will update this page and its version before changing how messaging consent or opt-outs work. If a change requires new consent, we will ask for it separately.",
      ],
    },
    {
      h: "Contact",
      id: "contact",
      p: [
        "Questions about these terms or about messages you received: [hello@gozenvio.com](mailto:hello@gozenvio.com).",
      ],
    },
  ],
};

// Software changes required (internal note, not published):
// 1. HELP auto-reply is not implemented. The inbound Telnyx handler records the
//    message but sends no response; add a compliant HELP reply (business name,
//    message types, frequency, "Reply STOP to opt out", support contact).
// 2. The interest-list emails that were sent have no one-click unsubscribe link
//    or List-Unsubscribe header; both are expected for bulk commercial email.
// 3. Consent evidence is free text; a structured record of the exact consent
//    language shown at collection would be stronger evidence.
