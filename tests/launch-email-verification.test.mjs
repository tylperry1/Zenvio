import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import Module from "node:module";
import path from "node:path";
import ts from "typescript";

const read = (file) => fs.readFileSync(file, "utf8");

function load(file, overrides = {}) {
  const filename = path.resolve(file),
    m = new Module(filename);
  m.filename = filename;
  m.paths = Module._nodeModulePaths(path.dirname(filename));
  const require = m.require.bind(m);
  m.require = (id) => (Object.hasOwn(overrides, id) ? overrides[id] : require(id));
  m._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );
  return m.exports;
}

test("auth configuration derives verification enforcement from mailReady()", () => {
  const auth = read("src/lib/auth.ts");
  // Enforcement is derived from mailReady(), never a second environment read.
  // The only exception is the loopback-guarded isolated fixture bypass.
  assert.match(auth, /createAuth\(\(await mailReady\(\)\) && !fixtureAuthBypass\(\)\)/);
  assert.match(auth, /requireEmailVerification: emailVerificationRequired/);
  assert.doesNotMatch(auth, /process\.env\.RESEND_API_KEY/);
  assert.doesNotMatch(auth, /process\.env\.AUTH_EMAIL_FROM/);
  // Links expire and are single-use (Better Auth consumes the token on use).
  assert.match(auth, /expiresIn: 60 \* 60 \* 24/);
  // A missing provider is a hard failure, never a silent skip.
  assert.match(
    auth,
    /if \(!\(await mailReady\(\)\)\)\s*\n\s*throw new Error\("Email delivery is not configured\."\);/,
  );
});

test("public signup cannot create an account it cannot verify", () => {
  const route = read("src/app/api/auth/route.ts");
  // Production fails closed; only the loopback-guarded fixture mode opts out.
  assert.match(route, /if \(!await mailReady\(\) && !fixtureMailStub\(\)\)/);
  assert.match(route, /new workspaces can’t be created yet/);
  // Sign-in surfaces verification instead of pretending the password is wrong.
  assert.match(route, /data\.code === "EMAIL_NOT_VERIFIED"/);
  assert.match(route, /needsVerification: true/);
  // Recovery for a lost or failed verification message, rate limited.
  assert.match(route, /\["sign-up", "sign-in", "recover", "verify-resend"\]/);
  assert.match(route, /input\.action === "verify-resend"/);
  assert.match(route, /sendVerificationEmail/);
});

test("saving a sender in Admin drops the cached auth instance", () => {
  const operations = read("src/app/api/admin/operations/route.ts");
  assert.match(
    operations,
    /savedKey === "RESEND_API_KEY" \|\| savedKey === "AUTH_EMAIL_FROM"/,
  );
  assert.match(operations, /resetAuth\(\)/);
});

test("account mail is only reported as sent after the provider confirms a message id", async () => {
  const previous = process.env.BILLING_VALIDATED;
  delete process.env.BILLING_VALIDATED;
  const diagnostics = load("src/lib/resend-diagnostics.ts", {
    "./db": { getPool: () => ({ query: async () => ({ rows: [] }) }) },
    "./platform-settings": { integrationValue: async () => "" },
  });
  const mail = load("src/lib/mail.ts", {
    "./platform-settings": {
      integrationValue: async (name) =>
        name === "RESEND_API_KEY" ? "re_fixture" : "Zenvio <mail@example.com>",
    },
    "./db": {
      getPool: () => ({
        connect: async () => {
          throw new Error("usage tracking is disabled in this fixture");
        },
      }),
    },
    "./transactional-email": { transactionalEmail: () => "<html></html>" },
    "./resend-diagnostics": diagnostics,
  });
  const realFetch = globalThis.fetch;
  try {
    // HTTP 200 without a message id is not proof of delivery.
    globalThis.fetch = async () => new Response(JSON.stringify({}), { status: 200 });
    await assert.rejects(
      () => mail.sendAccountMail("person@example.com", "Subject", "https://gozenvio.com/verify"),
      /could not be confirmed/i,
    );

    // A confirmed message id resolves.
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: "msg_fixture" }), { status: 200 });
    await mail.sendAccountMail("person@example.com", "Subject", "https://gozenvio.com/verify");

    // A provider rejection keeps its actionable code.
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ name: "rate_limit_exceeded" }), { status: 429 });
    await assert.rejects(
      () => mail.sendAccountMail("person@example.com", "Subject", "https://gozenvio.com/verify"),
      (error) => error.code === "provider_rate_limited",
    );
  } finally {
    globalThis.fetch = realFetch;
    if (previous === undefined) delete process.env.BILLING_VALIDATED;
    else process.env.BILLING_VALIDATED = previous;
  }
});

test("the floating support chat never covers authentication or pricing content", () => {
  const chat = read("src/components/public-chat.tsx");
  assert.doesNotMatch(chat, /\^\\\/sign-up/);
  assert.doesNotMatch(chat, /\^\\\/sign-in/);
  assert.doesNotMatch(chat, /\^\\\/reset-password/);
  // The launcher rested on Enterprise plan details, so pricing uses its own
  // "Talk with us" contact path instead.
  assert.doesNotMatch(chat, /\^\\\/pricing/);
  // Other public pages keep the launcher.
  assert.match(chat, /\^\\\/help/);
  assert.match(chat, /\^\\\/demo/);
});

test("pricing and mobile signup leave clearance for fixed chrome", () => {
  assert.match(
    read("src/app/marketing.css"),
    /\.pricing-page main\{[^}]*padding:64px 0 132px/,
  );
  const globals = read("src/app/globals.css");
  assert.match(globals, /padding: 64px 16px 112px;/);
  assert.match(globals, /\.auth-invite-banner \{\s*\/\*[^]*?grid-template-columns: 1fr;/);
});
