/**
 * Generates the review copies in docs/legal from the canonical legal modules
 * that also render the public pages. Run with `node scripts/legal-docs.mjs`.
 *
 * Review notes (what changed, open questions, owner decisions) live here rather
 * than in the published text, so the pages never contain drafting commentary.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "zenvio-legal-"));
const require = createRequire(import.meta.url);

const sources = [
  "src/lib/legal/types.ts",
  "src/lib/legal/documents/index.ts",
  "src/lib/legal/documents/terms.ts",
  "src/lib/legal/documents/privacy.ts",
  "src/lib/legal/documents/cookies.ts",
  "src/lib/legal/documents/sms.ts",
  "src/lib/legal/documents/dpa.ts",
  "src/lib/legal/documents/subprocessors.ts",
];

for (const file of sources) {
  const target = path.join(out, file.replace(/^src\/lib\/legal\//, "").replace(/\.ts$/, ".js"));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    fileName: file,
  });
  fs.writeFileSync(target, outputText);
}

const { LEGAL_DOCUMENTS } = require(path.join(out, "documents/index.js"));

const FILES = {
  terms: "ZENVIO_UPDATED_TERMS_OF_SERVICE.md",
  privacy: "ZENVIO_UPDATED_PRIVACY_POLICY.md",
  cookies: "ZENVIO_COOKIE_AND_TRACKING_POLICY.md",
  "sms-terms": "ZENVIO_SMS_AND_COMMUNICATIONS_TERMS.md",
  dpa: "ZENVIO_DATA_PROCESSING_AGREEMENT.md",
  subprocessors: "ZENVIO_SUBPROCESSORS_AND_DATA_RETENTION.md",
};

const REVIEW = {
  terms: {
    changed:
      "New version 2.0. Added public pages, Smart Cards, tracked links and QR terms; first-party analytics disclosure; a full pricing table with renewal, cancellation, refund, failed-payment, coupon and tax terms; separate messaging consent language; versioned acceptance. Retained the existing dispute, liability and indemnity structure.",
    questions:
      "Governing law, venue and any arbitration/class-action clause are intentionally omitted — the entity, state of formation and preferred dispute posture are unknown. Consumer cancellation rights that cannot be waived vary by state.",
    owner: "Confirm the contracting entity name and state; choose a dispute-resolution posture; confirm seat pricing for partial annual terms.",
    software: "None outstanding beyond versioned acceptance, which is implemented.",
  },
  privacy: {
    changed:
      "New version 2.0. Adds a category table with sources and purposes; a dedicated first-party analytics section (visitor/session ids, UTM, link and QR measurement, device/browser, coarse country, bot filtering, 90-day retention, pseudonymous-not-anonymous language); cookie choices; the real subprocessor list; per-scope SMS consent; a rights section with GPC/DNT and appeal; the privacy-request workflow.",
    questions:
      "Whether GDPR/UK GDPR applies depends on targeting and establishment facts not in the repository. EU/UK representative and transfer mechanism need counsel confirmation. State-law thresholds (CCPA revenue thresholds, other comprehensive laws) must be checked against actual figures.",
    owner: "Confirm entity, address, whether EU/UK users are targeted, and the identity of the privacy contact.",
    software: "None outstanding; consent gating, GPC/DNT detection, deletion and export are implemented.",
  },
  cookies: {
    changed:
      "New document. Describes every cookie and storage key actually used, separates essential from consent-based measurement, documents GPC/DNT, and states that declining keeps the product working.",
    questions:
      "Whether a prior-consent banner is required for the strictly necessary session cookie (it is not, under EU rules) and whether the link-redirect measurement needs a separate legal basis are questions for counsel.",
    owner: "Confirm the retention period for analytics (currently 90 days, configurable) and whether a banner is required for the markets served.",
    software:
      "The public consent notice, the privacy choices page and GPC/DNT handling are implemented. The /l/{slug} redirect still sets a visitor cookie server-side for visitors who have not answered the banner; treat that measurement as disclosed rather than consented.",
  },
  "sms-terms": {
    changed:
      "New document. Separates transactional, appointment and marketing consent; documents per-scope records, STOP/START behaviour, and the actual consent-blocking behaviour in the send path.",
    questions:
      "TCPA consent language and record-keeping expectations vary by message type and state; counsel should confirm the exact consent script and whether verbal consent evidence is sufficient. Carrier registration (10DLC) requirements are not addressed.",
    owner: "Approve the consent script used when a business collects a number; confirm carrier registration status before enabling messaging broadly.",
    software:
      "HELP is not auto-replied: the terms direct people to the business or hello@gozenvio.com. An automated HELP response is a recommended software change. Consent evidence is currently free text, not a stored copy of the exact notice shown.",
  },
  dpa: {
    changed:
      "New document. Sets out controller/processor roles, CCPA service-provider limits, processing details, the security measures actually implemented, subprocessors, assistance, incidents, transfers and deletion.",
    questions:
      "Governing law and venue are omitted pending counsel. Whether a signed DPA is required by enterprise customers, and whether SCCs must be executed for EU/UK transfers, are open questions.",
    owner: "Decide whether the DPA is accepted by click-through or countersigned; supply entity details and a notice address.",
    software: "No execution flow exists yet; acceptance is documented as available on request.",
  },
  subprocessors: {
    changed:
      "New document. Lists the nine providers actually used, separates inactive integrations, and publishes the retention schedule.",
    questions:
      "Provider data-location commitments and whether any provider processes data outside the United States should be confirmed in each provider's current terms.",
    owner: "Confirm the provider list before each material change and set a review cadence.",
    software: "No automation: the list is maintained in code and must be updated when a provider changes.",
  },
};

function mdEscape(value) {
  return String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
}

function toMarkdown(doc) {
  const review = REVIEW[doc.slug] ?? {};
  const lines = [
    `# ${doc.title}`,
    "",
    `**Version:** ${doc.version}  `,
    `**Effective date (recommended):** ${doc.effective}  `,
    `**Published at:** /${doc.slug}  `,
    `**Scope:** ${doc.summary}`,
    "",
    "> Review copy generated from the published source (`src/lib/legal/documents`). The page and this file cannot drift.",
    "",
    "## Review notes (not published)",
    "",
    `**What changed:** ${review.changed ?? ""}`,
    "",
    `**Outstanding legal questions:** ${review.questions ?? ""}`,
    "",
    `**Required owner decisions:** ${review.owner ?? ""}`,
    "",
    `**Required software changes:** ${review.software ?? ""}`,
    "",
    "---",
    "",
  ];
  for (const block of doc.blocks) {
    if (block.h) lines.push(`## ${block.h}`, "");
    for (const paragraph of block.p ?? []) lines.push(paragraph, "");
    for (const item of block.ul ?? []) lines.push(`- ${item}`);
    if (block.ul?.length) lines.push("");
    if (block.table) {
      lines.push(`| ${block.table.head.map(mdEscape).join(" | ")} |`);
      lines.push(`| ${block.table.head.map(() => "---").join(" | ")} |`);
      for (const row of block.table.rows) lines.push(`| ${row.map(mdEscape).join(" | ")} |`);
      lines.push("");
    }
  }
  return lines.join("\n");
}

const dir = path.join(root, "docs/legal");
fs.mkdirSync(dir, { recursive: true });
for (const doc of LEGAL_DOCUMENTS) {
  const file = FILES[doc.slug];
  if (!file) throw new Error(`No review file mapped for ${doc.slug}`);
  fs.writeFileSync(path.join(dir, file), toMarkdown(doc));
  console.log(`wrote docs/legal/${file}`);
}
