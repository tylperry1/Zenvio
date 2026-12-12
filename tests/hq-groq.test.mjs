import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

/**
 * Groq behaviour proven against a mocked provider.
 *
 * The database, the audit sink and the key resolver are replaced with in-memory
 * doubles; the real gateway, model registry and policy code run unchanged. Every
 * provider status below is produced by the mock, so the assertions describe what
 * the app does with a 401, a 403, a 404, a 429, a 500 and a timeout.
 */

const read = (file) => fs.readFileSync(file, "utf8");

/* --------------------------------------------------------------- fake state */

const state = {
  key: "gsk_test_key",
  models: new Map(),
  usage: { requests: 0, until: null, inputTokens: 0, outputTokens: 0, failures: 0 },
  audits: [],
};

function reset() {
  state.key = "gsk_test_key";
  state.models.clear();
  state.usage = { requests: 0, until: null, inputTokens: 0, outputTokens: 0, failures: 0 };
  state.audits = [];
}

const modelRow = (provider, model) =>
  state.models.get(`${provider}:${model}`) || null;

async function query(sql, params = []) {
  const text = String(sql).replace(/\s+/g, " ").trim();

  if (text === "begin" || text === "commit" || text === "rollback")
    return { rows: [] };

  if (text.startsWith("select workforce_status"))
    return {
      rows: [
        {
          workforce_status: "active",
          emergency_stop: false,
          ai_enabled: true,
          provider_primary: "groq",
          provider_secondary: null,
          model_primary: "openai/gpt-oss-120b",
          model_secondary: null,
          daily_request_limit: 100,
          daily_token_limit: 1000000,
          per_task_token_limit: 2000,
          worker_batch_size: 3,
          last_worker_at: null,
          last_worker_error: null,
          updated_at: new Date(),
        },
      ],
    };

  if (text.startsWith("insert into hq.provider_usage")) {
    state.usage.requests += 1;
    return {
      rows: [{ requests: state.usage.requests, quota_limited_until: state.usage.until }],
    };
  }

  if (text.startsWith("update hq.provider_usage")) {
    if (text.includes("input_tokens = input_tokens +")) {
      state.usage.inputTokens += Number(params[2] || 0);
      state.usage.outputTokens += Number(params[3] || 0);
    } else if (text.includes("failures = failures + 1")) {
      state.usage.failures += 1;
    } else if (text.includes("quota_limited_until = $3")) {
      state.usage.until = params[2];
    }
    return { rows: [] };
  }

  if (text.startsWith("select model from hq.provider_models"))
    return {
      rows: [...state.models.values()]
        .filter((row) => row.provider === params[0] && row.status === "available")
        .map((row) => ({ model: row.model })),
    };

  if (text.startsWith("select provider, model, status"))
    return {
      rows: [...state.models.values()]
        .filter((row) => !params[0] || row.provider === params[0])
        .map((row) => ({ ...row })),
    };

  if (text.startsWith("insert into hq.provider_models")) {
    const [provider, model, status, contextWindow, ownedBy] = params;
    state.models.set(`${provider}:${model}`, {
      provider,
      model,
      status,
      context_window: contextWindow,
      owned_by: ownedBy,
      checked_at: new Date(),
    });
    return { rows: [] };
  }

  if (text.startsWith("update hq.provider_models")) {
    const [provider, kept = []] = params;
    for (const row of state.models.values())
      if (row.provider === provider && !kept.includes(row.model))
        row.status = "unavailable";
    return { rows: [] };
  }

  if (text.startsWith("insert into hq.audit_logs")) {
    // Some callers pass the action as a parameter, others inline it as a literal.
    const literal = /'(hq\.[a-z_.]+)'/i.exec(text);
    state.audits.push({
      action: literal ? literal[1] : params[1],
      target: params[2],
      detail: params[3],
    });
    return { rows: [] };
  }

  return { rows: [] };
}

const pool = {
  query,
  connect: async () => ({
    query,
    release: () => {},
  }),
};

/* ------------------------------------------------------------- module loader */

const fakes = new Map([
  [
    path.resolve("src/lib/db.ts"),
    { getPool: () => pool },
  ],
  [
    path.resolve("src/lib/hq/keys.ts"),
    {
      providerKey: async (provider) => (provider === "groq" ? state.key : ""),
      providerConfigured: async (provider) => Boolean(provider === "groq" && state.key),
    },
  ],
  [
    path.resolve("src/lib/hq/records.ts"),
    {
      recordAudit: async (actor, action, target, detail = {}) => {
        state.audits.push({ actor, action, target, detail });
      },
      recordActivity: async () => {},
    },
  ],
]);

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
      for (const ext of [".ts", ".tsx", ".mjs"])
        if (fakes.has(base + ext)) return fakes.get(base + ext);
      for (const ext of [".ts", ".tsx", ".mjs"])
        if (fs.existsSync(base + ext)) return load(base + ext);
    }
    return standard(id);
  };
  mod._compile(compiled, filename);
  return mod.exports;
}

