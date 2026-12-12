/**
 * Seasonal brand asset pipeline.
 *
 * Source of truth is the untouched Zenvio artwork: public/brand/icon-512.png,
 * zenvio-primary.svg, zenvio-reversed.svg and the two symbol SVGs. Each theme
 * adds one compact prop (Santa hat, pumpkin, hearts, blossom...) anchored to
 * the top-right corner of the mark, at a fixed proportion of the mark so it
 * stays legible from a 32px favicon to the booking header.
 *
 * The logo itself is never redrawn, recoloured or padded: the prop overlaps
 * the existing artwork instead of living in a margin. The seasonal symbol is
 * full-bleed like the original symbol, so theme switching does not shrink the
 * mark in compact slots such as Zenvio HQ.
 *
 * Produces, for the default set and every theme:
 *   {slug}-512.png, -192.png, -maskable-512.png, -apple-180.png, -favicon-32.png
 *   {slug}-wordmark.png, -wordmark-reversed.png   (960x235 transparent canvas)
 *   {slug}-symbol.png,   -symbol-reversed.png     (256x256 transparent)
 *
 * Usage: node scripts/seasonal-icons.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BRAND = path.join(root, "public/brand");
const BASE = path.join(BRAND, "icon-512.png");
const PRIMARY_SVG = path.join(BRAND, "zenvio-primary.svg");
const REVERSED_SVG = path.join(BRAND, "zenvio-reversed.svg");
const SYMBOL_SVG = path.join(BRAND, "zenvio-symbol.svg");
const SYMBOL_REVERSED_SVG = path.join(BRAND, "zenvio-symbol-reversed.svg");
const OUT = path.join(BRAND, "seasonal");
const SIZE = 512;
const SYMBOL_SIZE = 256;
const COBALT = "#365cff";

/* ------------------------------------------------------------------ */
/* Prop placement                                                      */
/* ------------------------------------------------------------------ */

/**
 * Every prop is drawn in a local 100-unit box whose origin is the point where
 * it meets the logo (bottom centre of the brim/base). `span` is the prop's
 * width as a fraction of the mark width; the anchor is the top-right corner of
 * the mark, so the same geometry works for the icon, the symbol and the icon
 * inside the wordmark lockup.
 */
const PROP = { span: 0.58, x: 0.66, y: 0.39, rotate: -10 };

/** Placement of the icon inside the padded 960x235 wordmark canvas. */
const LOCKUP_ICON = { x: 108, y: 32, w: 169, h: 169 };

/* ------------------------------------------------------------------ */
/* Reusable shapes                                                     */
/* ------------------------------------------------------------------ */

const snowflake = (x, y, r, color = "#ffffff", opacity = 0.92) => `
  <g transform="translate(${x} ${y})" stroke="${color}" stroke-width="${Math.max(2, r / 5)}" stroke-linecap="round" opacity="${opacity}">
    ${[0, 60, 120].map((a) => `<line x1="${-r}" y1="0" x2="${r}" y2="0" transform="rotate(${a})"/>`).join("")}
  </g>`;

const heart = (x, y, s, color) => `
  <path transform="translate(${x} ${y}) scale(${s})" fill="${color}"
    d="M0 6 C-10 -4 -20 -2 -20 8 C-20 18 -8 26 0 32 C8 26 20 18 20 8 C20 -2 10 -4 0 6Z"/>`;

const star = (x, y, r, color = "#ffffff", opacity = 1) => {
  const points = Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const radius = i % 2 === 0 ? r : r * 0.42;
    return `${(x + Math.cos(angle) * radius).toFixed(1)},${(y + Math.sin(angle) * radius).toFixed(1)}`;
  }).join(" ");
  return `<polygon points="${points}" fill="${color}" opacity="${opacity}"/>`;
};

