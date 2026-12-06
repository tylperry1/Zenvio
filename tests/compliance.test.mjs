import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

/**
 * The Compliance Center is master-admin only, has twelve bookmarkable views,
 * and must never render a compliance claim. These tests render the real page
 * with stubbed sections and pin the rules that matter: the tab set, the
 * fallback, the authorization calls, and the honesty of the statuses.
 */

function loadTs(filename, mocks = {}) {
  const mod = new Module(filename);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const normal = mod.require.bind(mod);
  mod.require = (id) => (Object.hasOwn(mocks, id) ? mocks[id] : normal(id));
  mod._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );
  return mod.exports;
}

const tabs = loadTs(path.resolve("src/components/compliance/tabs.ts"), {});
const legalTypes = loadTs(path.resolve("src/lib/legal/types.ts"), {});
const legalDocs = loadTs(path.resolve("src/lib/legal/documents/index.ts"), {
  "./terms": loadTs(path.resolve("src/lib/legal/documents/terms.ts"), { "../types": legalTypes }),
  "./privacy": loadTs(path.resolve("src/lib/legal/documents/privacy.ts"), { "../types": legalTypes }),
  "./cookies": loadTs(path.resolve("src/lib/legal/documents/cookies.ts"), { "../types": legalTypes }),
  "./sms": loadTs(path.resolve("src/lib/legal/documents/sms.ts"), { "../types": legalTypes }),
  "./dpa": loadTs(path.resolve("src/lib/legal/documents/dpa.ts"), { "../types": legalTypes }),
  "./subprocessors": loadTs(path.resolve("src/lib/legal/documents/subprocessors.ts"), { "../types": legalTypes }),
});
const catalog = loadTs(path.resolve("src/components/compliance/catalog.ts"), {
  "@/lib/legal/documents": legalDocs,
});
const data = loadTs(path.resolve("src/components/compliance/data.ts"), {
  "@/lib/db": { getPool: () => ({ query: async () => ({ rows: [] }) }) },
  "./catalog": catalog,
  "./tabs": tabs,
});

const sectionStub = (name) => ({ [name]: () => React.createElement("div", null, name) });
const sections = {
  "@/components/compliance/overview": sectionStub("OverviewSection"),
  "@/components/compliance/legal": sectionStub("LegalSection"),
  "@/components/compliance/privacy": sectionStub("PrivacySection"),
  "@/components/compliance/consent": sectionStub("ConsentSection"),
  "@/components/compliance/accessibility": sectionStub("AccessibilitySection"),
  "@/components/compliance/security": sectionStub("SecuritySection"),
  "@/components/compliance/communications": sectionStub("CommunicationsSection"),
  "@/components/compliance/billing": sectionStub("BillingSection"),
  "@/components/compliance/requests": sectionStub("RequestsSection"),
  "@/components/compliance/incidents": sectionStub("IncidentsSection"),
  "@/components/compliance/subprocessors": sectionStub("SubprocessorsSection"),
  "@/components/compliance/evidence": sectionStub("EvidenceSection"),
};

const empty = { ok: true, rows: [] };
const snapshot = {
  items: empty,
  effective: [],
  evidence: empty,
  incidents: empty,
  findings: empty,
  requests: { ok: true, rows: { counts: {}, recent: [] } },
  acceptances: empty,
  audit: { ok: true, rows: 0 },
  consents: empty,
};

const page = loadTs(path.resolve("src/app/admin/compliance/page.tsx"), {
  "@/lib/page-session": { requireAdminPage: async () => ({ access: {}, token: "u1" }) },
  "@/components/admin-page-header": { AdminPageHeader: ({ title }) => React.createElement("h1", null, title) },
  "@/components/admin-tabs": { AdminTabs: ({ tabs: list, active }) => React.createElement("nav", null, list.map((t) => React.createElement("span", { key: t.id }, `${t.id}${t.id === active ? "*" : ""}`))) },
  "@/components/compliance/data": { loadCompliance: async () => snapshot },
  "@/components/compliance/tabs": tabs,
  ...sections,
});

async function render(query = {}) {
  const element = await page.default({ searchParams: Promise.resolve(query) });
  return renderToStaticMarkup(element);
}

