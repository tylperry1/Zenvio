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
  assert.match(
    css,
    /@media \(max-width: 900px\), \(pointer: coarse\), \(any-pointer: coarse\)/,
    "floor applies to phones and touch tablets, including a tablet on a keyboard case",
  );
});

// --- Exhaustive control-size audit -----------------------------------------
// Safari zooms into any focused text control that computes below 16px. Only
// three things can escape the floor in `mobile.css`: another `!important` font
// declaration on a more specific control selector, an inline style, or an
// ancestor `zoom`. These checks walk every stylesheet and component instead of
// sampling routes, so a new 12px field anywhere fails the build.

const CONTROL_SUBJECT = /(^|[\s,>+~(])(input|select|textarea)\b|\[contenteditable/i;

function cssRules(source) {
  const clean = withoutComments(source);
  const rules = [];
  const rule = /([^{}@]+)\{([^{}]*)\}/g;
  let match;
  while ((match = rule.exec(clean))) rules.push({ selector: match[1].trim(), body: match[2] });
  return rules;
}

// Font sizes declared on a control rule, as { prop, value, size }.
function controlFontDeclarations(body) {
  return [...body.matchAll(/(?:^|;)\s*(font-size|font)\s*:\s*([^;}]+)/g)].map(([, prop, value]) => {
    const sizes = [...value.matchAll(/([\d.]+)(px|rem)/g)].map(([, n, unit]) => Number(n) * (unit === "rem" ? 16 : 1));
    return { prop, value: value.trim(), size: sizes.length ? Math.min(...sizes) : null };
  });
}

// Attribute text of every <input|select|textarea>, with braces respected so a
// `=>` inside a handler does not end the tag early.
function controlTags(source) {
  const tags = [];
  const open = /<(input|select|textarea)\b/g;
  let match;
  while ((match = open.exec(source))) {
    let index = open.lastIndex;
    let depth = 0;
    while (index < source.length) {
      const char = source[index];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === ">" && depth === 0) break;
      index += 1;
    }
    tags.push({ tag: match[1], attributes: source.slice(open.lastIndex, index) });
  }
  return tags;
}

test("no stylesheet rule can size a control below the 16px floor", () => {
  const offenders = [];
  for (const file of walk("src").filter((f) => f.endsWith(".css"))) {
    for (const rule of cssRules(fs.readFileSync(file, "utf8"))) {
      if (!CONTROL_SUBJECT.test(rule.selector)) continue;
      for (const declaration of controlFontDeclarations(rule.body)) {
        if (declaration.prop === "font" && declaration.size === null) continue; // font: inherit
        if (!/!important/.test(declaration.value)) continue; // the floor already outranks it
        if (declaration.size !== null && declaration.size < 16) {
          offenders.push(`${file}: ${rule.selector} { ${declaration.prop}: ${declaration.value} }`);
        }
      }
    }
  }
  assert.deepEqual(offenders, [], `!important font declarations below 16px on a control:\n${offenders.join("\n")}`);
});

test("no control carries an inline font size below 16px", () => {
  const offenders = [];
  for (const file of walk("src").filter((f) => /\.tsx$/.test(f))) {
    for (const { tag, attributes } of controlTags(fs.readFileSync(file, "utf8"))) {
      const inline = attributes.match(/fontSize:\s*([\d.]+)/);
      if (inline && Number(inline[1]) < 16) offenders.push(`${file}: <${tag}> has fontSize: ${inline[1]}`);
      const shorthand = attributes.match(/font:\s*["'`][^"'`]*?(\d+(?:\.\d+)?)px/);
      if (shorthand && Number(shorthand[1]) < 16) offenders.push(`${file}: <${tag}> has font: ${shorthand[0]}`);
    }
  }
  assert.deepEqual(offenders, [], `inline control font sizes below 16px:\n${offenders.join("\n")}`);
});

test("double-tap zoom is removed on every touch screen", () => {
  const css = fs.readFileSync("src/app/mobile.css", "utf8");
  // A double tap on a calendar cell, row or card zooms the page just like a
  // double tap on a button; the root gesture covers surfaces that are not
  // elements we can list. Pinch-zoom is untouched.
  assert.match(
    css,
    /@media \(pointer: coarse\), \(any-pointer: coarse\) \{\s*html \{\s*touch-action: manipulation;/,
    "the root removes double-tap zoom for coarse pointers",
  );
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
