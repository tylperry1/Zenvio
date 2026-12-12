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
const providerModels = load("src/lib/hq/provider-models.ts");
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
  assert.match(gateway, /reasonForKind/);
  assert.doesNotMatch(gateway, /api\.openai\.com/);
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
  assert.match(api, /testProviderConnection\(provider, actor, model\)/);

  const gateway = read("src/lib/hq/gateway.ts");
  const probe = gateway.slice(gateway.indexOf("export async function testProviderConnection"));
  assert.match(probe, /assertFreeProvider\(provider\)/);
  assert.match(probe, /isApprovedModel\(provider, requested\)/);
  assert.match(probe, /AbortSignal\.timeout\(\d+\)/);
  assert.match(probe, /modelVersion/);
  assert.match(probe, /latencyMs/);
  assert.match(gateway, /hq\.provider\.test/);
  assert.doesNotMatch(probe, /api\.openai\.com/);
  assert.doesNotMatch(probe, /anthropic/);

  const view = read("src/components/hq/providers-view.tsx");
  // Exactly one test control: the per-model button in the catalog.
  assert.doesNotMatch(view, /Test connection/);
  assert.equal((view.match(/"Testing…" : "Test"/g) || []).length, 1);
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

/* ------------------------------------------------- on-demand conversations */

test("every director has suggested requests and a role-specific remit", () => {
  for (const director of registry.directors) {
    assert.ok((director.suggestions || []).length >= 3, director.department);
    for (const suggestion of director.suggestions)
      assert.ok(suggestion.trim().length > 12, suggestion);
    assert.equal(
      registry.suggestionsFor(director.department).length,
      director.suggestions.length,
    );
  }
  const all = registry.directors.flatMap((director) => director.suggestions);
  assert.equal(new Set(all).size, all.length, "suggestions are not shared across directors");
  assert.match(
    registry.suggestionsFor("finance").join(" "),
    /revenue|expense|budget|subscription/i,
  );
  assert.match(registry.suggestionsFor("technology").join(" "), /bug|release|platform/i);
});

test("a CEO request becomes one durable, idempotent conversation request", () => {
  const sql = read("postgres/migrations/118_hq_conversation_requests.sql");
  assert.match(sql, /alter table hq\.tasks add column if not exists request_id/);
  assert.match(sql, /alter table hq\.messages add column if not exists request_id/);
  assert.match(sql, /create unique index if not exists tasks_request_id_unique/);
  assert.match(sql, /create unique index if not exists messages_request_id_unique/);

  const conversation = read("src/lib/hq/conversation.ts");
  // A reply is only reported as completed when a real agent message exists.
  assert.match(conversation, /from_role = 'agent'/);
  assert.match(conversation, /latestReply/);
  assert.match(conversation, /statusMap/);
  // Restricted requests never execute: they wait for the owner.
  assert.match(conversation, /detectRestrictedAction\(body\)/);
  assert.match(conversation, /requiresApproval: Boolean\(restricted\)/);
  assert.match(conversation, /if \(!created\.requiresApproval\) await runTaskNow/);
  // The call is recorded and the duplicate path returns the stored result.
  assert.match(conversation, /hq\.conversation\.request/);
  assert.match(conversation, /duplicate: true/);
  assert.match(conversation, /on conflict \(thread_key, request_id\) do nothing/);
  // A company-wide request is answered from recorded data only.
  assert.match(conversation, /export async function companyBriefing/);
  assert.match(conversation, /This summary is read from recorded HQ data/);

  const runtime = read("src/lib/hq/runtime.ts");
  assert.match(runtime, /export async function runTaskNow/);
  assert.match(runtime, /e\.task_id = \$2/);
  assert.match(runtime, /emergency_stop\)[\s\S]{0,80}runTaskNow|runTaskNow[\s\S]{0,400}emergency_stop/);

  const api = read("src/app/api/hq/route.ts");
  assert.match(api, /case "ask-director"/);
  assert.match(api, /askDirector\(\{ department: slug, body: text, actor, requestId \}\)/);
  assert.match(api, /isCompanyRequest\(text\)/);
  assert.match(api, /awaitResult === true \? await runTaskNow/);
});