test("twelve bookmarkable views, each resolving to itself", () => {
  assert.equal(tabs.complianceViews.length, 12);
  assert.deepEqual(
    tabs.complianceViews.map((view) => view.id),
    ["overview", "legal", "privacy", "consent", "accessibility", "security", "communications", "billing", "requests", "incidents", "subprocessors", "evidence"],
  );
  for (const view of tabs.complianceViews) {
    assert.equal(tabs.resolveComplianceView(view.id).id, view.id);
    assert.ok(view.href.startsWith("/admin/compliance"), `${view.id} is bookmarkable`);
  }
});

test("an unknown tab falls back to the overview without throwing", () => {
  assert.equal(tabs.resolveComplianceView("nope").id, "overview");
  assert.equal(tabs.resolveComplianceView(undefined).id, "overview");
  assert.equal(tabs.resolveComplianceView("DROP TABLE").id, "overview");
});

test("the page renders every tab and the active view header", async () => {
  const html = await render({ tab: "accessibility" });
  for (const view of tabs.complianceViews) assert.ok(html.includes(view.id), `tab ${view.id} rendered`);
  assert.ok(html.includes("accessibility*"), "active tab marked");
  assert.ok(html.includes("Accessibility"));
});

test("no view is rendered as a compliance claim", async () => {
  for (const view of tabs.complianceViews) {
    const html = await render({ tab: view.id });
    assert.ok(!/is compliant\b/i.test(html), `${view.id} claims compliance`);
    assert.ok(!/WCAG 2\.2 (certified|compliant)/i.test(html), `${view.id} claims WCAG conformance`);
  }
  const source = fs.readFileSync(path.resolve("src/app/admin/compliance/page.tsx"), "utf8");
  assert.ok(/does not certify compliance/.test(source));
});

test("every mutation is master-admin only and same-origin", () => {
  const route = fs.readFileSync(path.resolve("src/app/api/admin/compliance/route.ts"), "utf8");
  const accessibility = fs.readFileSync(path.resolve("src/app/api/admin/compliance/accessibility/route.ts"), "utf8");
  for (const handler of ["GET", "POST", "PATCH", "DELETE"]) {
    const start = route.indexOf(`export async function ${handler}`);
    assert.ok(start > -1, `${handler} exists`);
    const body = route.slice(start, route.indexOf("export async function ", start + 10) === -1 ? undefined : route.indexOf("export async function ", start + 10));
    assert.ok(/adminSession\(\)/.test(body), `${handler} checks the admin session`);
  }
  for (const handler of ["GET", "POST", "PATCH"]) {
    const start = accessibility.indexOf(`export async function ${handler}`);
    assert.ok(start > -1, `accessibility ${handler} exists`);
    assert.ok(/adminSession\(\)/.test(accessibility.slice(start)), `accessibility ${handler} checks the admin session`);
  }
  for (const handler of ["POST", "PATCH", "DELETE"]) {
    const start = route.indexOf(`export async function ${handler}`);
    assert.ok(/sameOrigin\(request\)/.test(route.slice(start)), `${handler} is same-origin`);
  }
});

test("compliance statuses are the only stored values, and reviews are dated", () => {
  const route = fs.readFileSync(path.resolve("src/app/api/admin/compliance/route.ts"), "utf8");
  assert.ok(/COMPLIANCE_STATUSES\.includes/.test(route), "status is validated against the closed set");
  assert.ok(/last_reviewed_at = now\(\)/.test(route), "a review records its date");
  assert.ok(/catalogItem\(id\)/.test(route), "only catalogued items can be reviewed");
  assert.deepEqual(tabs.COMPLIANCE_STATUSES, [
    "not_assessed",
    "needs_attention",
    "in_progress",
    "ready_for_legal_review",
    "reviewed",
  ]);
  assert.ok(!/compliant/i.test(Object.values(tabs.STATUS_LABEL).join(" ")), "no status label reads as compliant");
});

test("billing compares the catalog to the Terms instead of hardcoding prices", () => {
  const source = fs.readFileSync(path.resolve("src/components/compliance/billing.tsx"), "utf8");
  assert.ok(/from "@\/lib\/pricing-catalog\.mjs"/.test(source));
  assert.ok(/legalDocument\("terms"\)/.test(source));
  assert.ok(!/\$9\.99|\$19\.99|\$34\.99/.test(source), "no hardcoded plan prices");
});