const leaf = (x, y, s, rotate, color) => `
  <g transform="translate(${x} ${y}) rotate(${rotate}) scale(${s}) translate(-16 -14)" fill="${color}">
    <path d="M16 0 L 22 -12 L 28 -8 L 30 -22 L 36 -8 L 44 -12 L 40 0 L 52 6 L 40 11 L 42 24 L 27 15 L 20 28 L 14 14 L 2 18 L 6 6 L -4 2Z"/>
    <path d="M24 8 L 30 20" stroke="rgba(90,40,0,.3)" stroke-width="2"/>
  </g>`;

const blossom = (x, y, r, petal = "#ffffff", core = "#ffcf5c") => `
  <g transform="translate(${x} ${y})">
    ${[0, 72, 144, 216, 288]
      .map(
        (a) =>
          `<ellipse cx="${(Math.cos((a * Math.PI) / 180) * r * 0.62).toFixed(1)}" cy="${(Math.sin((a * Math.PI) / 180) * r * 0.62).toFixed(1)}" rx="${(r * 0.5).toFixed(1)}" ry="${(r * 0.36).toFixed(1)}" transform="rotate(${a})" fill="${petal}" stroke="#c9d6ff" stroke-width="1" opacity="0.98"/>`,
      )
      .join("")}
    <circle r="${(r * 0.3).toFixed(1)}" fill="${core}"/>
  </g>`;

/* ------------------------------------------------------------------ */
/* Theme props, anchored at the mark's top-right corner                */
/* ------------------------------------------------------------------ */