// Activation reads the stored catalog unless a database is declared absent.
process.env.DATABASE_URL = "postgres://hq-tests.invalid/zenvio";
delete process.env.HQ_SKIP_MODEL_DISCOVERY;
delete process.env.HQ_PAID_AI_ENABLED;

const models = load("src/lib/hq/models.ts");
const gateway = load("src/lib/hq/gateway.ts");

/* ------------------------------------------------------------------ helpers */

const json = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(body),
  json: async () => body,
});

const errorBody = (status, message = `mock ${status}`) => ({
  error: { message },
});

const timedOut = () => {
  const error = new Error("The operation timed out.");
  error.name = "TimeoutError";
  return error;
};

const captured = () => {
  let error = null;
  return (promise) => promise.then(() => null, (cause) => (error = cause));
};

/* ------------------------------------------------------- model list statuses */

test("the Groq model list maps each provider status to its own code", async () => {
  const cases = [
    [401, "invalid_auth", /rejected the API key \(HTTP 401\)/],
    [403, "forbidden", /refused access/i],
    [404, "model_unavailable", /not available from Groq/i],
    [429, "rate_limited", /rate limited/i],
    [500, "provider_outage", /unavailable right now \(HTTP 500\)/],
    [503, "provider_outage", /unavailable right now \(HTTP 503\)/],
  ];
  for (const [status, code, pattern] of cases) {
    reset();
    globalThis.fetch = async () => json(status, errorBody(status));
    const error = await models.refreshProviderModels("groq", "ceo@example.com").then(
      () => null,
      (cause) => cause,
    );
    assert.ok(error, `expected a failure for HTTP ${status}`);
    assert.equal(error.code, code, `code for HTTP ${status}`);
    assert.equal(error.status, status === 429 ? 429 : 502, `status for HTTP ${status}`);
    assert.match(error.message, pattern, `message for HTTP ${status}`);
    // A wrong key is never claimed for a model or outage problem.
    if (status !== 401) assert.doesNotMatch(error.message, /rejected the API key/i);
    assert.equal(state.models.size, 0, "a failed list stores nothing");
  }
});

test("a Groq model list timeout is reported as a timeout", async () => {
  reset();
  globalThis.fetch = async () => {
    throw timedOut();
  };
  const error = await models.refreshProviderModels("groq", "ceo@example.com").then(
    () => null,
    (cause) => cause,
  );
  assert.equal(error.code, "timeout");
  assert.equal(error.status, 502);
  assert.match(error.message, /timed out after 15s/);
  assert.doesNotMatch(error.message, /API key/i);
});

test("the model list refuses to run without a Groq key", async () => {
  reset();
  state.key = "";
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return json(200, { data: [] });
  };
  const error = await models.refreshProviderModels("groq", "ceo@example.com").then(
    () => null,
    (cause) => cause,
  );
  assert.equal(error.code, "not_configured");
  assert.equal(error.status, 400);
  assert.match(error.message, /Admin → Connections/);
  assert.equal(called, false, "no request is sent without a key");
});

/* --------------------------------------------- stored availability + activation */

