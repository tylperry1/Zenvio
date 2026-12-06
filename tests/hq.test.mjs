import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

/**
 * Zenvio HQ has two kinds of guarantees worth testing without a live provider:
 * the pure organization/permission policy, and the structural invariants of the
 * routes, gateway and migration. Both are exercised here against the real
 * source, not a stub.
 */

const read = (file) => fs.readFileSync(file, "utf8");
const cache = new Map();

function load(file) {
  const filename = path.resolve(file);
  if (cache.has(filename)) return cache.get(filename).exports;
  const compiled = ts.transpileModule(read(filename), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = new Module(filename);
  cache.set(filename, mod);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const standard = mod.require.bind(mod);
  mod.require = (id) => {
    if (id.startsWith(".")) {
      const base = path.resolve(path.dirname(filename), id);
      for (const ext of [".ts", ".tsx", ".mjs"]) {
        if (fs.existsSync(base + ext)) return load(base + ext);
      }
    }
    return standard(id);
  };
  mod._compile(compiled, filename);
  return mod.exports;
}

const registry = load("src/lib/hq/registry.ts");
const policy = load("src/lib/hq/policy.ts");
const commands = load("src/lib/hq/commands.ts");
const freeModels = load("src/lib/hq/free-models.ts");
const redact = load("src/lib/hq/redact.ts");

/* ------------------------------------------------------------ organization */

test("HQ has exactly five directors, one per department", () => {
  assert.equal(registry.directors.length, 5);
  assert.equal(registry.departments.length, 5);
  assert.equal(registry.organizationIsValid(), true);
  assert.deepEqual(
    registry.directors.map((director) => director.department).sort(),
    ["finance", "legal", "marketing", "operations", "technology"],
  );
  assert.equal(
    new Set(registry.directors.map((director) => director.name)).size,
    5,
  );
  assert.match(registry.director("legal").jobDescription, /Not a licensed attorney/i);
});

test("director tool allowlists are scoped to their own department", () => {
  assert.doesNotThrow(() =>
    policy.assertAgentCanUseTool("finance", "finance_snapshot"),
  );
  assert.doesNotThrow(() =>
    policy.assertAgentCanUseTool("technology", "platform_health"),
  );
  assert.doesNotThrow(() =>
    policy.assertAgentCanUseTool("legal", "compliance_snapshot"),
  );
  assert.doesNotThrow(() =>
    policy.assertAgentCanUseTool("operations", "support_snapshot"),
  );
  assert.throws(
    () => policy.assertAgentCanUseTool("marketing", "finance_snapshot"),
    /not authorized/i,
  );
  assert.throws(
    () => policy.assertAgentCanUseTool("marketing", "compliance_snapshot"),
    /not authorized/i,
  );
  assert.throws(
    () => policy.assertAgentCanUseTool("finance", "made_up_tool"),
    /not authorized/i,
  );
});

/* ---------------------------------------------------------------- spending */

test("the AI spend ceiling is hard-coded to zero and paid usage throws", () => {
  assert.equal(policy.HQ_AI_SPEND_CEILING_MICROS, 0);
  assert.doesNotThrow(() => policy.assertNoAiSpend(0));
  assert.throws(() => policy.assertNoAiSpend(1), /Paid AI usage is blocked/i);
  assert.throws(() => policy.assertNoAiSpend(-1), /Paid AI usage is blocked/i);
});

test("paid providers and off-allowlist models are refused", () => {
  for (const provider of ["openai", "anthropic", "vertex", "azure", "mistral"])
    assert.throws(
      () => freeModels.assertFreeProvider(provider),
      /paid provider|only the configured free providers/i,
    );
  assert.doesNotThrow(() => freeModels.assertFreeProvider("gemini"));
  assert.doesNotThrow(() => freeModels.assertFreeProvider("groq"));
  assert.throws(
    () => freeModels.assertFreeModel("gemini", "gpt-4o"),
    /free allowlist/i,
  );
  assert.equal(freeModels.isFreeConfiguration(["gemini", "groq"]), true);
  assert.equal(freeModels.isFreeConfiguration(["gemini", "openai"]), false);
});

/* ---------------------------------------------------------------- security */

test("redaction removes emails, phones, cards, keys and long identifiers", () => {
  const result = redact.redactSensitive(
    "Email mara@example.com or call +1 (415) 555-0132. Card 4242 4242 4242 4242. Key sk_live_abcdefghijklmnop. Account 12345678901234.",
  );
  assert.doesNotMatch(result.text, /mara@example\.com/);
  assert.doesNotMatch(result.text, /555-0132/);
  assert.doesNotMatch(result.text, /4242 4242/);
  assert.doesNotMatch(result.text, /sk_live_/);
  assert.match(result.text, /\[email\]/);
  assert.match(result.text, /\[phone\]/);
  assert.match(result.text, /\[payment card\]/);
  assert.match(result.text, /\[secret\]/);
  assert.ok(result.count >= 5);
});

test("redaction leaves ordinary business prose intact", () => {
  const text =
    "Prepare a weekly revenue report and list three acquisition experiments for next month.";
  const result = redact.redactSensitive(text);
  assert.equal(result.text, text);
  assert.equal(result.count, 0);
});

/* ------------------------------------------------------------------ policy */

test("restricted intents are detected before any execution", () => {
  const cases = [
    ["Finance, issue a refund to the last customer.", "refund"],
    ["Technology, deploy this change to production tonight.", "deployment"],
    ["Marketing, launch a Google ads campaign with a $500 budget.", "ad_spend"],
    ["Operations, purchase a subscription to a support tool.", "purchase"],
    ["Finance, change our pricing to $29 per month.", "pricing"],
    ["Technology, rotate the production API key.", "credential"],
    ["Operations, delete the customer records table.", "destructive"],
    ["Marketing, send the campaign email to all prospects.", "external_message"],
    ["Legal, publish the updated privacy policy today.", "legal_publication"],
    ["Finance, export the customer list for analysis.", "data_export"],
    ["Technology, upgrade our hosting plan to the next tier.", "infrastructure"],
  ];
  for (const [text, key] of cases) {
    const action = policy.detectRestrictedAction(text);
    assert.ok(action, `expected a restricted action for: ${text}`);
    assert.equal(action.key, key, text);
  }
});

test("ordinary research and planning stays autonomous", () => {
  const cases = [
    "Marketing, research five competitor positioning angles and draft a content plan.",
    "Operations, review our onboarding process and list bottlenecks.",
    "Technology, review the signing workflow for missing tests.",
    "Finance, prepare a monthly financial performance report.",
    "Legal, review our privacy policy and list gaps.",
    "Legal, prepare a regulatory change briefing.",
    "Marketing, draft outreach copy for qualified prospects.",
  ];
  for (const text of cases)
    assert.equal(policy.detectRestrictedAction(text), null, text);
});

/* ---------------------------------------------------------------- commands */

test("CEO commands route to the addressed director", () => {
  assert.equal(
    commands.parseCommand("Marketing, develop a campaign to acquire 25 new customers.").department,
    "marketing",
  );
  assert.equal(
    commands.parseCommand("Technology, audit the current Zenvio platform.").department,
    "technology",
  );
  assert.equal(
    commands.parseCommand("Operations, review our customer onboarding process.").department,
    "operations",
  );
  assert.equal(
    commands.parseCommand("Finance, prepare a monthly financial performance report.").department,
    "finance",
  );
  assert.equal(
    commands.parseCommand("Draft a launch campaign for the new pricing page").department,
    "marketing",
  );
  assert.equal(
    commands.parseCommand("Legal, review our privacy policy and list compliance gaps.").department,
    "legal",
  );
  assert.equal(
    commands.parseCommand("Review the latest FTC and state privacy developments.").department,
    "legal",
  );
});

test("ambiguous commands are refused with the department options", () => {
  assert.throws(
    () => commands.parseCommand("Please make the company better."),
    /Name the department/i,
  );
  assert.throws(() => commands.parseCommand("Hi"), /Write a command/i);
});

test("questions become conversation and urgent restricted work is an approval", () => {
  const question = commands.parseCommand(
    "Technology, what is the migration status?",
  );
  assert.equal(question.intent, "question");

  const refund = commands.parseCommand(
    "Finance, urgently issue a refund to the last customer.",
  );
  assert.equal(refund.department, "finance");
  assert.equal(refund.restricted.key, "refund");
  assert.ok(refund.priority <= 2);
  assert.equal(policy.assignmentRequiresApproval(refund.restricted), true);
});

test("restricted actions never become autonomous assignments", () => {
  const assignment = commands.parseCommand(
    "Technology, deploy the new release to production.",
  );
  assert.equal(assignment.restricted.key, "deployment");
  assert.equal(policy.assignmentRequiresApproval(assignment.restricted), true);
});

test("handoff lines are parsed only for a different department", () => {
  const handoff = commands.parseHandoff(
    "Deliverable text.\n\nHANDOFF: technology — the landing page needs an engineering review.",
    "marketing",
  );
  assert.deepEqual(handoff, {
    to: "technology",
    reason: "the landing page needs an engineering review.",
  });
  assert.equal(
    commands.parseHandoff("HANDOFF: marketing — same team", "marketing"),
    null,
  );
  assert.equal(commands.parseHandoff("no handoff here", "marketing"), null);
  assert.deepEqual(
    commands.parseHandoff("Review complete.\n\nHANDOFF: legal — verify the consent wording.", "marketing"),
    { to: "legal", reason: "verify the consent wording." },
  );
});

/* ------------------------------------------------------------------ schema */

test("the HQ migration is isolated, complete and append-only where required", () => {
  const sql = read("postgres/migrations/114_hq.sql");
  for (const table of [
    "settings",
    "departments",
    "agents",
    "objectives",
    "projects",
    "tasks",
    "task_dependencies",
    "executions",
    "execution_steps",
    "messages",
    "memory",
    "documents",
    "approvals",
    "activity",
    "audit_logs",
    "provider_usage",
    "reports",
  ])
    assert.match(sql, new RegExp(`create table hq\\.${table}\\b`), table);

  assert.match(sql, /create schema if not exists hq/);
  assert.match(sql, /revoke all on all tables in schema hq from public, anon, authenticated/);
  assert.match(sql, /create unique index executions_one_active[\s\S]*where status in \('queued','running'\)/);
  assert.match(sql, /cost_micros bigint not null default 0 check \(cost_micros = 0\)/);
  assert.match(sql, /create trigger hq_audit_immutable/);
  assert.match(sql, /before update or delete on hq\.audit_logs/);
  assert.match(sql, /insert into hq\.settings\(id\) values \(true\)/);
  assert.equal(
    (sql.match(/insert into hq\.agents/g) || []).length,
    1,
    "agents must be seeded once",
  );
  for (const name of ["Mara Ellison", "Owen Reyes", "Theo Vance", "Faye Lindqvist"])
    assert.match(sql, new RegExp(name));
  assert.equal(
    (sql.match(/\('marketing','Mara|\('operations','Owen|\('technology','Theo|\('finance','Faye/g) || [])
      .length,
    4,
  );
});

test("migration 050 adds the fifth director, company brain and compliance tables", () => {
  const sql = read("postgres/migrations/115_hq_legal_company.sql");
  for (const table of [
    "decisions",
    "key_results",
    "prospects",
    "campaigns",
    "regulatory_sources",
    "regulatory_checks",
    "regulatory_updates",
    "legal_documents",
    "legal_document_revisions",
    "compliance_items",
    "compliance_risks",
    "privacy_requests",
    "vendors",
    "accessibility_reviews",
  ])
    assert.match(sql, new RegExp(`create table hq\\.${table}\\b`), table);

  assert.match(sql, /check \(slug in \('marketing','operations','technology','finance','legal'\)\)/);
  assert.match(sql, /'legal','Nadia Cross','Director of Legal & Compliance'/);
  assert.match(sql, /Not a licensed attorney/);
  assert.match(sql, /'external_message','legal_policy','data_export','infrastructure'/);
  assert.match(sql, /'approved','rejected','changes_requested','deferred'/);
  assert.match(sql, /insert into hq\.regulatory_sources/);
  assert.match(sql, /https:\/\/www\.ftc\.gov/);
  assert.match(sql, /insert into hq\.legal_documents/);
  assert.match(sql, /insert into hq\.compliance_items/);
  assert.match(sql, /insert into hq\.compliance_risks/);
  assert.match(sql, /insert into hq\.vendors/);
  assert.match(sql, /revoke all on all tables in schema hq from public, anon, authenticated/);
  assert.doesNotMatch(sql, /grant .* to (public|anon|authenticated)/i);
  assert.equal(
    (sql.match(/\('c\d\d',/g) || []).length,
    22,
    "the living checklist seeds 22 requirements",
  );
});

/* ------------------------------------------------------------------ routes */

test("HQ surfaces are gated by the verified owner and same-origin mutations", () => {
  const layout = read("src/app/hq/layout.tsx");
  assert.match(layout, /currentHqCeo/);
  assert.match(layout, /redirect\("\/admin"\)/);
  assert.match(layout, /redirect\("\/sign-in"\)/);

  const api = read("src/app/api/hq/route.ts");
  assert.ok((api.match(/await requireHqCeo\(\)/g) || []).length >= 2);
  assert.match(api, /sameOrigin\(request\)/);
  assert.match(api, /case "emergency-stop"/);
  assert.match(api, /detectRestrictedAction/);

  const worker = read("src/app/api/hq/worker/route.ts");
  assert.match(worker, /jobsAuthorized/);
  assert.match(worker, /currentHqCeo/);
  assert.match(worker, /runWorker/);
});

test("the gateway cannot fall back to a paid provider", () => {
  const gateway = read("src/lib/hq/gateway.ts");
  assert.match(gateway, /paid_ai_blocked/);
  assert.match(gateway, /HQ_PAID_AI_ENABLED/);
  assert.match(gateway, /No fallback was attempted/);
  assert.match(gateway, /costMicros: 0/);
  const hqFiles = fs
    .readdirSync("src/lib/hq")
    .map((file) => read(path.join("src/lib/hq", file)))
    .join("\n");
  assert.doesNotMatch(hqFiles, /@anthropic-ai\/sdk/);
  assert.doesNotMatch(hqFiles, /from "stripe"/);
});

test("the provider probe is CEO-gated, free-only and reports real telemetry", () => {
  const api = read("src/app/api/hq/route.ts");
  assert.match(api, /requireHqCeo\(\)/);
  assert.match(api, /case "provider-test"/);
  assert.match(api, /testProviderConnection\(provider, actor\)/);

  const gateway = read("src/lib/hq/gateway.ts");
  const probe = gateway.slice(gateway.indexOf("export async function testProviderConnection"));
  assert.match(probe, /assertFreeProvider\(provider\)/);
  assert.match(probe, /assertFreeModel\(provider, requested\)/);
  assert.match(probe, /AbortSignal\.timeout\(\d+\)/);
  assert.match(probe, /modelVersion/);
  assert.match(probe, /latencyMs/);
  assert.match(gateway, /hq\.provider\.test/);
  assert.doesNotMatch(probe, /api\.openai\.com/);
  assert.doesNotMatch(probe, /anthropic/);

  const view = read("src/components/hq/providers-view.tsx");
  assert.match(view, /Test connection/);
  assert.match(view, /action: "provider-test"/);
  assert.match(view, /latencyMs/);
});

test("every HQ navigation destination exists and is reachable", () => {
  const routes = [
    "src/app/hq/page.tsx",
    "src/app/hq/briefing/page.tsx",
    "src/app/hq/objectives/page.tsx",
    "src/app/hq/office/page.tsx",
    "src/app/hq/departments/page.tsx",
    "src/app/hq/communications/page.tsx",
    "src/app/hq/projects/page.tsx",
    "src/app/hq/tasks/page.tsx",
    "src/app/hq/sales/page.tsx",
    "src/app/hq/support/page.tsx",
    "src/app/hq/product/page.tsx",
    "src/app/hq/finance/page.tsx",
    "src/app/hq/performance/page.tsx",
    "src/app/hq/legal/page.tsx",
    "src/app/hq/knowledge/page.tsx",
    "src/app/hq/decisions/page.tsx",
    "src/app/hq/approvals/page.tsx",
    "src/app/hq/risks/page.tsx",
    "src/app/hq/audit/page.tsx",
    "src/app/hq/settings/page.tsx",
    "src/app/hq/providers/page.tsx",
    "src/app/hq/permissions/page.tsx",
    "src/app/hq/health/page.tsx",
  ];
  for (const route of routes) assert.ok(fs.existsSync(route), route);
  const shell = read("src/components/hq/hq-shell.tsx");
  for (const route of routes.filter((route) => !route.includes("approvals")))
    assert.match(shell, new RegExp(`"${route.replace("src/app", "").replace("/page.tsx", "") || "/"}"`));

  const app = read("src/components/hq/hq-app.tsx");
  for (const view of [
    "briefing",
    "objectives",
    "sales",
    "support",
    "legal",
    "risks",
    "knowledge",
    "decisions",
    "audit",
    "providers",
    "permissions",
    "health",
  ])
    assert.match(app, new RegExp(`view === "${view}"`), view);
});