const PROPS = {
  christmas: `
    <path d="M-36 -12 C -30 -30 -6 -40 14 -45 C 24 -47 30 -51 32 -56 C 38 -47 36 -36 28 -28 C 15 -16 0 -9 -14 -8 Z" fill="#e23b3b"/>
    <path d="M-24 -14 C -16 -28 2 -35 16 -40" stroke="#ff9a9a" stroke-width="4" fill="none" stroke-linecap="round" opacity="0.55"/>
    <circle cx="32" cy="-55" r="8.5" fill="#ffffff" stroke="#c9d6ff" stroke-width="2"/>
    <rect x="-40" y="-14" width="78" height="17" rx="8.5" fill="#ffffff" stroke="#c9d6ff" stroke-width="2"/>
    <path d="M-36 -6 H 34" stroke="#e7edff" stroke-width="2" stroke-linecap="round"/>`,
  halloween: `
    <g>
      <ellipse cx="0" cy="-28" rx="46" ry="32" fill="#e8821c"/>
      <ellipse cx="-22" cy="-28" rx="13" ry="30" fill="#f59a2e"/>
      <ellipse cx="22" cy="-28" rx="13" ry="30" fill="#f59a2e"/>
      <ellipse cx="-6" cy="-38" rx="16" ry="12" fill="#ffb347" opacity="0.45"/>
      <path d="M-4 -57 q 2 -12 10 -14 q 0 8 4 12 Z" fill="#5c8b3a"/>
      <path d="M12 -58 q 14 -10 22 -2 q -10 10 -22 6 Z" fill="#6fa34a"/>
      <path d="M-24 -24 l 10 -8 10 8 Z" fill="#2a1c10" opacity="0.75"/>
      <path d="M2 -24 l 10 -8 10 8 Z" fill="#2a1c10" opacity="0.75"/>
      <path d="M-14 10 q 14 9 28 0 q -14 5 -28 0 Z" fill="#2a1c10" opacity="0.75"/>
    </g>`,
  valentines: `
    <g>
      <path d="M-2 -8 C -26 -26 -50 -20 -50 0 C -50 24 -24 40 -2 54 C 20 40 46 24 46 0 C 46 -20 22 -26 -2 -8 Z" fill="#e84a6f"/>
      <path d="M-30 -2 C -34 -14 -22 -18 -14 -10" stroke="#ff9fb6" stroke-width="4" fill="none" stroke-linecap="round" opacity="0.8"/>
      <path transform="translate(34 -12) scale(0.62)" d="M0 6 C-10 -4 -20 -2 -20 8 C-20 18 -8 26 0 32 C8 26 20 18 20 8 C20 -2 10 -4 0 6Z" fill="#ff7f9e" stroke="#ffffff" stroke-width="3"/>
    </g>`,
  newyear: `
    <g>
      <path d="M-34 0 L 30 0 L 6 -64 Z" fill="#e7b63f"/>
      <path d="M-26 -14 L 22 -14 L 18 -26 L -22 -26 Z" fill="#e84a6f"/>
      <path d="M-18 -34 L 15 -34 L 11 -46 L -14 -46 Z" fill="#5b78e8"/>
      <circle cx="6" cy="-68" r="8" fill="#e84a6f"/>
      ${[
        [-52, -52, "#e84a6f"],
        [50, -34, "#5b78e8"],
        [-48, -18, "#e7b63f"],
        [58, -60, "#e7b63f"],
        [30, -76, "#5b78e8"],
      ]
        .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="${c}"/>`)
        .join("")}
    </g>`,
  independence: `
    <g>
      <circle cx="0" cy="-30" r="40" fill="#365cff" stroke="#ffffff" stroke-width="3"/>
      ${star(0, -30, 27, "#ffffff")}
      <path d="M-18 -2 L -14 26 L -4 18 L 4 26 L 8 -2 Z" fill="#e63946"/>
      <path d="M-8 -2 L -6 18 L 0 13 L 6 18 L 8 -2 Z" fill="#ffffff" opacity="0.9"/>
    </g>`,
  spring: `
    <g>
      <path d="M-18 2 C -28 -18 -10 -30 2 -18 C 14 -34 34 -28 30 -8 C 22 6 4 4 0 -2 C -6 8 -14 10 -18 2 Z" fill="#3f8f52"/>
      ${blossom(-14, -34, 15, "#ffd6e7")}
      ${blossom(18, -24, 12, "#ffffff")}
      <circle cx="2" cy="-8" r="4" fill="#ffcf5c"/>
    </g>`,
  autumn: `
    <g>
      ${leaf(-18, -32, 0.95, 25, "#e76f2e")}
      ${leaf(22, -22, 0.8, 120, "#c8452a")}
      ${leaf(2, -58, 0.7, 200, "#f2a03d")}
    </g>`,
  summer: `
    <g>
      ${Array.from({ length: 12 }, (_, i) => {
        const a = (Math.PI / 6) * i;
        return `<line x1="${(Math.cos(a) * 30).toFixed(1)}" y1="${(-34 + Math.sin(a) * 30).toFixed(1)}" x2="${(Math.cos(a) * 44).toFixed(1)}" y2="${(-34 + Math.sin(a) * 44).toFixed(1)}" stroke="#e7a92e" stroke-width="5" stroke-linecap="round"/>`;
      }).join("")}
      <circle cx="0" cy="-34" r="28" fill="#ffcf5c"/>
      <circle cx="-8" cy="-42" r="9" fill="#ffe29a" opacity="0.7"/>
    </g>`,
  thanksgiving: `
    <g>
      <ellipse cx="0" cy="-24" rx="42" ry="30" fill="#e8821c"/>
      <ellipse cx="-20" cy="-24" rx="12" ry="28" fill="#f59a2e"/>
      <ellipse cx="20" cy="-24" rx="12" ry="28" fill="#f59a2e"/>
      <path d="M-4 -52 q 2 -10 9 -12 q 0 7 4 10 Z" fill="#5c8b3a"/>
      ${leaf(-44, -14, 0.55, 30, "#b85a22")}
      ${leaf(38, -44, 0.5, 200, "#b04a2c")}
    </g>`,
  easter: `
    <g>
      <ellipse cx="0" cy="-30" rx="26" ry="34" fill="#ffd6e7" stroke="#e6a9c2" stroke-width="2"/>
      <path d="M-23 -36 q 23 10 46 0 M -25 -22 q 25 12 50 0" stroke="#ffffff" stroke-width="6" fill="none"/>
      ${blossom(-36, -4, 13, "#ffffff")}
      ${blossom(36, -10, 11, "#ffd6e7")}
      <path d="M-30 6 C -42 -6 -28 -16 -20 -6 C -14 -18 0 -16 -2 -4 Z" fill="#7cc47f"/>
    </g>`,
};

/**
 * Prop markup in target-canvas coordinates. `mark` is the logo's rectangle;
 * `span` keeps the prop at the same proportion of the mark everywhere.
 */
function propMarkup(slug, mark, id) {
  const art = PROPS[slug];
  if (!art) return "";
  const scale = (mark.w * PROP.span) / 100;
  const x = mark.x + mark.w * PROP.x;
  const y = mark.y + mark.h * PROP.y;
  return `<defs>
      <filter id="${id}" x="-40%" y="-40%" width="180%" height="180%">
        <feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#0b1533" flood-opacity="0.32"/>
      </filter>
    </defs>
    <g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${PROP.rotate}) scale(${scale.toFixed(4)})" filter="url(#${id})">${art}</g>`;
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

const LABELS = {
  christmas: "Christmas",
  halloween: "Halloween",
  valentines: "Valentine's Day",
  newyear: "New Year's",
  independence: "Independence Day",
  spring: "Easter / Spring",
  autumn: "Fall / Autumn",
  summer: "Summer",
  thanksgiving: "Thanksgiving",
  easter: "Easter",
};

const WORD_W = 960;
const WORD_H = 235;
const LOCKUP_W = 760;
const LOCKUP_X = 100;
const LOCKUP_Y = 24;

async function themedIcon(slug) {
  const overlay = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${propMarkup(
        slug,
        { x: 0, y: 0, w: SIZE, h: SIZE },
        "icon-prop",
      )}</svg>`,
    ),
  )
    .png()
    .toBuffer();
  return sharp(BASE).composite([{ input: overlay }]).png().toBuffer();
}

async function maskable(buffer) {
  const inner = await sharp(buffer).resize(410, 410, { fit: "contain" }).png().toBuffer();
  return sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: COBALT } })
    .composite([{ input: inner, left: 51, top: 51 }])
    .png()
    .toBuffer();
}

/** Rasterise an original lockup SVG, pad it, then draw the prop on its icon. */
async function lockupCanvas(svgPath, slug) {
  const art = await sharp(svgPath, { density: 288 }).resize({ width: LOCKUP_W }).png().toBuffer();
  const meta = await sharp(art).metadata();
  const height = Math.round(LOCKUP_W * (meta.height / meta.width));
  const padded = await sharp(art)
    .extend({
      top: LOCKUP_Y,
      bottom: WORD_H - LOCKUP_Y - height,
      left: LOCKUP_X,
      right: WORD_W - LOCKUP_X - LOCKUP_W,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
  if (!slug) return padded;
  const overlay = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${WORD_W}" height="${WORD_H}" viewBox="0 0 ${WORD_W} ${WORD_H}">${propMarkup(
        slug,
        LOCKUP_ICON,
        "lockup-prop",
      )}</svg>`,
    ),
  )
    .png()
    .toBuffer();
  return sharp(padded).composite([{ input: overlay }]).png().toBuffer();
}

