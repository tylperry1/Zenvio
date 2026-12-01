import { scheduledProbeStatus } from "../scripts/scheduled-probe-status.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import ts from "typescript";
function load(file, overrides = {}) {
  const filename = path.resolve(file),
    m = new Module(filename);
  m.filename = filename;
  m.paths = Module._nodeModulePaths(path.dirname(filename));
  const require = m.require.bind(m);
  m.require = (id) =>
    Object.hasOwn(overrides, id) ? overrides[id] : id === "./booking-email" ? load("src/lib/booking-email.ts")
      : id === "./transactional-email" ? load("src/lib/transactional-email.ts") : require(id);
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
const errors = load("src/lib/resend-diagnostics.ts", {
  "./db": {},
  "./platform-settings": {},
});
test("provider errors give actionable fixed messages without reflecting recipients, links or keys", () => {
  const samples = [
    [
      403,
      {
        name: "validation_error",
        message:
          "You can only send testing emails to private@example.com; https://site/sign#token=secret",
      },
      "test_sender_restricted",
    ],
    [
      403,
      {
        name: "validation_error",
        message: "The private-domain.com domain is not verified",
      },
      "sender_domain_unverified",
    ],
    [
      401,
      { name: "validation_error", message: "API key is invalid re_secret" },
      "api_key_rejected",
    ],
    [
      403,
      { name: "restricted_api_key", message: "API key is not active" },
      "api_key_rejected",
    ],
    [429, { name: "rate_limit_exceeded" }, "provider_rate_limited"],
    [409, { name: "invalid_idempotent_request" }, "idempotency_conflict"],
  ];
  for (const [status, body, code] of samples) {
    const error = errors.resendFailure(status, body);
    assert.equal(error.code, code);
    assert(!/private@|private-domain|re_secret|token=/.test(error.message));
  }
  assert(errors.resendFailure(500, {}).retryable);
});
test("provider diagnostics compare exact sender domain and distinguish sending-only keys without sending", async () => {
  const old = globalThis.fetch;
  let calls = 0;
  const module = load("src/lib/resend-diagnostics.ts", {
    "./db": { getPool: () => ({ query: async () => ({ rows: [] }) }) },
    "./platform-settings": {
      integrationValue: async (name) =>
        name === "RESEND_API_KEY" ? "fixture-key" : "Zenvio <mail@example.com>",
    },
  });
  try {
    globalThis.fetch = async (url, options) => {
      calls++;
      assert(url.startsWith("https://api.resend.com/domains?"));
      assert.equal(options.method, undefined);
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              name: "example.com",
              status: "verified",
              capabilities: { sending: "enabled" },
            },
          ],
        }),
      };
    };
    const status = await module.emailDiagnostics();
    assert.equal(status.domainStatus, "verified");
    assert.equal(status.credentialStatus, "accepted");
    assert(!JSON.stringify(status).includes("fixture-key"));
    assert(!JSON.stringify(status).includes("mail@example.com"));
    globalThis.fetch = async () => ({
      ok: false,
      status: 401,
      json: async () => ({
        name: "restricted_api_key",
        message: "This API key is restricted to only send emails.",
      }),
    });
    const limited = await module.emailDiagnostics();
    assert.equal(limited.credentialStatus, "sending_only");
    assert.equal(limited.issue, null);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = old;
  }
});
test("account delivery reports provider rejection and normalizes configured values without rotating credentials", async () => {
  const old = globalThis.fetch;
  let sent;
  const mail = load("src/lib/mail.ts", {
    "./platform-settings": {
      integrationValue: async (name) =>
        name === "RESEND_API_KEY"
          ? " fixture-key "
          : " Zenvio <mail@example.com> ",
    },
    "./resend-diagnostics": errors,
  });
  try {
    globalThis.fetch = async (url, options) => {
      sent = options;
      return {
        ok: false,
        status: 403,
        json: async () => ({
          name: "validation_error",
          message: "The example.com domain is not verified",
        }),
      };
    };
    await assert.rejects(
      mail.sendAccountMail(
        "recipient@example.com",
        "Fixture",
        "https://example.com/private",
      ),
      (e) => e.code === "sender_domain_unverified",
    );
    assert.equal(sent.headers.Authorization, "Bearer fixture-key");
    assert.equal(JSON.parse(sent.body).from, "Zenvio <mail@example.com>");
  } finally {
    globalThis.fetch = old;
  }
});
test("verification enforcement and delivery share one vault-first readiness source", async () => {
  let config,
    sent = 0,
    ready = true;
  const auth = load("src/lib/auth.ts", {
    "better-auth": {
      betterAuth: (v) => {
        config = v;
        return {};
      },
    },
    "better-auth/next-js": { nextCookies: () => ({}) },
    "./db": { getPool: () => ({}) },
    "./mail": {
      mailReady: async () => ready,
      sendAccountMail: async () => {
        sent++;
      },
    },
    // Production behavior: the loopback fixture guard is inactive here.
    "./fixture-mode": {
      fixtureAuthBypass: () => false,
      fixtureMailStub: () => false,
    },
  });
  await auth.getAuth();
  // Readiness drives enforcement, not a process.env check of its own.
  assert.equal(config.emailAndPassword.requireEmailVerification, true);
  assert.equal(config.emailVerification.sendOnSignUp, true);
  assert.equal(config.emailVerification.expiresIn, 60 * 60 * 24);
  await config.emailVerification.sendVerificationEmail({
    user: { email: "fixture@example.com" },
    url: "https://example.com/verify",
  });
  assert.equal(sent, 1);
  // Unready delivery must fail loudly; it may never look like a send.
  ready = false;
  await assert.rejects(
    () =>
      config.emailVerification.sendVerificationEmail({
        user: { email: "fixture@example.com" },
        url: "https://example.com/verify",
      }),
    /not configured/i,
  );
  assert.equal(sent, 1);
  // Saving credentials in Admin drops the cached instance so the next request
  // derives enforcement from the new state.
  auth.resetAuth();
  await auth.getAuth();
  assert.equal(config.emailAndPassword.requireEmailVerification, false);
});