test("the director panel sends, waits and shows the persisted thread", () => {
  const view = read("src/components/hq/department-workspace.tsx");
  assert.match(view, /id="direct-line"/);
  assert.match(view, /action: "ask-director"/);
  assert.match(view, /requestId/);
  assert.match(view, /suggestionsFor\(agent\.department\)/);
  assert.match(view, /is working on your request/);
  assert.match(view, /Reply pending/);
  assert.match(view, /messages\.map/);
  assert.match(view, /HqMarkdown source=\{message\.body\}/);
  assert.match(view, /Current work/);
  assert.match(view, /Recently completed/);
  assert.match(view, /schedulePoll/);

  const office = read("src/components/hq/office-view.tsx");
  assert.match(office, /#direct-line/);

  const command = read("src/components/hq/command-center.tsx");
  assert.match(command, /awaitResult: true/);
  assert.match(command, /conversationSummary/);
  assert.match(command, /hq-outcome-report/);
  assert.match(command, /waiting for free AI capacity/);
});

/* --------------------------------------------------------- Groq model policy */

test("Groq defaults to a current model and refuses retired identifiers", () => {
  assert.equal(providerModels.GROQ_DEFAULT_MODEL, "openai/gpt-oss-120b");
  assert.equal(providerModels.defaultModelFor("groq"), "openai/gpt-oss-120b");
  assert.equal(freeModels.freeModels("groq")[0], "openai/gpt-oss-120b");
  assert.ok(providerModels.isRetiredModel("llama-3.3-70b-versatile"));
  assert.throws(
    () => freeModels.assertFreeModel("groq", "llama-3.3-70b-versatile"),
    /retired by Groq on 16 August 2026/,
  );
  assert.throws(
    () => freeModels.assertFreeModel("groq", "llama-3.1-8b-instant"),
    /retired/i,
  );
  assert.doesNotThrow(() => freeModels.assertFreeModel("groq", "openai/gpt-oss-120b"));
  assert.doesNotThrow(() => freeModels.assertFreeModel("groq", "openai/gpt-oss-20b"));
  // A stale environment variable cannot revive a retired model.
  assert.equal(
    freeModels.freeModels("groq", { HQ_GROQ_FREE_MODELS: "llama-3.3-70b-versatile" })[0],
    "openai/gpt-oss-120b",
  );
});

test("provider failures are classified instead of blamed on the API key", () => {
  const classify = providerModels.classifyProviderFailure;
  assert.equal(classify(401), "invalid_auth");
  assert.equal(classify(403), "forbidden");
  assert.equal(classify(404), "model_unavailable");
  assert.equal(
    classify(
      400,
      '{"error":{"message":"The model `llama-3.3-70b-versatile` does not exist or you do not have access to it"}}',
    ),
    "model_unavailable",
  );
  assert.equal(classify(400, '{"error":{"message":"temperature is not supported"}}'), "bad_request");
  assert.equal(classify(429), "rate_limited");
  assert.equal(classify(500), "provider_outage");
  assert.equal(classify(502), "provider_outage");
  assert.equal(classify(503), "provider_outage");

  const missing = providerModels.providerFailureMessage("model_unavailable", {
    provider: "groq",
    model: "llama-3.3-70b-versatile",
    status: 404,
  });
  assert.match(missing, /not available/i);
  assert.doesNotMatch(missing, /api key/i);

  const auth = providerModels.providerFailureMessage("invalid_auth", { provider: "groq" });
  assert.match(auth, /rejected the API key \(HTTP 401\)/i);

  const outage = providerModels.providerFailureMessage("provider_outage", {
    provider: "groq",
    status: 503,
  });
  assert.doesNotMatch(outage, /api key/i);
  assert.match(outage, /queued/i);

  const timeout = providerModels.providerFailureMessage("timeout", {
    provider: "groq",
    timeoutMs: 20000,
  });
  assert.match(timeout, /timed out after 20s/i);

  assert.equal(providerModels.isRetryableFailure("provider_outage"), true);
  assert.equal(providerModels.isRetryableFailure("timeout"), true);
  assert.equal(providerModels.isRetryableFailure("network"), true);
  assert.equal(providerModels.isRetryableFailure("model_unavailable"), false);
  assert.equal(providerModels.isRetryableFailure("invalid_auth"), false);
  assert.equal(providerModels.isRetryableFailure("rate_limited"), false);
  assert.match(providerModels.providerRemediation("model_unavailable"), /Fetch the model list/i);
});

test("the Groq request body fits the selected model family", () => {
  const reasoning = providerModels.groqChatBody({
    model: "openai/gpt-oss-120b",
    system: "system",
    prompt: "prompt",
    maxTokens: 64,
  });
  assert.equal(reasoning.max_completion_tokens, 64);
  assert.equal(reasoning.max_tokens, undefined);
  assert.equal(reasoning.reasoning_effort, "low");
  assert.equal(reasoning.temperature, undefined);
  assert.deepEqual(reasoning.messages[1], { role: "user", content: "prompt" });

  const plain = providerModels.groqChatBody({
    model: "qwen/qwen3-32b",
    system: "system",
    prompt: "prompt",
    maxTokens: 128,
  });
  assert.equal(plain.max_completion_tokens, 128);
  assert.equal(plain.temperature, 0.4);
  assert.equal(plain.reasoning_effort, undefined);
});

test("no retired Groq identifier survives in the application source", () => {
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return /\.(ts|tsx|mjs|js)$/.test(entry.name) ? [full] : [];
    });
  // The retired list itself is the only place these identifiers may appear.
  const definitions = path.join("src", "lib", "hq", "provider-models.ts");
  for (const file of walk("src")) {
    if (path.normalize(file) === path.normalize(definitions)) continue;
    const text = read(file);
    assert.doesNotMatch(text, /llama-3\.3-70b-versatile/, file);
    assert.doesNotMatch(text, /llama-3\.1-8b-instant/, file);
    assert.doesNotMatch(text, /mixtral-8x7b/, file);
  }
  assert.match(read(definitions), /llama-3\.3-70b-versatile/);
  // Model identifiers live in exactly one module.
  for (const file of walk("src"))
    if (!["provider-models.ts", "free-models.ts"].includes(path.basename(file)))
      assert.doesNotMatch(read(file), /"openai\/gpt-oss-120b"/, file);
});

