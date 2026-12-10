import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

/**
 * The Analytics Center resolves the active view, its header and the report range
 * on the server, and is master-admin-only. These tests render the real page with
 * a stubbed session and stubbed section components, so routing and permissions
 * stay pinned without a database.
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

const views = loadTs(path.resolve("src/lib/admin-views.ts"), {});
const range = loadTs(path.resolve("src/lib/analytics/range.ts"), {});

const tabs = loadTs(path.resolve("src/components/admin-tabs.tsx"), {
  "next/link": { __esModule: true, default: (props) => React.createElement("a", props, props.children) },
  "@/lib/admin-views": views,
});

let session = {};
let staff = false;
const sectionStub = (name) =>
  async function Section({ range: report }) {
    return React.createElement("div", { "data-section": name, "data-report-from": report.from, "data-report-to": report.to });
  };

const page = loadTs(path.resolve("src/app/admin/analytics/page.tsx"), {
  "./analytics.css": {},
  "@/lib/page-session": {
    requireAdminPage: async (...args) => {
      session = { args };
      if (args.length) throw new Error("analytics must not accept a staff permission");
      if (staff) throw Object.assign(new Error("forbidden"), { status: 403 });
      return { access: { role: "master_admin" } };
    },
  },
  "@/lib/admin-views": views,
  "@/lib/analytics/range": range,
  "@/components/admin-tabs": tabs,
  "@/components/admin-page-header": {
    AdminPageHeader: ({ title, description }) =>
      React.createElement("header", { "data-title": title, "data-description": description }),
  },
  "@/components/analytics/ui": {
    RangeNav: ({ tab, preset, from, to }) =>
      React.createElement("div", { "data-range": tab, "data-preset": preset, "data-from": from, "data-to": to }),
    ErrorPanel: ({ message }) => React.createElement("div", { "data-error": message }),
  },
  "@/components/analytics/overview": { OverviewSection: sectionStub("overview") },
  "@/components/analytics/website": { WebsiteSection: sectionStub("website") },
  "@/components/analytics/acquisition": { AcquisitionSection: sectionStub("acquisition") },
  "@/components/analytics/funnels": { FunnelsSection: sectionStub("funnels") },
  "@/components/analytics/product": { ProductSection: sectionStub("product") },
  "@/components/analytics/customers": { CustomersSection: sectionStub("customers") },
  "@/components/analytics/revenue": { RevenueSection: sectionStub("revenue") },
  "@/components/analytics/live": { LiveSection: sectionStub("live") },
  "@/components/analytics/health": { HealthSection: sectionStub("health") },
  "@/components/analytics/links": { LinksSection: sectionStub("links") },
});

async function render(params = {}, who = {}) {
  session = {};
  staff = Boolean(who.staff);
  return renderToStaticMarkup(await page.default({ searchParams: Promise.resolve(params) }));
}

const decode = (value) =>
  value?.replaceAll("&amp;", "&").replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">");
const attr = (html, name) => decode((html.match(new RegExp(`${name}="([^"]*)"`)) || [])[1]);

test("the default view is the overview with every analytics tab", async () => {
  const html = await render({});
  assert.equal(attr(html, "data-title"), "Analytics overview");
  assert.equal(attr(html, "data-section"), "overview");
  const labels = [...html.matchAll(/class="av-tabs"[\s\S]*?<\/nav>/g)].flatMap((match) =>
    [...match[0].matchAll(/>([^<>]+)<\/a>/g)].map((anchor) => anchor[1]),
  );
  assert.deepEqual(labels, [
    "Overview",
    "Website",
    "Acquisition",
    "Funnels",
    "Product",
    "Customers",
    "Revenue",
    "Live activity",
    "System health",
    "Link analytics",
  ]);
});

test("each tab renders its own header and section", async () => {
  const expected = {
    website: "Website analytics",
    acquisition: "Acquisition & marketing",
    funnels: "Conversion funnels",
    product: "Product analytics",
    customers: "Customer analytics",
    revenue: "Revenue analytics",
    live: "Live activity",
    health: "System health",
    links: "Link analytics",
  };
  for (const [tab, title] of Object.entries(expected)) {
    const html = await render({ tab });
    assert.equal(attr(html, "data-title"), title, tab);
    assert.equal(attr(html, "data-section"), tab, tab);
    assert.equal(attr(html, "data-range"), tab, tab);
  }
});

test("the selected range is resolved on the server and passed to the report", async () => {
  const html = await render({ tab: "website", preset: "7d" });
  assert.equal(attr(html, "data-preset"), "7d");
  const today = new Date().toISOString().slice(0, 10);
  const sevenDaysAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  assert.equal(attr(html, "data-to"), today);
  assert.equal(attr(html, "data-from"), sevenDaysAgo);
  assert.equal(attr(html, "data-report-from"), sevenDaysAgo);
});

test("an unknown or retired tab falls back to the overview", async () => {
  const html = await render({ tab: "not-a-view" });
  assert.equal(attr(html, "data-section"), "overview");
  assert.equal(attr(html, "data-title"), "Analytics overview");
});

test("analytics requires the master admin and never a staff permission", async () => {
  await render({});
  assert.deepEqual(session.args, []);
});

test("a signed-in staff member without platform access is rejected", async () => {
  await assert.rejects(() => render({}, { staff: true }));
});

test("analytics server views never call helpers exported by the client design system", () => {
  const format = fs.readFileSync(path.resolve("src/lib/format.ts"), "utf8");
  assert.ok(format.includes("export const usd"));
  assert.ok(!/^\s*["']use client["']/m.test(format), "the formatter must stay server-safe");
  for (const section of ["overview", "revenue", "links"]) {
    const source = fs.readFileSync(path.resolve(`src/components/analytics/${section}.tsx`), "utf8");
    assert.ok(
      !/import\s*\{[^}]*\busd\b[^}]*\}\s*from\s*"@\/components\/ds"/.test(source),
      `${section} must not import usd from the client module`,
    );
    assert.ok(source.includes('from "@/lib/format"'), `${section} imports usd from the server-safe module`);
  }
  const ds = fs.readFileSync(path.resolve("src/components/ds.tsx"), "utf8");
  assert.ok(ds.includes('export { usd } from "@/lib/format"'), "client code keeps one formatter import site");
});