/**
 * The seasonal symbol keeps the original artwork full-bleed inside 256px, so a
 * compact slot (Zenvio HQ uses 22px) shows the same mark size as the untuned
 * symbol instead of a logo shrunk to two thirds by decoration padding.
 */
async function symbolCanvas(svgPath, slug) {
  const art = await sharp(svgPath, { density: 288 })
    .resize(SYMBOL_SIZE, SYMBOL_SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  if (!slug) return art;
  const overlay = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${SYMBOL_SIZE}" height="${SYMBOL_SIZE}" viewBox="0 0 ${SYMBOL_SIZE} ${SYMBOL_SIZE}">${propMarkup(
        slug,
        { x: 0, y: 0, w: SYMBOL_SIZE, h: SYMBOL_SIZE },
        "symbol-prop",
      )}</svg>`,
    ),
  )
    .png()
    .toBuffer();
  return sharp(art).composite([{ input: overlay }]).png().toBuffer();
}

async function write(file, buffer) {
  fs.writeFileSync(path.join(OUT, file), buffer);
}

const SLUGS = Object.keys(PROPS);
const results = [];
fs.mkdirSync(OUT, { recursive: true });
for (const name of fs.readdirSync(OUT)) {
  if (name.endsWith("-accent.png")) fs.unlinkSync(path.join(OUT, name));
}

async function emitSet(slug, label) {
  const prefix = slug ?? "default";
  const themed = slug ? await themedIcon(slug) : null;
  const icon512Buffer = themed ?? fs.readFileSync(BASE);
  const assets = {};

  if (!slug) fs.copyFileSync(BASE, path.join(OUT, "default-512.png"));
  else await write(`${prefix}-512.png`, themed);

  assets.icon512 = `/brand/seasonal/${prefix}-512.png`;
  assets.icon192 = `/brand/seasonal/${prefix}-192.png`;
  assets.apple180 = `/brand/seasonal/${prefix}-apple-180.png`;
  assets.maskable512 = `/brand/seasonal/${prefix}-maskable-512.png`;
  assets.favicon32 = `/brand/seasonal/${prefix}-favicon-32.png`;

  await write(`${prefix}-192.png`, await sharp(icon512Buffer).resize(192, 192).png().toBuffer());
  await write(`${prefix}-apple-180.png`, await sharp(icon512Buffer).resize(180, 180).png().toBuffer());
  await write(`${prefix}-favicon-32.png`, await sharp(icon512Buffer).resize(32, 32).png().toBuffer());
  await write(`${prefix}-maskable-512.png`, await maskable(icon512Buffer));

  assets.wordmark = `/brand/seasonal/${prefix}-wordmark.png`;
  assets.wordmarkReversed = `/brand/seasonal/${prefix}-wordmark-reversed.png`;
  assets.symbol = `/brand/seasonal/${prefix}-symbol.png`;
  assets.symbolReversed = `/brand/seasonal/${prefix}-symbol-reversed.png`;

  await write(`${prefix}-wordmark.png`, await lockupCanvas(PRIMARY_SVG, slug));
  await write(`${prefix}-wordmark-reversed.png`, await lockupCanvas(REVERSED_SVG, slug));
  await write(`${prefix}-symbol.png`, await symbolCanvas(SYMBOL_SVG, slug));
  await write(`${prefix}-symbol-reversed.png`, await symbolCanvas(SYMBOL_REVERSED_SVG, slug));

  results.push({ slug: slug ?? "default", label, assets });
  console.log(`wrote ${prefix}: 512, 192, maskable-512, apple-180, favicon-32, wordmark x2, symbol x2`);
}

await emitSet(null, "Default Zenvio");
for (const slug of SLUGS) await emitSet(slug, LABELS[slug]);

const SCHEDULE_HINTS = {
  christmas: "December 1 – December 26",
  halloween: "October 15 – October 31",
  valentines: "February 1 – February 14",
  newyear: "December 27 – January 5",
  independence: "July 1 – July 5",
  spring: "March 1 – May 31",
  autumn: "September 1 – October 31",
  summer: "June 1 – August 31",
  thanksgiving: "November 1 – Thanksgiving Day",
  easter: "Palm Sunday – Easter Monday",
};

const index = {
  generatedAt: new Date().toISOString(),
  source: {
    icon: "/brand/icon-512.png",
    wordmark: "/brand/zenvio-primary.svg",
    wordmarkReversed: "/brand/zenvio-reversed.svg",
    symbol: "/brand/zenvio-symbol.svg",
    symbolReversed: "/brand/zenvio-symbol-reversed.svg",
  },
  note: "Seasonal props are anchored to the top-right of the original Zenvio mark. The logo's shapes, colours, lettering and lockup proportions are unchanged, and the decoration overlaps the artwork rather than sitting in the margins.",
  default: {
    label: "Default Zenvio",
    schedule: "Always",
    assets: results.find((entry) => entry.slug === "default").assets,
  },
  themes: results
    .filter((entry) => entry.slug !== "default")
    .map((entry) => ({
      slug: entry.slug,
      label: entry.label,
      schedule: SCHEDULE_HINTS[entry.slug] ?? null,
      assets: entry.assets,
      icons: {
        "192": entry.assets.icon192,
        "512": entry.assets.icon512,
        maskable512: entry.assets.maskable512,
        apple180: entry.assets.apple180,
      },
    })),
};
fs.writeFileSync(path.join(OUT, "manifest.json"), `${JSON.stringify(index, null, 2)}\n`);
console.log(`wrote manifest.json with ${index.themes.length} themes`);

/* ------------------------------------------------------------------ */
/* Verification                                                        */
/* ------------------------------------------------------------------ */

const problems = [];
const expected = [
  [960, 235, "wordmark"],
  [960, 235, "wordmark-reversed"],
  [256, 256, "symbol"],
  [256, 256, "symbol-reversed"],
  [512, 512, "512"],
  [192, 192, "192"],
  [512, 512, "maskable-512"],
  [180, 180, "apple-180"],
  [32, 32, "favicon-32"],
];

for (const entry of results) {
  for (const [width, height, suffix] of expected) {
    const file = path.join(OUT, `${entry.slug}-${suffix}.png`);
    if (!fs.existsSync(file)) {
      problems.push(`missing ${path.basename(file)}`);
      continue;
    }
    const meta = await sharp(file).metadata();
    if (meta.width !== width || meta.height !== height) {
      problems.push(`${path.basename(file)} is ${meta.width}x${meta.height}, expected ${width}x${height}`);
    }
    if (suffix.startsWith("wordmark") || suffix.startsWith("symbol")) {
      if (!meta.hasAlpha) problems.push(`${path.basename(file)} has no alpha channel`);
      const corner = await sharp(file).extract({ left: 1, top: 1, width: 1, height: 1 }).raw().toBuffer();
      if (corner[3] !== 0) problems.push(`${path.basename(file)} corner is not transparent`);
    }
  }
}

/**
 * A decoration that only sits in the margins is the bug this pipeline fixes.
 * Prove that each themed asset differs from the default inside the logo mark
 * itself, which can only happen if the prop overlaps the artwork.
 */
const DEFAULT_ICON = path.join(OUT, "default-512.png");
const DEFAULT_SYMBOL = path.join(OUT, "default-symbol.png");
const DEFAULT_WORDMARK = path.join(OUT, "default-wordmark.png");

async function changedInside(themedFile, baseFile, region, minimum) {
  const box = {
    left: region.left ?? region.x,
    top: region.top ?? region.y,
    width: region.width ?? region.w,
    height: region.height ?? region.h,
  };
  const load = async (file) => sharp(file).extract(box).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [themed, base] = await Promise.all([load(themedFile), load(baseFile)]);
  let changed = 0;
  for (let i = 0; i < themed.data.length; i += 4) {
    if (Math.abs(themed.data[i] - base.data[i]) > 16 || Math.abs(themed.data[i + 3] - base.data[i + 3]) > 16) {
      changed += 1;
    }
  }
  return changed >= minimum ? changed : 0;
}

for (const entry of results) {
  if (entry.slug === "default") continue;
  const checks = [
    ["512", DEFAULT_ICON, { left: 0, top: 0, width: 512, height: 512 }, 400],
    ["symbol", DEFAULT_SYMBOL, { left: 0, top: 0, width: 256, height: 256 }, 200],
    ["wordmark", DEFAULT_WORDMARK, LOCKUP_ICON, 120],
  ];
  for (const [suffix, baseFile, region, minimum] of checks) {
    const changed = await changedInside(path.join(OUT, `${entry.slug}-${suffix}.png`), baseFile, region, minimum);
    if (!changed) problems.push(`${entry.slug}-${suffix}.png has no decoration over the logo mark`);
  }
}

const files = fs.readdirSync(OUT).filter((name) => name.endsWith(".png"));
if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const problem of problems) console.error(` - ${problem}`);
  process.exitCode = 1;
} else {
  console.log(
    `\nverified ${files.length} PNGs across ${results.length} sets (${SLUGS.length} themes + default); every themed mark has a prop over its artwork, symbols are full-bleed, lockups keep alpha and transparent corners`,
  );
}