test("a successful list stores availability and activation follows it", async () => {
  reset();
  globalThis.fetch = async () =>
    json(200, {
      data: [
        { id: "openai/gpt-oss-120b", active: true, context_window: 131072, owned_by: "openai" },
        { id: "openai/gpt-oss-20b", active: true, context_window: 131072, owned_by: "openai" },
        { id: "qwen/qwen3-32b", active: false, context_window: 120000, owned_by: "qwen" },
      ],
    });

  const result = await models.refreshProviderModels("groq", "ceo@example.com");
  assert.equal(result.count, 2);
  assert.equal(modelRow("groq", "openai/gpt-oss-120b").status, "available");
  assert.equal(modelRow("groq", "openai/gpt-oss-20b").status, "available");
  assert.equal(modelRow("groq", "qwen/qwen3-32b").status, "unavailable");
  assert.equal(modelRow("groq", "openai/gpt-oss-120b").context_window, 131072);
  assert.ok(
    state.audits.some((entry) => entry.action === "hq.provider.models.refresh"),
    "the refresh is audited",
  );

  // A model Groq confirms can be activated.
  await models.assertActivatableModel("groq", "openai/gpt-oss-120b");

  // A listed model that is not active cannot be activated.
  await assert.rejects(
    models.assertActivatableModel("groq", "qwen/qwen3-32b"),
    (error) =>
      error.status === 400 &&
      /not confirmed available on Groq/.test(error.message),
  );

  // A model that Groq never listed cannot be activated.
  await assert.rejects(
    models.assertActivatableModel("groq", "made-up/model-1"),
    /not in the Groq catalog/,
  );

  // A retired identifier is refused with the replacement named.
  await assert.rejects(
    models.assertActivatableModel("groq", "llama-3.3-70b-versatile"),
    /retired by Groq on 16 August 2026\. Use openai\/gpt-oss-120b\./,
  );

  // A model that disappears from a later list becomes unavailable.
  globalThis.fetch = async () =>
    json(200, {
      data: [
        { id: "openai/gpt-oss-120b", active: true, context_window: 131072, owned_by: "openai" },
      ],
    });
  await models.refreshProviderModels("groq", "ceo@example.com");
  assert.equal(modelRow("groq", "openai/gpt-oss-20b").status, "unavailable");
  await assert.rejects(
    models.assertActivatableModel("groq", "openai/gpt-oss-20b"),
    /not confirmed available on Groq/,
  );
});

/* -------------------------------------------------------- chat probe statuses */

test("one chat probe call reports every provider status correctly", async () => {
  const cases = [
    {
      status: 401,
      kind: "invalid_auth",
      reason: "not_configured",
      pattern: /rejected the API key \(HTTP 401\)/,
      remediation: /Replace the key/,
    },
    {
      status: 403,
      kind: "forbidden",
      reason: "not_configured",
      pattern: /refused access to “openai\/gpt-oss-120b” \(HTTP 403\)/,
      remediation: /permissions/,
    },
    {
      status: 404,
      kind: "model_unavailable",
      reason: "not_configured",
      pattern: /not available from Groq \(HTTP 404\)/,
      remediation: /Fetch the model list/,
    },
    {
      status: 500,
      kind: "provider_outage",
      reason: "provider_error",
      pattern: /unavailable right now \(HTTP 500\)/,
      remediation: /unless it persists/,
    },
  ];

  for (const expected of cases) {
    reset();
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return json(expected.status, errorBody(expected.status));
    };
    const result = await gateway.testProviderConnection(
      "groq",
      "ceo@example.com",
      "openai/gpt-oss-120b",
    );
    assert.equal(result.ok, false, expected.status);
    assert.equal(result.kind, expected.kind, `kind for HTTP ${expected.status}`);
    assert.equal(result.reason, expected.reason, `reason for HTTP ${expected.status}`);
    assert.match(result.error, expected.pattern, `message for HTTP ${expected.status}`);
    assert.match(result.remediation, expected.remediation, `remediation for ${expected.status}`);
    assert.equal(result.requestedModel, "openai/gpt-oss-120b");
    assert.equal(typeof result.latencyMs, "number");
    assert.equal(calls, 1, "the probe sends exactly one request");
    if (expected.status !== 401)
      assert.doesNotMatch(result.error, /rejected the API key/i);
  }
});

test("a chat 429 sets a cooldown and reports the retry time", async () => {
  reset();
  globalThis.fetch = async () => json(429, errorBody(429));
  const result = await gateway.testProviderConnection(
    "groq",
    "ceo@example.com",
    "openai/gpt-oss-120b",
  );
  assert.equal(result.ok, false);
  assert.equal(result.kind, "rate_limited");
  assert.equal(result.reason, "rate_limited");
  assert.ok(result.retryAt, "a retry time is returned");
  assert.ok(state.usage.until, "the cooldown is stored on the usage row");
  assert.match(result.error, /rate limited/i);
});

test("a chat timeout is a timeout, not a bad key", async () => {
  reset();
  globalThis.fetch = async () => {
    throw timedOut();
  };
  const result = await gateway.testProviderConnection(
    "groq",
    "ceo@example.com",
    "openai/gpt-oss-120b",
  );
  assert.equal(result.ok, false);
  assert.equal(result.kind, "timeout");
  assert.equal(result.reason, "provider_error");
  assert.match(result.error, /timed out after 20s/);
  assert.doesNotMatch(result.error, /API key/i);
  assert.equal(state.usage.failures, 1, "the failure is metered");
});

