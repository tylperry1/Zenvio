/**
 * Maps a product path to the Help Center category that explains it. Used for
 * "suggested for you" on the homepage and to prefill a support request, so
 * contextual help points at the right shelf without tracking where people go.
 */
const RULES: Array<[RegExp, string]> = [
  [/^\/(app\/)?(billing|subscription|plan|invoices?|checkout)/i, "billing-subscriptions"],
  [/^\/(app\/)?(availability|scheduling|calendar)/i, "scheduling-availability"],
  [/^\/(app\/)?(booking|event-types?|services?)/i, "booking-pages"],
  [/^\/(app\/)?(smart|identity|nfc|profile-studio)/i, "smart-cards"],
  [/^\/(app\/)?(clients?|contacts?|crm|portal)/i, "contacts-crm"],
  [/^\/(app\/)?(team|members?|seats?)/i, "teams-collaboration"],
  [/^\/(app\/)?(settings|account|security|data)/i, "account-profile"],
  [/^\/(app\/)?(inbox|messages?|notifications?|documents?|envelopes?)/i, "notifications-messaging"],
  [/^\/(app\/)?(integrations?|connections?|marketplace|analytics|assistant)/i, "integrations"],
  [/^\/(admin|help\/troubleshooting)/i, "troubleshooting"],
];

/** Category slug for a product path, or "" when there is no obvious match. */
export function helpCategoryForPath(path: unknown): string {
  if (typeof path !== "string") return "";
  const clean = path.split("?")[0].split("#")[0].slice(0, 200);
  if (!clean.startsWith("/")) return "";
  for (const [pattern, category] of RULES) if (pattern.test(clean)) return category;
  return "";
}

/** A safe relative path to attach to a support request. */
export function safeSourcePath(value: unknown): string {
  if (typeof value !== "string") return "";
  const clean = value.split("?")[0].split("#")[0].slice(0, 300);
  return /^\/[A-Za-z0-9/_-]*$/.test(clean) ? clean : "";
}

export function formatUpdated(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}
