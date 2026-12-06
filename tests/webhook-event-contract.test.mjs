import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import * as contract from "../src/lib/webhook-events.mjs";
import * as catalog from "../src/lib/pricing-catalog.mjs";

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

function readinessModule(endpoint) {
  return loadTs("src/lib/billing-readiness.ts", {
    "./db": {
      databaseConfigured: () => true,
      getPool: () => ({ query: async () => ({ rows: [] }) }),
    },
    "./launch-controls": {
      launchControls: async () => ({ checkoutEnabled: true }),
      sandboxAccepted: async () => true,
      billingLifecycleAccepted: async () => true,
    },
    "./platform-settings": { integrationValue: async () => "synthetic" },
    "./stripe-environment": {
      stripeDeploymentEnvironment: () => "production",
      stripeKeyMode: () => "live",
      stripeKeyProblem: () => false,
    },
    "./pricing-catalog.mjs": catalog,
    "./billing": {
      stripeClient: async () => ({
        v2: {
          core: {
            eventDestinations: {
              list: async () => ({ data: endpoint ? [endpoint] : [] }),
            },
          },
        },
        webhookEndpoints: { list: async () => ({ data: endpoint ? [endpoint] : [] }) },
      }),
    },
  });
}

function liveEndpoint(overrides = {}) {
  return {
    id: contract.LIVE_BILLING_WEBHOOK_ID,
    object: "v2.core.event_destination",
    type: "webhook_endpoint",
    livemode: true,
    status: "enabled",
    webhook_endpoint: { url: contract.LIVE_BILLING_WEBHOOK_URL },
    enabled_events: contract.REQUIRED_WEBHOOK_EVENTS,
    ...overrides,
  };
}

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

test("paid enrollment fails closed when the existing endpoint is missing events", async () => {
  const missingCharge = contract.REQUIRED_WEBHOOK_EVENTS.filter(
    (type) => type !== "charge.failed",
  );
  const readiness = readinessModule(liveEndpoint({ enabled_events: missingCharge }));
  const report = await readiness.billingWebhookReadiness();
  assert.equal(report.found, true);
  assert.equal(report.coverage.covered, false);
  assert.match(readiness.webhookCoverageProblem(report), /charge\.failed/);

  const absent = readinessModule(null);
  assert.match(
    absent.webhookCoverageProblem(await absent.billingWebhookReadiness()),
    /not found/i,
  );
});

test("a complete enabled endpoint has no activation blocker", async () => {
  const readiness = readinessModule(liveEndpoint());
  assert.equal(readiness.webhookCoverageProblem(await readiness.billingWebhookReadiness()), null);
});

test("the existing billing endpoint is selected and never recreated", () => {
  const endpoints = [
    { id: "we_other", url: "https://example.test/api/marketplace/webhook", enabled_events: [] },
    liveEndpoint(),
  ];
  const found = contract.selectWebhookEndpoint(endpoints);
  assert.equal(found.id, contract.LIVE_BILLING_WEBHOOK_ID);
  assert.equal(contract.selectWebhookEndpoint([]), null);
  assert.equal(contract.selectWebhookEndpoint(null), null);

  const report = contract.webhookEndpointReport(found);
  assert.equal(report.found, true);
  assert.equal(report.url, contract.LIVE_BILLING_WEBHOOK_URL);
  assert.equal(report.livemode, true);
  assert.equal(report.status, "enabled");
  assert.equal(report.coverage.covered, true);
  assert.equal(Object.hasOwn(report, "secret"), false);

  const missing = contract.webhookEndpointReport(null);
  assert.equal(missing.found, false);
  assert.equal(missing.livemode, null);
  assert.equal(missing.coverage.covered, false);
});

test("production readiness rejects a test destination, wrong ID, URL or mode", async () => {
  const rejected = [
    liveEndpoint({ id: "we_1Ub6ccQMz0wiUqo0YsEqZHpW" }),
    liveEndpoint({ livemode: false }),
    liveEndpoint({ webhook_endpoint: { url: "https://gozenvio.com/api/billing/sandbox-webhook" } }),
    liveEndpoint({ webhook_endpoint: { url: "https://gozenvio.com/api/billing/other" } }),
    liveEndpoint({ webhook_endpoint: { url: "https://example.test/api/billing/webhook" } }),
    liveEndpoint({ webhook_endpoint: { url: contract.LIVE_BILLING_WEBHOOK_URL + "?tenant=1" } }),
  ];
  for (const endpoint of rejected) {
    const readiness = readinessModule(endpoint);
    const report = await readiness.billingWebhookReadiness();
    assert.equal(report.found, false, `${endpoint.id} ${endpoint.livemode} must not satisfy production`);
  }
});
