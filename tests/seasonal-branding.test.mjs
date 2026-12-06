import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import Module from "node:module";
import ts from "typescript";

/**
 * Seasonal branding is a resolver plus a fixed asset family, not a redesign.
 * These tests pin the calendar maths (movable holidays, new-year wrap, time
 * zones, time-of-day), the priority rules, the manual override and its expiry,
 * and the guarantee that the original artwork is always the fallback.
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

const engine = loadTs(path.resolve("src/lib/branding/engine.ts"));
const assetLib = loadTs(path.resolve("src/lib/branding/assets.ts"));
const {
  BUILTIN_THEMES,
  resolveBranding,
  nextChange,
  windowLabel,
  ruleMonthDay,
  easterSunday,
  thanksgivingDay,
  localClock,
} = engine;
const { brandAssets, ORIGINAL_ASSETS } = assetLib;
const iconLib = loadTs(path.resolve("src/lib/branding/icon.ts"), {
  "./assets": assetLib,
  "./store": { readThemeAsset: async () => null },
});

const TZ = "UTC";

function state(overrides = {}) {
  return {
    mode: "scheduled",
    manualTheme: null,
    manualExpiresAt: null,
    timezone: TZ,
    themes: BUILTIN_THEMES,
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function at(iso, overrides = {}) {
  return resolveBranding(state(overrides), new Date(iso));
}

test("off mode always returns the original branding", () => {
  const resolved = at("2026-12-10T12:00:00Z", { mode: "off", manualTheme: "christmas" });
  assert.equal(resolved.theme, null);
  assert.equal(resolved.reason, "default");
});

test("overlapping autumn and halloween resolve by priority", () => {
  const resolved = at("2026-10-20T12:00:00Z");
  assert.equal(resolved.theme.slug, "halloween");
  assert.equal(resolved.reason, "schedule");
  assert.ok(resolved.candidates.includes("autumn"), "both themes were eligible");
  assert.match(resolved.conflict, /Halloween/);
  assert.match(resolved.conflict, /Fall/);
});

test("thanksgiving takes over from autumn and ends on the computed fourth Thursday", () => {
  assert.equal(thanksgivingDay(2026), "11-26");
  assert.equal(at("2026-10-31T12:00:00Z").theme.slug, "halloween");
  assert.equal(at("2026-11-01T12:00:00Z").theme.slug, "thanksgiving");
  assert.equal(at("2026-11-26T23:00:00Z").theme.slug, "thanksgiving");
  assert.equal(at("2026-11-27T12:00:00Z").theme, null);
});

test("easter follows the computus date instead of a pinned day", () => {
  assert.equal(easterSunday(2026), "04-05");
  assert.equal(ruleMonthDay("easter-14", 2026), "03-22");
  assert.equal(ruleMonthDay("easter+1", 2026), "04-06");
  assert.equal(at("2026-03-21T12:00:00Z").theme.slug, "spring");
  assert.equal(at("2026-03-25T12:00:00Z").theme.slug, "easter");
  assert.equal(at("2026-04-06T12:00:00Z").theme.slug, "easter");
  assert.equal(at("2026-04-07T12:00:00Z").theme.slug, "spring");
  // Easter 2027 is much later; the rule must move with it.
  assert.equal(easterSunday(2027), "03-28");
});

test("new year's window wraps the calendar year", () => {
  assert.equal(at("2026-12-28T12:00:00Z").theme.slug, "newyear");
  assert.equal(at("2027-01-03T12:00:00Z").theme.slug, "newyear");
  assert.equal(at("2027-01-06T12:00:00Z").theme, null);
});

test("the schedule is evaluated in the configured time zone", () => {
  const now = new Date("2026-12-01T04:30:00Z"); // still Nov 30 in New York
  assert.equal(localClock(now, "America/New_York").monthDay, "11-30");
  assert.equal(localClock(now, TZ).monthDay, "12-01");
  assert.equal(at(now.toISOString()).theme.slug, "christmas");
  const ny = resolveBranding(state({ timezone: "America/New_York" }), now);
  assert.equal(ny.theme, null, "Christmas has not started in New York yet");
});

test("manual override wins while valid and expires into the calendar", () => {
  const now = "2026-07-04T16:00:00Z";
  const manual = at(now, { mode: "manual", manualTheme: "valentines" });
  assert.equal(manual.theme.slug, "valentines");
  assert.equal(manual.reason, "manual");

  const future = at(now, {
    mode: "manual",
    manualTheme: "valentines",
    manualExpiresAt: "2026-07-05T00:00:00Z",
  });
  assert.equal(future.theme.slug, "valentines", "an override with a future end stays active");

  const expired = at(now, {
    mode: "manual",
    manualTheme: "valentines",
    manualExpiresAt: "2026-07-01T00:00:00Z",
  });
  assert.equal(expired.theme.slug, "independence", "expired override falls back to the schedule");
});

test("a disabled manual theme never blocks the default", () => {
  const themes = BUILTIN_THEMES.map((theme) => (theme.slug === "christmas" ? { ...theme, enabled: false } : theme));
  const resolved = resolveBranding(
    state({ mode: "manual", manualTheme: "christmas", themes }),
    new Date("2026-12-10T12:00:00Z"),
  );
  assert.equal(resolved.theme, null, "December has no other eligible theme");
});

test("disabled scheduled themes are skipped for the next eligible theme", () => {
  const themes = BUILTIN_THEMES.map((theme) => (theme.slug === "halloween" ? { ...theme, enabled: false } : theme));
  const resolved = resolveBranding(state({ themes }), new Date("2026-10-20T12:00:00Z"));
  assert.equal(resolved.theme.slug, "autumn");
});

test("start and end times bound the first and last day", () => {
  const custom = {
    slug: "evening",
    label: "Evening",
    description: "",
    kind: "custom",
    enabled: true,
    priority: 99,
    accent: "#365cff",
    startsOn: "12-01",
    endsOn: "12-02",
    startsAt: null,
    endsAt: null,
    startTime: "18:00",
    endTime: "22:00",
    startsOnRule: null,
    endsOnRule: null,
    version: 1,
  };
  const themes = [custom, ...BUILTIN_THEMES];
  assert.equal(resolveBranding(state({ themes }), new Date("2026-12-01T12:00:00Z")).theme.slug, "christmas");
  assert.equal(resolveBranding(state({ themes }), new Date("2026-12-01T19:00:00Z")).theme.slug, "evening");
  assert.equal(resolveBranding(state({ themes }), new Date("2026-12-02T23:00:00Z")).theme.slug, "christmas");
});

test("one-off custom windows activate without touching the annual calendar", () => {
  const custom = {
    slug: "anniversary",
    label: "Anniversary",
    description: "",
    kind: "custom",
    enabled: true,
    priority: 99,
    accent: "#365cff",
    startsOn: null,
    endsOn: null,
    startsAt: "2026-09-10T00:00:00.000Z",
    endsAt: "2026-09-12T00:00:00.000Z",
    startTime: null,
    endTime: null,
    startsOnRule: null,
    endsOnRule: null,
    version: 1,
  };
  const themes = [custom, ...BUILTIN_THEMES];
  assert.equal(resolveBranding(state({ themes }), new Date("2026-09-09T12:00:00Z")).theme.slug, "autumn");
  assert.equal(resolveBranding(state({ themes }), new Date("2026-09-11T12:00:00Z")).theme.slug, "anniversary");
  assert.equal(resolveBranding(state({ themes }), new Date("2026-09-13T12:00:00Z")).theme.slug, "autumn");
});

test("equal priorities resolve deterministically and report the conflict", () => {
  const a = { ...BUILTIN_THEMES[0], slug: "alpha", label: "Alpha", priority: 50, startsOn: "06-01", endsOn: "06-30", startsOnRule: null, endsOnRule: null };
  const b = { ...a, slug: "beta", label: "Beta" };
  const resolved = resolveBranding(state({ themes: [b, a] }), new Date("2026-06-10T12:00:00Z"));
  assert.equal(resolved.theme.slug, "alpha", "ties break on slug, not array order");
  assert.match(resolved.conflict, /Beta/);
});

test("next change is the next calendar boundary, not a visitor event", () => {
  const change = nextChange(state(), new Date("2026-09-02T12:00:00Z"));
  assert.ok(change);
  assert.equal(change.themeSlug, "halloween");
  assert.equal(change.at.slice(0, 10), "2026-10-15");
});

test("window labels use the computed holiday dates", () => {
  const thanksgiving = BUILTIN_THEMES.find((theme) => theme.slug === "thanksgiving");
  assert.match(windowLabel(thanksgiving, 2026), /11-01/);
  assert.match(windowLabel(thanksgiving, 2026), /11-26/);
});

test("theme assets keep the original SVG and version the seasonal PNGs", () => {
  assert.deepEqual(brandAssets(null), ORIGINAL_ASSETS);
  const christmas = BUILTIN_THEMES.find((theme) => theme.slug === "christmas");
  const assets = brandAssets(christmas);
  assert.equal(assets.wordmark, "/brand/seasonal/christmas-wordmark.png?v=1-4");
  assert.equal(assets.symbol, "/brand/seasonal/christmas-symbol.png?v=1-4");
  assert.equal(assets.favicon32, "/brand/seasonal/christmas-favicon-32.png?v=1-4");
  assert.equal(assets.accent, null, "built-in decorations are part of the artwork");
  assert.equal(assets.symbolAccent, null);
  assert.equal(ORIGINAL_ASSETS.accent, null, "the original logo has no overlay");
  assert.ok(assets.wordmark.includes("v=1-4"), "asset revision busts stale CDN copies");
  const custom = brandAssets({ ...christmas, slug: "anniversary", kind: "custom" });
  assert.equal(custom.icon192, "/api/branding/asset/anniversary/icon-192?v=1-4");
  assert.equal(custom.wordmarkReversed, "/api/branding/asset/anniversary/wordmark?reversed=1&v=1-4");
  assert.equal(custom.accent, "/api/branding/asset/anniversary/accent?v=1-4");
  const unsafe = brandAssets({ ...christmas, slug: "../evil", kind: "custom" });
  assert.deepEqual(unsafe, ORIGINAL_ASSETS, "unsafe slug falls back to the original artwork");
});

test("web push and wallet passes use the active seasonal icon", async () => {
  const christmas = BUILTIN_THEMES.find((theme) => theme.slug === "christmas");
  const digest = (buffer) => createHash("sha256").update(buffer).digest("hex");
  const themed = await iconLib.themeIconPng(christmas, 87);
  const original = await iconLib.themeIconPng(null, 87);
  assert.equal((await sharp(themed).metadata()).width, 87);
  assert.notEqual(digest(themed), digest(original), "the seasonal prop is in the bytes, not a CSS overlay");

  const push = fs.readFileSync(path.resolve("src/lib/web-push.ts"), "utf8");
  assert.ok(push.includes("activeTheme"), "push resolves the theme when sending");
  assert.ok(push.includes("brandAssets(theme).icon192"), "push icon follows the active theme");
  const wallet = fs.readFileSync(path.resolve("src/app/api/smart-profiles/wallet/[provider]/route.ts"), "utf8");
  assert.ok(wallet.includes("themeIconPng"), "Apple pass icon is themed");
  assert.ok(wallet.includes("brandAssets(theme).icon192"), "Google pass logo is themed");
});

test("custom theme icons composite the uploaded overlay for passes", async () => {
  const red = await sharp({
    create: { width: 512, height: 512, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
  })
    .png()
    .toBuffer();
  const custom = loadTs(path.resolve("src/lib/branding/icon.ts"), {
    "./assets": assetLib,
    "./store": { readThemeAsset: async () => ({ data: red }) },
  });
  const theme = { ...BUILTIN_THEMES.find((item) => item.slug === "christmas"), slug: "anniversary", kind: "custom" };
  const { data } = await sharp(await custom.themeIconPng(theme, 192)).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 200 && data[1] < 60, "the uploaded overlay is composited into the icon");
});

test("every built-in theme has complete artwork on disk", () => {
  for (const theme of BUILTIN_THEMES) {
    const assets = brandAssets(theme);
    for (const src of Object.values(assets)) {
      if (!src) continue;
      const file = src.split("?")[0];
      assert.ok(fs.existsSync(path.resolve(`public${file}`)), `missing asset ${file} for ${theme.slug}`);
    }
  }
  for (const src of Object.values(ORIGINAL_ASSETS)) {
    if (!src) continue;
    assert.ok(fs.existsSync(path.resolve(`public${src}`)), `missing original asset ${src}`);
  }
});

test("manifest stays dynamic, themed and fallback-safe", () => {
  const manifest = fs.readFileSync(path.resolve("src/app/manifest.ts"), "utf8");
  assert.ok(manifest.includes('id: "/app"'));
  assert.ok(manifest.includes('start_url: "/app"'));
  assert.ok(manifest.includes("resolveBranding"));
  assert.ok(manifest.includes("brandAssets"));
  assert.ok(manifest.includes("original.icon512"), "original icon kept as a fallback");
  assert.ok(manifest.includes("ASSET_REVISION"), "icon URLs bump with the artwork revision");
  const layout = fs.readFileSync(path.resolve("src/app/layout.tsx"), "utf8");
  assert.ok(layout.includes("BrandingProvider"));
  // The head links are permanent URLs served by themed routes, so prerendered
  // pages are not stuck with build-time artwork.
  assert.ok(layout.includes('url: "/brand/apple-touch-icon.png"'));
  assert.ok(fs.readFileSync(path.resolve("public/sw.js"), "utf8").includes('CACHE_PREFIX = "zenvio-static"'));
});

test("the logo everywhere reads the branding provider", () => {
  const icons = fs.readFileSync(path.resolve("src/components/icons.tsx"), "utf8");
  assert.ok(icons.includes("BrandLogo"));
  assert.ok(!icons.includes("/brand/zenvio-primary.svg"), "no hardcoded wordmark left in Logo");
  const provider = fs.readFileSync(path.resolve("src/components/branding-provider.tsx"), "utf8");
  assert.ok(provider.includes("BrandingContext"));
  assert.ok(provider.includes("brand-accent"), "custom themes keep the uploaded overlay");
  const generator = fs.readFileSync(path.resolve("scripts/seasonal-icons.mjs"), "utf8");
  assert.ok(generator.includes("const PROP = {"), "built-in props are anchored to the mark");
  assert.ok(!generator.includes("dead zone"), "decorations are no longer confined to the margins");
  assert.ok(generator.includes("SYMBOL_SIZE, SYMBOL_SIZE"), "seasonal symbols stay full-bleed");
  const css = fs.readFileSync(path.resolve("src/app/branding.css"), "utf8");
  assert.ok(css.includes("width: 120%"), "overlay canvas maps onto the unscaled lockup");
  assert.ok(css.includes("logo-compact"), "compact symbol has its own overlay scale");
});

test("theme control degrades instead of throwing without a provider", () => {
  const source = fs.readFileSync(path.resolve("src/components/theme-control.tsx"), "utf8");
  assert.ok(!source.includes("ThemeControl requires ThemeProvider"), "signed-out admin chrome must not 500");
  assert.ok(source.includes("theme?.mode ??"), "falls back to an inert control");
});

test("admin route enforces admin session, same-origin and safe uploads", () => {
  const source = fs.readFileSync(path.resolve("src/app/api/admin/branding/seasonal/route.ts"), "utf8");
  assert.ok(source.includes("adminSession()"));
  assert.ok(source.includes("sameOrigin(request)"));
  assert.ok(source.includes("image\\/(png|webp)"), "only raster uploads are accepted");
  assert.ok(source.includes("png({ compressionLevel: 9"), "uploads are re-encoded");
  assert.ok(!source.includes("image/svg"), "SVG uploads are not accepted");
  const nav = fs.readFileSync(path.resolve("src/lib/admin-console-nav.ts"), "utf8");
  assert.ok(nav.includes("/admin/branding/seasonal"));
});

test("the tab icon and share card follow the active theme", async () => {
  const theme = at("2026-12-10T12:00:00Z").theme;
  assert.equal(theme.slug, "christmas");

  const baseCard = fs.readFileSync(path.resolve("public/brand/og-share-base.png"));
  const defaultCard = await iconLib.ogSharePng(null);
  assert.ok(defaultCard.equals(baseCard), "the default card is the original file");

  const themedCard = await iconLib.ogSharePng(theme);
  const meta = await sharp(themedCard).metadata();
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 630);
  assert.ok(!themedCard.equals(baseCard), "the seasonal card swaps the lockup");
  assert.ok(!fs.existsSync(path.resolve("public/brand/og-share.png")), "no static card shadows the route");

  const wordmark = await iconLib.themeWordmarkPng(theme);
  const wm = await sharp(wordmark).metadata();
  assert.ok(wm.width > 0 && wm.height > 0);

  const tab = fs.readFileSync(path.resolve("src/app/api/branding/tab-icon/route.ts"), "utf8");
  assert.ok(tab.includes("activeTheme"), "the tab icon resolves the theme per request");
  assert.ok(tab.includes("themeIconPng"), "the tab icon reuses the shared renderer");
  assert.ok(tab.includes("DEFAULT_TAB_ICON"), "the original vector is the fallback");
  assert.ok(!fs.existsSync(path.resolve("src/app/icon.svg")), "no static metadata icon is left");
  const nextConfig = fs.readFileSync(path.resolve("next.config.ts"), "utf8");
  assert.ok(
    nextConfig.includes('source: "/icon.svg", destination: "/api/branding/tab-icon"'),
    "the public /icon.svg URL is preserved",
  );

  const og = fs.readFileSync(path.resolve("src/app/brand/og-share.png/route.ts"), "utf8");
  assert.ok(og.includes("activeTheme"));
  assert.ok(og.includes("ogSharePng"));

  // The theme version travels in the metadata URL so stale tab-icon and
  // social-preview caches refetch when the theme (or its artwork) changes.
  const version = assetLib.themedVersion(theme.version);
  assert.equal(version, `v=${theme.version}-${assetLib.ASSET_REVISION}`);
  assert.equal(brandAssets(theme).favicon32.split("?")[1], version, "one version token for every themed surface");
  const layout = fs.readFileSync(path.resolve("src/app/layout.tsx"), "utf8");
  assert.ok(layout.includes("themedVersion(branding.version)"), "metadata reads the active theme version");
  assert.ok(layout.includes("const tabIcon = `/icon.svg?${version}`"), "the tab icon URL is versioned");
  assert.ok(layout.includes("const shareImage = `/brand/og-share.png?${version}`"), "the share card URL is versioned");
  assert.ok(/twitter:\s*\{\s*\.\.\.BASE_METADATA\.twitter,\s*images:\s*\[shareImage\]/.test(layout), "Twitter uses the versioned card");
});

test("every built-in theme keeps the share-card lockup aligned and unclipped", async () => {
  const rows = [{ slug: "default", theme: null }, ...BUILTIN_THEMES.map((theme) => ({ slug: theme.slug, theme }))];
  const boxes = [];
  for (const { slug, theme } of rows) {
    const card = await iconLib.ogSharePng(theme);
    const { data, info } = await sharp(card).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
    for (let y = 60; y < 230; y++) {
      for (let x = 145; x < 520; x++) {
        const i = (y * info.width + x) * 4;
        if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    boxes.push({ slug, minX, maxX, maxY });
  }
  const base = boxes[0];
  // The lettering must not shrink when a prop makes the lockup taller: a
  // height-based scale used to pull New Year and Summer in by 20-25px.
  for (const box of boxes.slice(1)) {
    assert.ok(Math.abs(box.minX - base.minX) <= 1, `${box.slug} text starts at the same x`);
    assert.ok(Math.abs(box.maxX - base.maxX) <= 1, `${box.slug} text ends at the same x`);
    assert.ok(Math.abs(box.maxY - base.maxY) <= 3, `${box.slug} text sits on the same baseline`);
  }
  // A prop must not be cut off by the generated wordmark canvas.
  for (const theme of BUILTIN_THEMES) {
    const png = await iconLib.themeWordmarkPng(theme);
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const alphaAt = (x, y) => data[(y * info.width + x) * 4 + 3];
    for (let x = 0; x < info.width; x++) {
      assert.ok(alphaAt(x, 0) <= 8, `${theme.slug} prop clipped at the top`);
      assert.ok(alphaAt(x, info.height - 1) <= 8, `${theme.slug} prop clipped at the bottom`);
    }
    for (let y = 0; y < info.height; y++) {
      assert.ok(alphaAt(0, y) <= 8, `${theme.slug} prop clipped at the left`);
      assert.ok(alphaAt(info.width - 1, y) <= 8, `${theme.slug} prop clipped at the right`);
    }
  }
});
