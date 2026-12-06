import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

/**
 * Legal documents are versioned content with real routes, real acceptance
 * records and real consent mechanics. These tests pin the published text to the
 * product: prices to the pricing catalog, subprocessors to the ones we use,
 * analytics language to what the tracker actually does.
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

const legalTypes = loadTs(path.resolve("src/lib/legal/types.ts"), {});
const docModules = {
  "./terms": loadTs(path.resolve("src/lib/legal/documents/terms.ts"), { "../types": legalTypes }),
  "./privacy": loadTs(path.resolve("src/lib/legal/documents/privacy.ts"), { "../types": legalTypes }),
  "./cookies": loadTs(path.resolve("src/lib/legal/documents/cookies.ts"), { "../types": legalTypes }),
  "./sms": loadTs(path.resolve("src/lib/legal/documents/sms.ts"), { "../types": legalTypes }),
  "./dpa": loadTs(path.resolve("src/lib/legal/documents/dpa.ts"), { "../types": legalTypes }),
  "./subprocessors": loadTs(path.resolve("src/lib/legal/documents/subprocessors.ts"), { "../types": legalTypes }),
};
const docs = loadTs(path.resolve("src/lib/legal/documents/index.ts"), docModules);
const { LEGAL_DOCUMENTS, legalDocument } = docs;

function text(doc) {
  return doc.blocks
    .flatMap((block) => [block.h || "", ...(block.p || []), ...(block.ul || []), ...((block.table?.rows || []).flat())])
    .join("\n");
}

const iconStub = { Logo: () => React.createElement("span", null, "logo") };
const LinkStub = ({ href, children }) => React.createElement("a", { href }, children);
const view = loadTs(path.resolve("src/components/legal-document-view.tsx"), {
  "next/link": LinkStub,
  "./icons": iconStub,
  "@/components/icons": iconStub,
  "@/lib/legal/types": legalTypes,
});

test("every legal document has a stable identity and version", () => {
  assert.equal(LEGAL_DOCUMENTS.length, 6);
  const slugs = LEGAL_DOCUMENTS.map((doc) => doc.slug);
  assert.deepEqual(slugs, ["terms", "privacy", "cookies", "sms-terms", "dpa", "subprocessors"]);
  for (const doc of LEGAL_DOCUMENTS) {
    assert.match(doc.version, /^\d+\.\d+$/, `${doc.slug} version`);
    assert.match(doc.effective, /^[A-Z][a-z]+ \d{1,2}, \d{4}$/, `${doc.slug} effective date`);
    assert.ok(doc.summary.length > 30, `${doc.slug} summary`);
    assert.ok(doc.blocks.length >= 8, `${doc.slug} has real sections`);
    const headings = doc.blocks.filter((block) => block.h).map((block) => block.id || block.h.toLowerCase());
    assert.equal(new Set(headings).size, headings.length, `${doc.slug} section ids are unique`);
  }
});

test("published copy contains no drafting markers or invented contact details", () => {
  for (const doc of LEGAL_DOCUMENTS) {
    const body = text(doc);
    for (const marker of ["[OWNER", "TODO", "TBD", "TBC", "lorem", "example.com", "123 Main"]) {
      assert.ok(!body.toLowerCase().includes(marker.toLowerCase()), `${doc.slug} contains ${marker}`);
    }
    assert.ok(!/@gozenvio\.com\s*$/m.test(body.replace("hello@gozenvio.com", "")), "only the known contact is published");
  }
});

test("terms prices match the pricing catalog exactly", async () => {
  const catalog = await import("../src/lib/pricing-catalog.mjs");
  const money = (cents) => `$${(cents / 100).toFixed(2)}`;
  const rows = legalDocument("terms").blocks.find((block) => block.table?.head[0] === "Plan").table.rows;
  for (const plan of ["starter", "professional", "business"]) {
    const entry = catalog.PLANS.find((p) => p.id === plan);
    const row = rows.find((cells) => cells[0] === entry.name);
    assert.ok(row, `${entry.name} row exists`);
    assert.equal(row[1], money(entry.monthly), `${entry.name} monthly`);
    assert.equal(row[2], money(entry.annual), `${entry.name} annual`);
  }
  const seat = catalog.EXTRA_SEAT;
  const seatRow = rows.find((cells) => cells[0].startsWith("Additional"));
  assert.equal(seatRow[1], money(seat.monthly));
  assert.equal(seatRow[2], money(seat.annual));
});

test("privacy policy describes the analytics that actually run", () => {
  const body = text(legalDocument("privacy"));
  for (const phrase of [
    "first-party",
    "visitor identifier",
    "UTM",
    "QR",
    "90 days",
    "pseudonymous",
    "Global Privacy Control",
    "Do Not Track",
    "we do not store IP addresses",
    "bots",
  ]) {
    assert.ok(body.toLowerCase().includes(phrase.toLowerCase()), `privacy mentions ${phrase}`);
  }
  assert.ok(!/completely anonymous/i.test(body), "must not claim anonymity");
  assert.ok(!/never shares/i.test(body), "must not claim nothing is shared");
});

test("subprocessors are the providers the product uses, not a generic list", () => {
  const body = text(legalDocument("subprocessors"));
  for (const provider of ["Vercel", "Neon", "Cloudflare", "Resend", "Telnyx", "Stripe", "Anthropic", "Google", "Gelato"]) {
    assert.ok(body.includes(provider), `${provider} listed`);
  }
  const active = legalDocument("subprocessors").blocks.find((block) => block.table?.head[0]?.includes("Provider"));
  const activeNames = active.table.rows.map((row) => row[0]).join(" ");
  assert.ok(!/Microsoft/.test(activeNames), "Microsoft calendar is not presented as active");
  assert.ok(!/Twilio/.test(activeNames), "Twilio is not presented as active");
});

test("sms terms match STOP, START and the missing HELP reply", () => {
  const body = text(legalDocument("sms-terms"));
  assert.ok(/STOP/.test(body) && /START/.test(body));
  assert.ok(/hello@gozenvio\.com/.test(body));
  assert.ok(!/reply HELP for help/i.test(body), "must not promise an automated HELP reply");
  assert.ok(/marketing/i.test(body) && /appointment/i.test(body));
  assert.ok(!/consent.{0,40}condition of purchase.{0,10}$/i.test(body), "no bundled consent");
});

test("every published document has a route and the legal index links it", () => {
  for (const doc of LEGAL_DOCUMENTS) {
    const page = path.resolve(`src/app/${doc.slug}/page.tsx`);
    assert.ok(fs.existsSync(page), `${doc.slug} page exists`);
    assert.ok(fs.readFileSync(page, "utf8").includes("LegalDocumentView"), `${doc.slug} renders the shared view`);
  }
  for (const route of ["legal", "privacy-choices", "privacy-request"]) {
    assert.ok(fs.existsSync(path.resolve(`src/app/${route}/page.tsx`)), `${route} exists`);
  }
});

test("the shared view renders headings, tables and the version line", () => {
  for (const doc of LEGAL_DOCUMENTS) {
    const html = renderToStaticMarkup(React.createElement(view.LegalDocumentView, { doc }));
    assert.ok(html.includes(`<h1>${doc.title}</h1>`), `${doc.slug} title`);
    assert.ok(html.includes(`Version ${doc.version}`), `${doc.slug} version line`);
    assert.ok(html.includes(doc.blocks.find((block) => block.h).h), `${doc.slug} first section`);
    if (doc.blocks.some((block) => block.table)) assert.ok(html.includes("<table"), `${doc.slug} table`);
    assert.ok(html.includes("Effective"), `${doc.slug} effective date`);
  }
});

test("the footer and signup expose the legal set and an affirmative acceptance", () => {
  const footer = fs.readFileSync(path.resolve("src/components/public-site-footer.tsx"), "utf8");
  for (const href of ["/legal", "/privacy", "/terms", "/cookies", "/subprocessors", "/privacy-choices"]) {
    assert.ok(footer.includes(`href="${href}"`), `footer links ${href}`);
  }
  const form = fs.readFileSync(path.resolve("src/components/auth-form.tsx"), "utf8");
  assert.ok(/name="terms"/.test(form), "signup has a terms checkbox");
  assert.ok(/acceptTerms/.test(form), "signup sends the acceptance");
  const route = fs.readFileSync(path.resolve("src/app/api/auth/route.ts"), "utf8");
  assert.ok(/input\.acceptTerms !== true/.test(route), "server rejects signup without acceptance");
  assert.ok(/recordLegalAcceptance/.test(route), "signup records the accepted versions");
});

test("analytics only runs after consent and honors opt-out signals", () => {
  const tracker = fs.readFileSync(path.resolve("src/components/analytics-tracker.tsx"), "utf8");
  assert.ok(/analyticsAllowed\(\)/.test(tracker), "tracker checks consent");
  assert.ok(!/if \(!pathname \|\| SKIP/.test(tracker), "tracker is not ungated");
  const consent = fs.readFileSync(path.resolve("src/lib/consent.ts"), "utf8");
  assert.ok(/globalPrivacyControl/.test(consent) && /doNotTrack/.test(consent), "signals handled");
  assert.ok(/clearAnalyticsIds/.test(consent), "declining clears identifiers");
  const redirect = fs.readFileSync(path.resolve("src/app/l/[slug]/route.ts"), "utf8");
  assert.ok(/sec-gpc/.test(redirect) && /dnt/.test(redirect), "link redirect honors GPC/DNT");
});

test("acceptance records are versioned and never rewritten", () => {
  const migration = fs.readFileSync(path.resolve("postgres/migrations/109_legal_compliance.sql"), "utf8");
  assert.ok(/create table if not exists private\.legal_acceptances/.test(migration));
  assert.ok(/unique \(user_id, document_slug, version\)/.test(migration), "one row per version");
  assert.ok(/on delete cascade/.test(migration));
  assert.ok(/enable row level security/.test(migration));
  assert.ok(/revoke all on private\.legal_acceptances from public, anon, authenticated/.test(migration));
  assert.ok(/create table if not exists private\.privacy_requests/.test(migration));
  const lib = fs.readFileSync(path.resolve("src/lib/legal/acceptance.ts"), "utf8");
  assert.ok(/on conflict \(user_id, document_slug, version\) do nothing/.test(lib), "acceptances are append-only");
});

test("privacy requests are durable, rate limited and admin-only to read", () => {
  const intake = fs.readFileSync(path.resolve("src/app/api/privacy-request/route.ts"), "utf8");
  assert.ok(/insert into private\.privacy_requests/.test(intake));
  assert.ok(/allowRequest\("privacy-request"/.test(intake), "rate limited");
  assert.ok(/website/.test(intake), "bot trap");
  const admin = fs.readFileSync(path.resolve("src/app/api/admin/privacy-requests/route.ts"), "utf8");
  assert.ok(/adminSession\(\)/.test(admin), "admin API requires a master session");
  assert.ok(/privacy_request_update/.test(admin), "status changes are audited");
  const page = fs.readFileSync(path.resolve("src/app/admin/privacy/page.tsx"), "utf8");
  assert.ok(/requireAdminPage\(\)/.test(page));
});
