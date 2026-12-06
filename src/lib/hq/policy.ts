/**
 * HQ permission policy — enforced on the server, never only in the interface.
 *
 * The AI workforce has no spending authority and no path to production,
 * billing, customer records or credentials. Restricted intents are converted
 * into approval requests that a human CEO must decide; approving one records a
 * decision, it never performs the external transaction.
 */
import type { DepartmentSlug } from "./registry";
import { director, isToolForDepartment } from "./registry";

export class HqPolicyError extends Error {
  constructor(
    message: string,
    public status = 403,
    public code = "hq_policy",
  ) {
    super(message);
  }
}

export type RestrictedActionKey =
  | "purchase"
  | "ad_spend"
  | "refund"
  | "transfer"
  | "deployment"
  | "billing"
  | "pricing"
  | "credential"
  | "destructive"
  | "contract"
  | "external_message"
  | "legal_publication"
  | "data_export"
  | "infrastructure";

export type RestrictedAction = {
  key: RestrictedActionKey;
  approvalKind:
    | "spend"
    | "refund"
    | "deployment"
    | "billing"
    | "pricing"
    | "credential"
    | "destructive"
    | "contract"
    | "external_message"
    | "legal_policy"
    | "data_export"
    | "infrastructure";
  label: string;
  evidence: string;
};

const restrictedPatterns: {
  key: RestrictedActionKey;
  approvalKind: RestrictedAction["approvalKind"];
  label: string;
  patterns: RegExp[];
}[] = [
  {
    key: "ad_spend",
    approvalKind: "spend",
    label: "Paid advertising",
    patterns: [
      /\b(run|launch|start|increase|boost|fund)\b[^.!?]{0,40}\b(ads?|advertising|campaign spend|google ads|meta ads|linkedin ads)\b/i,
      /\b(pay[- ]per[- ]click|ppc|sponsored)\b/i,
      /\b(budget|spend)\b[^.!?]{0,30}\b(ads?|advertising)\b/i,
    ],
  },
  {
    key: "purchase",
    approvalKind: "spend",
    label: "Purchase or subscription",
    patterns: [
      /\b(purchase|buy|subscribe to|sign up for|upgrade to|order)\b[^.!?]{0,40}\b(plan|subscription|tool|software|service|license|domain|credits?|api|server|hardware)\b/i,
      /\bbuy\b[^.!?]{0,30}\b(domain|credits?|licenses?)\b/i,
    ],
  },
  {
    key: "refund",
    approvalKind: "refund",
    label: "Customer refund",
    patterns: [/\b(refund|reverse (a )?charge|chargeback|compensate)\b/i],
  },
  {
    key: "transfer",
    approvalKind: "billing",
    label: "Money movement",
    patterns: [
      /\b(transfer|payout|wire|withdraw|send)\b[^.!?]{0,30}\b(funds?|money|payment|balance)\b/i,
      /\b(pay (a |the )?invoice|issue (a )?payment)\b/i,
    ],
  },
  {
    key: "deployment",
    approvalKind: "deployment",
    label: "Production deployment",
    patterns: [
      /\b(deploy|ship to production|release to production|go live|push to prod)\b/i,
      /\b(merge|apply)\b[^.!?]{0,30}\b(production|prod)\b/i,
    ],
  },
  {
    key: "infrastructure",
    approvalKind: "infrastructure",
    label: "Infrastructure or production settings change",
    patterns: [
      /\b(upgrade|change|resize|scale|migrate)\b[^.!?]{0,40}\b(hosting|infrastructure|database plan|server plan|vercel plan|neon plan|cloudflare plan)\b/i,
    ],
  },
  {
    key: "billing",
    approvalKind: "billing",
    label: "Billing configuration change",
    patterns: [
      /\b(change|update|edit|modify|disable|enable)\b[^.!?]{0,40}\b(billing|stripe (config|settings|webhook)|payment method|invoice settings?)\b/i,
      /\b(cancel|downgrade|upgrade)\b[^.!?]{0,30}\b(subscription|plan)\b/i,
    ],
  },
  {
    key: "pricing",
    approvalKind: "pricing",
    label: "Pricing or entitlement change",
    patterns: [
      /\b(change|set|raise|lower|update)\b[^.!?]{0,30}\b(pricing|price|prices|entitlements?|plan limits?)\b/i,
    ],
  },
  {
    key: "credential",
    approvalKind: "credential",
    label: "Credential or access change",
    patterns: [
      /\b(rotate|change|reset|revoke|create|delete)\b[^.!?]{0,30}\b(api keys?|credentials?|secrets?|tokens?|passwords?|admin access)\b/i,
    ],
  },
  {
    key: "destructive",
    approvalKind: "destructive",
    label: "Destructive data operation",
    patterns: [
      /\b(delete|drop|truncate|purge|wipe|reset)\b[^.!?]{0,30}\b(database|table|records?|customers?|accounts?|data|production)\b/i,
    ],
  },
  {
    key: "contract",
    approvalKind: "contract",
    label: "Contractual commitment",
    patterns: [
      /\b(sign|accept|enter into|commit to)\b[^.!?]{0,30}\b(contract|agreement|terms|msa|sla|partnership)\b/i,
    ],
  },
  {
    key: "external_message",
    approvalKind: "external_message",
    label: "External communication",
    patterns: [
      /\b(send|publish|post|blast|deliver|broadcast)\b[^.!?]{0,40}\b(email|e-mail|sms|text message|newsletter|campaign|social post|linkedin|twitter|x post|facebook|instagram|press release|outreach)\b/i,
      /\b(email|message|contact)\b[^.!?]{0,30}\b(all|every|our)?\s*(prospects?|customers?|leads?|subscribers?)\b/i,
    ],
  },
  {
    key: "legal_publication",
    approvalKind: "legal_policy",
    label: "Legal policy publication",
    patterns: [
      /\b(publish|activate|replace|update|change|finalize)\b[^.!?]{0,40}\b(terms of service|privacy policy|cookie policy|dpa|data processing agreement|acceptable use|refund policy|legal (document|policy)|compliance policy)\b/i,
    ],
  },
  {
    key: "data_export",
    approvalKind: "data_export",
    label: "Sensitive data export",
    patterns: [
      /\b(export|download|extract|share)\b[^.!?]{0,40}\b(customer data|customer list|personal data|pii|user records?|email list|contact list)\b/i,
    ],
  },
];

