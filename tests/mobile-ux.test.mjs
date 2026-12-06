import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// Regression guards for the two reported mobile defects: the chat widget header
// collided at narrow widths, and iOS Safari zoomed into form controls because
// they computed below 16px. Both are fixed in shared code, so these checks keep
// the shared fixes from drifting.

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

// Comments explain why zoom must stay enabled, so only real declarations count.
function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

test("the app never restricts browser zoom", () => {
  const offenders = walk("src")
    .filter((file) => /\.(tsx?|css)$/.test(file))
    .filter((file) => /maximum-scale|user-scalable\s*=\s*["']?no/.test(withoutComments(fs.readFileSync(file, "utf8"))));
  assert.deepEqual(offenders, [], `zoom-blocking viewport settings found in: ${offenders.join(", ")}`);
});

test("the root viewport is responsive and keeps user scaling", () => {
  const layout = fs.readFileSync("src/app/layout.tsx", "utf8");
  assert.match(layout, /width:\s*"device-width"/);
  assert.match(layout, /initialScale:\s*1/);
  assert.match(layout, /import "\.\/mobile\.css"/);
  assert.ok(
    layout.indexOf('import "./mobile.css"') > layout.indexOf('import "./design-system.css"'),
    "mobile.css must load after the feature sheets so the control floor wins",
  );
});

test("mobile baseline holds form controls at 16px", () => {
  const css = fs.readFileSync("src/app/mobile.css", "utf8");
  assert.match(css, /input:not\(\[type="checkbox"\]\)/, "text-like inputs are targeted");
  assert.match(css, /font-size:\s*16px\s*!important/, "the 16px floor is enforced over feature sheets");
  assert.match(css, /@media \(max-width: 900px\), \(pointer: coarse\)/, "floor applies to phones and touch tablets");
});

test("full-screen sheets follow the visible viewport when Safari is zoomed", () => {
  const css = fs.readFileSync("src/app/mobile.css", "utf8");
  const viewport = fs.readFileSync("src/components/visual-viewport.tsx", "utf8");
  // A zoomed page keeps its layout width while only part of it is visible, so a
  // sheet sized to the layout viewport runs off the right edge and clips text.
  assert.match(viewport, /--app-vvw/, "the visible width is published");
  assert.match(viewport, /--app-vv-left/, "the visible left offset is published");
  assert.match(css, /\.as-panel \{[^}]*width: var\(--app-vvw/, "the assistant sheet keeps the visible width");
  assert.match(css, /\.sp-panel \{[^}]*max-width: calc\(var\(--app-vvw/, "the support sheet keeps the visible width");
  assert.match(css, /@media \(pointer: coarse\)[^@]*touch-action: manipulation/, "controls do not treat a double tap as zoom");
});

test("floating surfaces stack across phone and tablet widths", () => {
  const css = fs.readFileSync("src/app/mobile.css", "utf8");
  // The consent card is up to 544px wide, so it reaches under the right-hand
  // launcher wherever the viewport is narrower than ~740px, not only on phones.
  assert.match(css, /@media \(max-width: 740px\)/, "launcher stacking covers small tablets");
  assert.match(css, /body:has\(\.legal-consent\) \.vc-launcher/, "the chat launcher clears the notice");
  assert.match(css, /--legal-consent-height/, "the notice publishes its measured height");
  assert.match(css, /@media \(max-height: 520px\)/, "short landscape viewports are handled");
});

test("the public header keeps its menu reachable at 320px", () => {
  const css = fs.readFileSync("src/app/public-site.css", "utf8");
  // Logo (144px) + CTA (130px) + menu (44px) cannot fit a 292px bar, and the
  // header sits inside `overflow: clip`, so the duplicate CTA yields at 380px.
  assert.match(css, /@media \(max-width: 380px\) \{\s*\.zv-site-actions \.zv-site-cta \{ display: none; \}/, "the header CTA yields below 380px");
});

test("chat and support headers keep actions in an icon-only group", () => {
  for (const file of ["src/components/visitor-support.tsx", "src/components/platform-support.tsx"]) {
    const source = fs.readFileSync(file, "utf8");
    assert.match(source, /className="sp-panel-title"/, `${file} uses the truncating title`);
    assert.match(source, /className="sp-panel-actions"/, `${file} groups header actions`);
    assert.doesNotMatch(source, /className="sp-expand"/, `${file} no longer renders full-page as header text`);
    assert.doesNotMatch(source, /\{expanded\s*\?\s*"Minimize"\s*:\s*"Expand"\}/, `${file} has no text inside an icon button`);
    // Every header control is labelled for assistive tech and keeps a tooltip.
    assert.match(source, /aria-label="Close chat"|aria-label="Minimize chat"/);
  }
});
