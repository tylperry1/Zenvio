import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import * as contract from "../src/lib/webhook-events.mjs";

function loadTs(file, deps = {}) {
  const filename = path.resolve(file);
  const mod = new Module(filename);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const normal = mod.require.bind(mod);
  mod.require = (id) => (Object.hasOwn(deps, id) ? deps[id] : normal(id));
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

const processor = loadTs("src/lib/stripe-webhook.ts");

test("the webhook contract is unique and covers every handled event", () => {
  const events = contract.REQUIRED_WEBHOOK_EVENTS;
  assert.equal(new Set(events).size, events.length, "no duplicate event types");
  assert.ok(events.length >= 16, "every handled event is registered");
  for (const type of events) {
    assert.match(type, /^[a-z_]+\.[a-z_.]+$/, type);
    assert.equal(processor.isRetrievableEvent(type), true, `${type} can be retried`);
  }
});

test("the seven previously missing events are part of the contract", () => {
  assert.deepEqual(
    [...contract.RECENTLY_ADDED_WEBHOOK_EVENTS].sort(),
    [
      "charge.failed",
      "checkout.session.async_payment_failed",
      "checkout.session.expired",
      "customer.subscription.paused",
      "customer.subscription.resumed",
      "customer.updated",
      "invoice.payment_succeeded",
    ],
  );
  for (const type of contract.RECENTLY_ADDED_WEBHOOK_EVENTS) {
    assert.ok(contract.REQUIRED_WEBHOOK_EVENTS.includes(type), type);
  }
});

test("coverage reports missing events and keeps extra events non-fatal", () => {
  const full = contract.webhookEventCoverage(contract.REQUIRED_WEBHOOK_EVENTS);
  assert.equal(full.covered, true);
  assert.deepEqual(full.missing, []);

  const partial = contract.webhookEventCoverage([
    ...contract.REQUIRED_WEBHOOK_EVENTS.filter((type) => type !== "charge.failed"),
    "radar.early_fraud_warning.created",
  ]);
  assert.equal(partial.covered, false);
  assert.deepEqual(partial.missing, ["charge.failed"]);
  assert.deepEqual(partial.extra, ["radar.early_fraud_warning.created"]);
  assert.equal(partial.enabled.includes("radar.early_fraud_warning.created"), true);

  const empty = contract.webhookEventCoverage(null);
  assert.equal(empty.covered, false);
  assert.equal(empty.missing.length, contract.REQUIRED_WEBHOOK_EVENTS.length);
});

test("the existing billing endpoint is selected and never recreated", () => {
  const endpoints = [
    { id: "we_other", url: "https://example.test/api/marketplace/webhook", enabled_events: [] },
    {
      id: "we_billing",
      url: "https://gozenvio.com/api/billing/webhook?tenant=1",
      status: "enabled",
      enabled_events: contract.REQUIRED_WEBHOOK_EVENTS,
    },
  ];
  const found = contract.selectWebhookEndpoint(endpoints);
  assert.equal(found.id, "we_billing");
  assert.equal(contract.selectWebhookEndpoint([]), null);
  assert.equal(contract.selectWebhookEndpoint(null), null);

  const report = contract.webhookEndpointReport(found);
  assert.equal(report.found, true);
  assert.equal(report.status, "enabled");
  assert.equal(report.coverage.covered, true);
  assert.equal(Object.hasOwn(report, "secret"), false);

  const missing = contract.webhookEndpointReport(null);
  assert.equal(missing.found, false);
  assert.equal(missing.coverage.covered, false);
});