test("migration 116 stores the model catalog and moves settings off the retired model", () => {
  const sql = read("postgres/migrations/117_hq_provider_models.sql");
  assert.match(sql, /create table if not exists hq\.provider_models/);
  assert.match(sql, /primary key \(provider, model\)/);
  assert.match(sql, /check \(status in \('available','unverified','unavailable','retired'\)\)/);
  assert.match(sql, /revoke all on hq\.provider_models from public, anon, authenticated/);
  assert.doesNotMatch(sql, /grant .* to (public|anon|authenticated)/i);
  assert.match(sql, /update hq\.settings[\s\S]*openai\/gpt-oss-120b/);
  assert.match(sql, /llama-3\.3-70b-versatile/);
  assert.match(sql, /on conflict \(provider, model\) do nothing/);
  assert.match(sql, /insert into hq\.audit_logs/);
});

test("model management is admin-gated, discovery-backed and bounded", () => {
  const api = read("src/app/api/hq/route.ts");
  assert.match(api, /case "models-refresh"/);
  assert.match(api, /case "model-activate"/);
  assert.match(api, /refreshProviderModels\(provider, actor\)/);
  assert.match(api, /listProviderModels\(\)/);
  assert.ok((api.match(/await requireHqCeo\(\)/g) || []).length >= 2);

  const models = read("src/lib/hq/models.ts");
  assert.match(models, /https:\/\/api\.groq\.com\/openai\/v1\/models/);
  assert.match(models, /Authorization: `Bearer \$\{key\}`/);
  assert.match(models, /AbortSignal\.timeout\(15000\)/);
  assert.match(models, /assertActivatableModel/);
  assert.match(models, /status = 'available'/);
  assert.match(models, /recordModelFallback/);
  assert.match(models, /hq\.provider\.fallback/);
  assert.doesNotMatch(models, /console\.(log|error|warn)/);
  assert.doesNotMatch(models, /\$\{key\}.*console/);

  const config = read("src/lib/hq/config.ts");
  assert.match(config, /await assertActivatableModel\(next\.provider_primary/);
  assert.match(config, /await assertActivatableModel\(next\.provider_secondary/);

  const gateway = read("src/lib/hq/gateway.ts");
  assert.match(gateway, /outcome\.kind !== "model_unavailable"/);
  assert.match(gateway, /recordModelFallback/);
  assert.match(gateway, /MAX_ATTEMPTS = 3/);
  assert.match(gateway, /isApprovedModel/);
  assert.doesNotMatch(gateway, /console\.(log|error|warn)/);

  const view = read("src/components/hq/providers-view.tsx");
  assert.match(view, /Fetch Groq models/);
  assert.match(view, /action: "models-refresh"/);
  assert.match(view, /action: "model-activate"/);
  assert.match(view, /Retired/);
});
