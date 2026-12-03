import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import ts from "typescript";

// Loads a TypeScript module and resolves its local .ts imports, so pure security
// helpers can be tested without a build step or a database.
function load(relative, mocks = {}, seen = new Map()) {
  const filename = path.resolve(relative);
  if (seen.has(filename)) return seen.get(filename).exports;
  const loaded = new Module(filename);
  seen.set(filename, loaded);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const original = loaded.require.bind(loaded);
  loaded.require = (id) => {
    if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id];
    if (id.startsWith("./") || id.startsWith("../")) {
      const base = path.resolve(path.dirname(filename), id);
      const target = fs.existsSync(base) ? base : base + ".ts";
      if (target.endsWith(".ts") && fs.existsSync(target)) return load(target, mocks, seen);
    }
    return original(id);
  };
  loaded._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );
  return loaded.exports;
}

test("strict CSP carries a nonce, forbids inline script and hashes the theme boot", () => {
  const csp = load("src/lib/csp.ts");
  const { themeBootScript } = load("src/lib/theme.ts");
  const hash = createHash("sha256").update(themeBootScript).digest("base64");
  const nonce = "A".repeat(24);
  const policy = csp.strictCsp(nonce);
  const script = policy.split("; ").find((part) => part.startsWith("script-src"));
  assert.ok(script, "policy has a script-src directive");
  assert.ok(script.includes(`'nonce-${nonce}'`), "script-src carries the request nonce");
  assert.ok(!script.includes("'unsafe-inline'"), "strict policy does not allow inline script");
  assert.ok(script.includes(`'sha256-${hash}'`), "theme boot is allowed by its exact hash");
  assert.ok(policy.includes("object-src 'none'"));
  assert.ok(policy.includes("frame-ancestors 'none'"));
});

test("public CSP keeps inline script only for prerendered pages", () => {
  const csp = load("src/lib/csp.ts");
  const policy = csp.publicCsp();
  const script = policy.split("; ").find((part) => part.startsWith("script-src"));
  assert.ok(script.includes("'unsafe-inline'"));
  assert.ok(!script.includes("nonce-"));
  assert.ok(policy.includes("object-src 'none'"));
});

test("CSP rejects a nonce that could break out of the directive", () => {
  const csp = load("src/lib/csp.ts");
  assert.throws(() => csp.strictCsp("bad nonce"));
  assert.throws(() => csp.strictCsp("'unsafe-inline'"));
  assert.throws(() => csp.strictCsp(""));
});

test("new support agents default to inbox and reply only", () => {
  const { defaultSupportCapabilities } = load("src/lib/support-options.ts");
  assert.deepEqual(defaultSupportCapabilities, ["inbox", "reply"]);
  assert.ok(!defaultSupportCapabilities.includes("customer_contact"));
  assert.ok(!defaultSupportCapabilities.includes("customer_account"));
  assert.ok(!defaultSupportCapabilities.includes("subscription_view"));
});

function throttleHarness() {
  const counts = new Map();
  const db = {
    getPool: () => ({
      query: async (_sql, params) => ({
        rows: params.map((key) => {
          const count = (counts.get(key) || 0) + 1;
          counts.set(key, count);
          return { key, count };
        }),
      }),
    }),
  };
  const module = load("src/lib/auth-rate-limit.ts", { "./db": db });
  return { allow: module.allowAuthAttempt, counts };
}

test("one caller's IP cannot exhaust a victim's email budget", async () => {
  const { allow } = throttleHarness();
  for (let attempt = 0; attempt < 10; attempt++)
    assert.equal(await allow("sign-in", "victim@example.com", "203.0.113.9"), true);
  assert.equal(await allow("sign-in", "victim@example.com", "203.0.113.9"), false);
  // The victim signing in from their own network is unaffected.
  assert.equal(await allow("sign-in", "victim@example.com", "198.51.100.7"), true);
});

test("one source cannot enumerate addresses across many emails", async () => {
  const { allow } = throttleHarness();
  for (let i = 0; i < 30; i++)
    assert.equal(await allow("sign-in", `user${i}@example.com`, "203.0.113.9"), true);
  assert.equal(await allow("sign-in", "another@example.com", "203.0.113.9"), false);
  assert.equal(await allow("sign-in", "another@example.com", "198.51.100.7"), true);
});

test("throttle keys are hashes, never the submitted address", async () => {
  const { allow, counts } = throttleHarness();
  await allow("sign-in", "Victim@Example.com", "203.0.113.9");
  assert.ok(counts.size > 0);
  assert.ok([...counts.keys()].every((key) => /^[a-f0-9]{64}$/.test(key)));
});
