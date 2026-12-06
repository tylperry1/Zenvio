/**
 * Automated accessibility scan for public Zenvio pages.
 *
 * Runs axe-core (WCAG 2.0/2.1/2.2 A and AA rules) against a locally running
 * production build. This is evidence for the audit, not a conformance claim:
 * automated rules catch only a subset of WCAG, and authenticated surfaces are
 * not reachable from this script.
 *
 * Usage: node scripts/a11y-audit.mjs [baseUrl]
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.argv[2] || process.env.A11Y_BASE || "http://127.0.0.1:3100";
const AXE_VERSION = "4.10.2";
const PAGES = [
  ["/", "Marketing home"],
  ["/pricing", "Pricing"],
  ["/sign-up", "Sign up"],
  ["/sign-in", "Sign in"],
  ["/legal", "Legal center"],
  ["/privacy", "Privacy Policy"],
  ["/cookies", "Cookie and Tracking Policy"],
  ["/accessibility", "Accessibility statement"],
  ["/privacy-choices", "Privacy choices"],
  ["/privacy-request", "Privacy request form"],
  ["/dpa", "Data Processing Addendum"],
  ["/sms-terms", "SMS and Communications Terms"],
];
const VIEWPORTS = [
  [1440, 900, "desktop"],
  [390, 844, "mobile"],
];

async function axeSource() {
  const local = path.join(process.cwd(), "node_modules", "axe-core", "axe.min.js");
  if (fs.existsSync(local)) return fs.readFileSync(local, "utf8");
  const response = await fetch(`https://unpkg.com/axe-core@${AXE_VERSION}/axe.min.js`);
  if (!response.ok) throw new Error(`axe-core download failed: ${response.status}`);
  return response.text();
}

const source = await axeSource();
const browser = await chromium.launch();
const results = [];

for (const [width, height, label] of VIEWPORTS) {
  const context = await browser.newContext({ viewport: { width, height } });
  for (const [route, name] of PAGES) {
    const page = await context.newPage();
    const consoleErrors = [];
    page.on("pageerror", (error) => consoleErrors.push(String(error).slice(0, 200)));
    try {
      await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForTimeout(600);
      await page.addScriptTag({ content: source });
      const audit = await page.evaluate(async () => {
        const result = await window.axe.run(document, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        });
        return { violations: result.violations, passes: result.passes.length, incomplete: result.incomplete.length };
      });
      results.push({
        route,
        name,
        viewport: label,
        passRules: audit.passes,
        incompleteRules: audit.incomplete,
        consoleErrors,
        violations: audit.violations.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          help: violation.help,
          helpUrl: violation.helpUrl,
          nodes: violation.nodes.length,
          targets: violation.nodes.slice(0, 5).map((node) => node.target.join(" ")),
        })),
      });
      const count = audit.violations.length;
      console.log(`${label.padEnd(8)} ${route.padEnd(20)} ${count === 0 ? "no violations" : `${count} rule(s): ${audit.violations.map((v) => v.id).join(", ")}`}`);
    } catch (error) {
      results.push({ route, name, viewport: label, error: String(error).slice(0, 300) });
      console.log(`${label.padEnd(8)} ${route.padEnd(20)} FAILED: ${String(error).split("\n")[0]}`);
    } finally {
      await page.close();
    }
  }
  await context.close();
}
await browser.close();

const outDir = path.join(process.cwd(), "docs", "qa");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "accessibility-scan.json");
fs.writeFileSync(
  outFile,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      base: BASE,
      axeVersion: AXE_VERSION,
      note: "Automated axe-core scan of public pages. Not a WCAG conformance statement.",
      results,
    },
    null,
    2,
  ),
);

const byRule = new Map();
for (const result of results) {
  for (const violation of result.violations ?? []) {
    const entry = byRule.get(violation.id) ?? { ...violation, hits: 0, pages: new Set() };
    entry.hits += violation.nodes;
    entry.pages.add(`${result.viewport}${result.route}`);
    byRule.set(violation.id, entry);
  }
}
console.log(`\n${results.length} scans. Rules with violations:`);
for (const [id, entry] of [...byRule].sort((a, b) => b[1].hits - a[1].hits)) {
  console.log(`- ${id} (${entry.impact}): ${entry.hits} node(s) across ${entry.pages.size} scan(s) — ${entry.help}`);
}
if (!byRule.size) console.log("- none");
console.log(`Wrote ${path.relative(process.cwd(), outFile)}`);