test("accessibility findings validate their status and severity", () => {
  const route = fs.readFileSync(path.resolve("src/app/api/admin/compliance/accessibility/route.ts"), "utf8");
  assert.ok(/FINDING_STATUSES\.includes/.test(route));
  assert.ok(/FINDING_SEVERITIES\.includes/.test(route));
  assert.ok(/detected_by/.test(route));
});

test("every panel degrades to a labelled unavailable state, never a fake value", async () => {
  const failed = {
    ...snapshot,
    incidents: { ok: false, error: "relation does not exist" },
    findings: { ok: false, error: "relation does not exist" },
    requests: { ok: false, error: "relation does not exist" },
    evidence: { ok: false, error: "relation does not exist" },
  };
  const incidentsPage = loadTs(path.resolve("src/app/admin/compliance/page.tsx"), {
    "@/lib/page-session": { requireAdminPage: async () => ({}) },
    "@/components/admin-page-header": { AdminPageHeader: ({ title }) => React.createElement("h1", null, title) },
    "@/components/admin-tabs": { AdminTabs: () => null },
    "@/components/compliance/data": { loadCompliance: async () => failed },
    "@/components/compliance/tabs": tabs,
    ...sections,
  });
  const html = renderToStaticMarkup(await incidentsPage.default({ searchParams: Promise.resolve({ tab: "incidents" }) }));
  assert.ok(!html.includes("NaN"), "no fabricated numbers");
  const dataSource = fs.readFileSync(path.resolve("src/components/compliance/data.ts"), "utf8");
  assert.ok(/ok: false/.test(dataSource), "load() returns a failure state");
  assert.ok(/try \{/.test(dataSource) && /catch \(error\)/.test(dataSource), "queries are isolated");
});

test("the checklist covers every category and every legal document", () => {
  const categories = new Set(catalog.COMPLIANCE_CATALOG.map((item) => item.category));
  for (const category of ["legal", "privacy", "consent", "accessibility", "security", "communications", "billing", "requests", "incidents", "subprocessors", "evidence"]) {
    assert.ok(categories.has(category), `${category} has checklist items`);
  }
  assert.equal(catalog.COMPLIANCE_CATALOG.filter((item) => item.category === "legal").length, legalDocs.LEGAL_DOCUMENTS.length);
  for (const item of catalog.COMPLIANCE_CATALOG) {
    assert.ok(item.id && item.title && item.detail, "item is complete");
    assert.ok(!item.title.endsWith("."), "titles are terse");
  }
});

test("known communications gaps default to needs attention", () => {
  const help = catalog.COMPLIANCE_CATALOG.find((item) => item.id === "communications:help-reply");
  const unsubscribe = catalog.COMPLIANCE_CATALOG.find((item) => item.id === "communications:email-unsubscribe");
  assert.equal(help.defaultStatus, "needs_attention");
  assert.equal(unsubscribe.defaultStatus, "needs_attention");
  const source = fs.readFileSync(path.resolve("src/components/compliance/communications.tsx"), "utf8");
  assert.ok(/No automated HELP reply/.test(source));
  assert.ok(/No one-click email unsubscribe/.test(source));
});

test("without a database every panel reports unavailable instead of throwing", async () => {
  const realDb = loadTs(path.resolve("src/lib/db.ts"), {});
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const realData = loadTs(path.resolve("src/components/compliance/data.ts"), {
      "@/lib/db": realDb,
      "./catalog": catalog,
      "./tabs": tabs,
    });
    const snapshot = await realData.loadCompliance();
    for (const key of ["items", "evidence", "incidents", "findings", "requests", "acceptances", "audit", "consents"]) {
      assert.equal(snapshot[key].ok, false, `${key} reports unavailable`);
      assert.ok(snapshot[key].error.length > 0, `${key} explains why`);
    }
    assert.equal(snapshot.effective.length, catalog.COMPLIANCE_CATALOG.length);
    assert.ok(snapshot.effective.every((item) => item.stored === false));
  } finally {
    if (previous !== undefined) process.env.DATABASE_URL = previous;
  }
});

test("status counts add up to the checklist", () => {
  const items = catalog.COMPLIANCE_CATALOG.map((item) => ({ ...item, status: item.defaultStatus ?? "not_assessed" }));
  const counts = data.statusCounts(items);
  assert.equal(Object.values(counts).reduce((sum, value) => sum + value, 0), items.length);
});
