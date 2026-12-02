import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

function loadTs(file) {
  const filename = path.resolve(file);
  const mod = new Module(filename);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );
  return mod.exports;
}

const checklist = loadTs("src/lib/activation-checklist.ts");

const ready = (overrides = {}) => ({
  environment: "production",
  stripeKeyConfigured: true,
  stripeKeyMode: "live",
  webhookSecretConfigured: true,
  webhookEndpoint: {
    found: true,
    status: "enabled",
    coverage: { covered: true, missing: [] },
  },
  pricesMapped: true,
  billingValidated: true,
  sandboxAccepted: true,
  enrollmentEnabled: true,
  migrations: {
    applied: 111,
    latest: "111_billing_payment_recovery.sql",
    catalogApplied: true,
    paymentRecoveryApplied: true,
  },
  emailReady: true,
  featuresEnforced: true,
  checkoutEnabled: true,
  portalReady: true,
  ...overrides,
});

const statusOf = (items, id) => items.find((item) => item.id === id)?.status;

test("a fully configured production deployment is complete", () => {
  const items = checklist.buildActivationChecklist(ready());
  const summary = checklist.activationSummary(items);
  assert.equal(summary.blocked, 0);
  assert.equal(summary.pending, 0);
  assert.equal(summary.complete, true);
  assert.equal(summary.ready, items.length);
  for (const item of items) {
    assert.ok(item.detail.length > 0, item.id);
  }
});

test("a test key in production blocks the Stripe item", () => {
  const items = checklist.buildActivationChecklist(ready({ stripeKeyMode: "test" }));
  assert.equal(statusOf(items, "stripe_keys"), "blocked");
  assert.equal(checklist.activationSummary(items).complete, false);
});

test("a missing webhook secret blocks deliveries", () => {
  const items = checklist.buildActivationChecklist(ready({ webhookSecretConfigured: false }));
  assert.equal(statusOf(items, "webhook_secret"), "blocked");
});

test("an unreadable endpoint is unknown, not a pass", () => {
  const items = checklist.buildActivationChecklist(ready({ webhookEndpoint: null }));
  assert.equal(statusOf(items, "webhook_events"), "pending");
  const summary = checklist.activationSummary(items);
  assert.equal(summary.pending, 1);
  assert.equal(summary.complete, false);
});

test("a partially subscribed endpoint names the missing events", () => {
  const items = checklist.buildActivationChecklist(
    ready({
      webhookEndpoint: {
        found: true,
        status: "enabled",
        coverage: { covered: false, missing: ["charge.failed", "customer.updated"] },
      },
    }),
  );
  const item = items.find((entry) => entry.id === "webhook_events");
  assert.equal(item.status, "blocked");
  assert.match(item.detail, /charge\.failed/);
  assert.match(item.detail, /customer\.updated/);
  assert.match(item.ownerAction, /existing \/api\/billing\/webhook endpoint/);
});

test("missing migrations, email delivery and validation block activation", () => {
  const cases = [
    ["migrations", { migrations: { applied: 0, latest: null, catalogApplied: false, paymentRecoveryApplied: false } }],
    ["migrations", { migrations: { applied: 109, latest: "109_x.sql", catalogApplied: false, paymentRecoveryApplied: false } }],
    ["migrations", { migrations: { applied: 110, latest: "110_single_billing_catalog.sql", catalogApplied: true, paymentRecoveryApplied: false } }],
    ["email_delivery", { emailReady: false }],
    ["billing_validated", { billingValidated: false }],
    ["sandbox_acceptance", { sandboxAccepted: false }],
    ["price_mappings", { pricesMapped: false }],
    ["checkout", { checkoutEnabled: false }],
    ["portal", { portalReady: false }],
    ["enrollment", { enrollmentEnabled: false }],
  ];
  for (const [id, patch] of cases) {
    const items = checklist.buildActivationChecklist(ready(patch));
    assert.equal(statusOf(items, id), "blocked", id);
    assert.equal(checklist.activationSummary(items).complete, false, id);
  }
});

test("the checklist never contains credential material", () => {
  const serialized = JSON.stringify([
    ...checklist.buildActivationChecklist(ready()),
    ...checklist.buildActivationChecklist(
      ready({
        stripeKeyConfigured: false,
        webhookSecretConfigured: false,
        emailReady: false,
        webhookEndpoint: null,
      }),
    ),
  ]);
  assert.doesNotMatch(serialized, /sk_live|sk_test|rk_live|whsec_|re_[A-Za-z0-9]/);
});