/** Detect a restricted intent in CEO or agent text. Deterministic and ordered. */
export function detectRestrictedAction(text: string): RestrictedAction | null {
  const value = String(text || "");
  for (const entry of restrictedPatterns) {
    for (const pattern of entry.patterns) {
      const match = value.match(pattern);
      if (match) {
        return {
          key: entry.key,
          approvalKind: entry.approvalKind,
          label: entry.label,
          evidence: match[0].slice(0, 160),
        };
      }
    }
  }
  return null;
}

export function approvalKindFor(action: RestrictedActionKey) {
  return (
    restrictedPatterns.find((entry) => entry.key === action)?.approvalKind || "other"
  );
}

/** HQ’s AI spend ceiling is a constant, not a setting, and it is zero. */
export const HQ_AI_SPEND_CEILING_MICROS = 0;

export function assertNoAiSpend(costMicros: number): void {
  if (!Number.isSafeInteger(costMicros) || costMicros !== 0)
    throw new HqPolicyError(
      "Paid AI usage is blocked. Zenvio HQ operates at a $0 AI budget.",
      403,
      "paid_ai_blocked",
    );
}

/** Throws unless the tool is part of this director’s allowlist. */
export function assertAgentCanUseTool(slug: DepartmentSlug, tool: string): void {
  if (!isToolForDepartment(tool, slug))
    throw new HqPolicyError(
      `${director(slug).name} is not authorized to use the “${tool}” tool.`,
      403,
      "tool_not_allowed",
    );
}

/**
 * A restricted assignment may be *planned* by a director, but the outcome is an
 * approval request. The runtime checks this before any execution.
 */
export function assignmentRequiresApproval(action: RestrictedAction | null) {
  return action !== null;
}

/** Warp-proof approvals: HQ records the decision and performs nothing external. */
export function approvalExecutionNote(kind: string): string {
  return `Approval of a ${kind} request records the CEO’s decision in the audit log. Zenvio HQ does not perform the external transaction, deployment or billing change itself.`;
}

export const ceoOnlyCapabilities = [
  "Approve spend, refunds, transfers, pricing and billing changes",
  "Approve production deployments and destructive operations",
  "Approve external communications and paid advertising",
  "Approve publication of legal policies and terms",
  "Approve sensitive data exports",
  "Rotate credentials or grant admin access",
  "Pause or resume the workforce, a department or a director",
  "Change AI provider configuration and quota limits",
  "Correct company memory",
] as const;

export function isRestrictedApprovalKind(value: unknown): boolean {
  return (
    typeof value === "string" &&
    [
      "spend",
      "refund",
      "deployment",
      "billing",
      "pricing",
      "credential",
      "destructive",
      "contract",
      "external_message",
      "legal_policy",
      "data_export",
      "infrastructure",
    ].includes(value)
  );
}