test("a chat 200 reports the served model, latency and tokens", async () => {
  reset();
  let body = null;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    assert.match(init.headers.Authorization, /^Bearer gsk_/);
    body = JSON.parse(init.body);
    return json(200, {
      model: "openai/gpt-oss-120b-2026",
      choices: [{ message: { content: "ready" } }],
      usage: { prompt_tokens: 18, completion_tokens: 3 },
    });
  };
  const result = await gateway.testProviderConnection(
    "groq",
    "ceo@example.com",
    "openai/gpt-oss-120b",
  );
  assert.equal(result.ok, true);
  assert.equal(result.requestedModel, "openai/gpt-oss-120b");
  assert.equal(result.model, "openai/gpt-oss-120b-2026");
  assert.equal(result.output, "ready");
  assert.equal(result.kind, null);
  assert.equal(result.error, null);
  assert.ok(result.latencyMs >= 0);
  assert.equal(state.usage.inputTokens, 18);
  assert.equal(state.usage.outputTokens, 3);
  // The Groq body uses max_completion_tokens and reasoning settings, not max_tokens.
  assert.equal(body.model, "openai/gpt-oss-120b");
  assert.equal(body.max_completion_tokens, 64);
  assert.equal(body.max_tokens, undefined);
  assert.equal(body.reasoning_effort, "low");
  assert.equal(body.temperature, undefined);
  assert.ok(
    state.audits.some((entry) => entry.action === "hq.provider.test"),
    "the probe is audited",
  );
});

/* ------------------------------------------------- worker generation behaviour */

test("a missing model switches once to an approved model and logs it", async () => {
  reset();
  const used = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    used.push(body.model);
    if (body.model === "openai/gpt-oss-120b")
      return json(404, {
        error: {
          message: "The model `openai/gpt-oss-120b` does not exist or you do not have access to it.",
        },
      });
    return json(200, {
      model: body.model,
      choices: [{ message: { content: "Delivered." } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
  };

  const outcome = await gateway.generateText({ system: "You are a director.", prompt: "Plan." });
  assert.equal(outcome.ok, true);
  assert.deepEqual(used, ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
  assert.equal(outcome.model, "openai/gpt-oss-20b");
  assert.equal(outcome.text, "Delivered.");
  assert.equal(outcome.costMicros, 0);
  const fallback = state.audits.find((entry) => entry.action === "hq.provider.fallback");
  assert.ok(fallback, "the switch is audited");
  assert.match(JSON.stringify(fallback.detail), /openai\/gpt-oss-20b/);
  assert.match(JSON.stringify(fallback.detail), /model_unavailable/);
});

test("a rate limit queues the work instead of switching models", async () => {
  reset();
  const used = [];
  globalThis.fetch = async (url, init) => {
    used.push(JSON.parse(init.body).model);
    return json(429, errorBody(429));
  };
  const outcome = await gateway.generateText({ system: "s", prompt: "p" });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.reason, "rate_limited");
  assert.equal(used.length, 1, "no fallback and no retry");
  assert.ok(outcome.retryAt);
  assert.equal(
    state.audits.some((entry) => entry.action === "hq.provider.fallback"),
    false,
  );
});

test("an auth failure stops immediately with a clear message", async () => {
  reset();
  const used = [];
  globalThis.fetch = async (url, init) => {
    used.push(JSON.parse(init.body).model);
    return json(401, errorBody(401));
  };
  const outcome = await gateway.generateText({ system: "s", prompt: "p" });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.reason, "not_configured");
  assert.match(outcome.message, /rejected the API key \(HTTP 401\)/);
  assert.equal(used.length, 1, "no retry and no switch");
});

test("a provider outage is retried once, then reported without a loop", async () => {
  reset();
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return json(503, errorBody(503));
  };
  const outcome = await gateway.generateText({ system: "s", prompt: "p" });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.kind, "provider_outage");
  assert.equal(outcome.reason, "provider_error");
  assert.match(outcome.message, /HTTP 503/);
  assert.equal(calls, 2, "one safe retry, then stop");
  assert.equal(state.usage.failures, 2);
});

test("an empty completion is a provider error, not success", async () => {
  reset();
  globalThis.fetch = async () =>
    json(200, {
      model: "openai/gpt-oss-120b",
      choices: [{ message: { content: "" } }],
      usage: { prompt_tokens: 10, completion_tokens: 0 },
    });
  const outcome = await gateway.generateText({ system: "s", prompt: "p" });
  assert.equal(outcome.ok, false);
  assert.match(outcome.message, /empty response/);
});