test("the production probe cannot report verification when credentials are rejected or diagnostics unavailable", () => {
  for (const credentialStatus of ["rejected", "unavailable", "not_checked"])
    assert.equal(
      scheduledProbeStatus({
        configured: true,
        emailDiagnostics: { credentialStatus, domainStatus: "not_checked" },
      }).ok,
      false,
    );
  assert.equal(
    scheduledProbeStatus({
      configured: true,
      emailDiagnostics: {
        credentialStatus: "accepted",
        domainStatus: "unverified",
      },
    }).ok,
    false,
  );
  assert.equal(
    scheduledProbeStatus({
      configured: true,
      emailDiagnostics: {
        credentialStatus: "accepted",
        domainStatus: "verified",
        issue: null,
      },
    }).ok,
    true,
  );
  const limited = scheduledProbeStatus({
    configured: true,
    emailDiagnostics: {
      credentialStatus: "sending_only",
      domainStatus: "not_checked",
      senderDomain: "example.com",
      issue: null,
    },
  });
  assert(limited.ok);
  assert(limited.message.includes("must be checked in Resend"));
});

test("booking sender stays on the verified domain and leaves account mail alone", () => {
  const { deliverySender } = load("src/lib/booking-email.ts");
  const from = "Zenvio <hello@gozenvio.com>";
  assert.equal(deliverySender("booking_confirmation", from), "Zenvio Bookings <bookings@gozenvio.com>");
  assert.equal(deliverySender("booking_reminder", from, "Zenvio Meetings <meet@gozenvio.com>"), "Zenvio Meetings <meet@gozenvio.com>");
  assert.equal(deliverySender("booking_cancelled", from, "attacker@other.example"), "Zenvio Bookings <bookings@gozenvio.com>");
  assert.equal(deliverySender("account_security", from), from);
  assert.equal(deliverySender("customer_message", from), from);
  assert.equal(deliverySender("booking_confirmation", "onboarding@resend.dev"), "onboarding@resend.dev");
  assert.equal(deliverySender("booking_confirmation", from, "meet@gozenvio.com\r\nBcc: injected@example.com"), "Zenvio Bookings <bookings@gozenvio.com>");
});
