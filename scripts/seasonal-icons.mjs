/**
 * Seasonal brand asset pipeline.
 *
 * Source of truth for the mark is public/brand/icon-512.png and the shipped
 * wordmark SVGs. Every seasonal asset is those originals with a small vector
 * decoration composited near an outer edge; the cobalt background, the white Z,
 * the wordmark lettering and the lockup proportions are never redrawn.
 *
 * Produces, for the default set and every theme:
 *   {slug}-512.png, -192.png, -maskable-512.png, -apple-180.png, -favicon-32.png
 *   {slug}-wordmark.png, -wordmark-reversed.png   (960x235 transparent canvas)
 *   {slug}-symbol.png,   -symbol-reversed.png     (256x256 transparent)
 *
 * The website lockups pad the original artwork inside a fixed canvas so a theme
 * switch never shifts layout, and so decorations sit in the empty margins
 * instead of over the letters.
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

// The icon's own cobalt, sampled so the maskable canvas matches the artwork.
const COBALT = "#365cff";

/* ------------------------------------------------------------------ */
/* Icon decorations (512x512, composited over the app icon)            */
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

const sunburst = (x, y, r, color) => `
  <g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round">
    <circle r="${r * 0.42}" fill="${color}" stroke="none"/>
    ${Array.from({ length: 8 }, (_, i) => {
      const a = (Math.PI / 4) * i;
      const inner = r * 0.62;
      const outer = r;
      return `<line x1="${(Math.cos(a) * inner).toFixed(1)}" y1="${(Math.sin(a) * inner).toFixed(1)}" x2="${(Math.cos(a) * outer).toFixed(1)}" y2="${(Math.sin(a) * outer).toFixed(1)}"/>`;
    }).join("")}
  </g>`;

const blossom = (x, y, r, petal = "#ffffff", core = "#ffcf5c") => `
  <g transform="translate(${x} ${y})">
    ${[0, 72, 144, 216, 288]
      .map((a) => `<ellipse cx="${(Math.cos((a * Math.PI) / 180) * r * 0.62).toFixed(1)}" cy="${(Math.sin((a * Math.PI) / 180) * r * 0.62).toFixed(1)}" rx="${(r * 0.5).toFixed(1)}" ry="${(r * 0.36).toFixed(1)}" transform="rotate(${a})" fill="${petal}" opacity="0.96"/>`)
      .join("")}
    <circle r="${(r * 0.3).toFixed(1)}" fill="${core}"/>
  </g>`;

const egg = (x, y, s, rotate, color) => `
  <ellipse cx="${x}" cy="${y}" rx="${11 * s}" ry="${15 * s}" transform="rotate(${rotate} ${x} ${y})" fill="${color}" opacity="0.95"/>`;

const DECOR = {
  christmas: `
    ${snowflake(76, 100, 17)}
    ${snowflake(104, 146, 9)}
    ${snowflake(442, 168, 11)}
    ${snowflake(62, 300, 8)}
    <path d="M150 470 Q 200 442 250 466 Q 300 486 360 462 L 372 486 Q 250 512 138 492Z" fill="#f2f8ff" opacity="0.9"/>
    <g transform="translate(404 70) rotate(12)">
      <path d="M-34 14 Q -26 -18 0 -30 Q 26 -18 34 14 Q 0 26 -34 14Z" fill="#e03131"/>
      <path d="M-38 12 Q 0 26 38 12 L 40 26 Q 0 40 -40 26Z" fill="#fff"/>
      <circle cx="0" cy="-34" r="9" fill="#fff"/>
    </g>`,
  halloween: `
    <g transform="translate(420 96)" stroke="#f4f6ff" stroke-width="2.2" opacity="0.5" fill="none" stroke-linecap="round">
      <path d="M-40 -40 A 56 56 0 0 1 16 -40"/>
      <path d="M-40 -26 A 42 42 0 0 1 2 -26"/>
      <path d="M-40 -12 A 28 28 0 0 1 -12 -12"/>
      <path d="M-40 -40 L 16 -40 M -40 -26 L 2 -26 M -40 -12 L -12 -12"/>
      <path d="M-40 -40 L -40 -8 M -26 -40 L -26 -14 M -12 -40 L -12 -20"/>
    </g>
    <g fill="#1b2140" opacity="0.9">
      <path d="M40 200 l 13 -12 l 5 10 q 7 -9 15 -10 q -5 11 -13 16 l 9 4 q -11 9 -20 2 l -7 9 q -5 -11 -2 -19Z"/>
      <path d="M62 300 l 10 -9 l 4 8 q 5 -7 11 -8 q -3 9 -10 13 l 7 3 q -8 7 -15 1 l -5 7 q -3 -8 -2 -15Z"/>
    </g>
    <g transform="translate(408 424)">
      <ellipse cx="0" cy="6" rx="46" ry="38" fill="#f08c1a"/>
      <ellipse cx="-26" cy="6" rx="14" ry="32" fill="#f8a531"/>
      <ellipse cx="26" cy="6" rx="14" ry="32" fill="#f8a531"/>
      <path d="M-4 -30 q 6 -14 16 -10 q -4 8 -2 14Z" fill="#3b7a2a"/>
      <path d="M-22 -2 l 12 -8 12 8Z" fill="#2a1c10"/>
      <path d="M0 -2 l 12 -8 12 8Z" fill="#2a1c10"/>
      <path d="M-14 14 q 14 12 28 0 q -14 6 -28 0Z" fill="#2a1c10"/>
    </g>`,
  valentines: `
    ${heart(414, 74, 1.5, "#ff5d8f")}
    ${heart(452, 122, 1.0, "#ff8fb1")}
    ${heart(370, 128, 0.75, "#ff4d7d")}
    ${heart(84, 414, 0.8, "#ff77a2")}
    <path d="M60 462 Q 150 434 250 460 Q 360 486 452 452" stroke="#ff5d8f" stroke-width="6" fill="none" opacity="0.7" stroke-linecap="round"/>`,
  newyear: `
    <g transform="translate(92 92)" stroke="#ffd166" stroke-width="4" stroke-linecap="round" fill="none">
      ${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="0" y1="0" x2="${(Math.cos((a * Math.PI) / 180) * 46).toFixed(1)}" y2="${(Math.sin((a * Math.PI) / 180) * 46).toFixed(1)}"/>`).join("")}
    </g>
    <g transform="translate(430 122)" stroke="#ffe29a" stroke-width="3" stroke-linecap="round" fill="none">
      ${[20, 80, 140, 200, 260, 320].map((a) => `<line x1="0" y1="0" x2="${(Math.cos((a * Math.PI) / 180) * 30).toFixed(1)}" y2="${(Math.sin((a * Math.PI) / 180) * 30).toFixed(1)}"/>`).join("")}
    </g>
    ${[
      [70, 200, "#ffd166"],
      [120, 150, "#ffb3c7"],
      [430, 230, "#9be7ff"],
      [390, 300, "#ffd166"],
      [160, 430, "#ffb3c7"],
      [330, 452, "#9be7ff"],
    ]
      .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="4" fill="${c}" opacity="0.9"/>`)
      .join("")}`,
  independence: `
    ${star(406, 78, 20)}
    ${star(452, 120, 13)}
    ${star(360, 128, 11)}
    <g transform="translate(96 438)">
      <path d="M0 0 Q 60 -28 130 -18 L 132 2 Q 62 -8 4 18Z" fill="#e63946"/>
      <path d="M2 20 Q 64 -2 132 8 L 132 18 Q 64 10 6 34Z" fill="#fff"/>
      <path d="M6 36 Q 66 16 130 22 L 128 32 Q 66 28 10 48Z" fill="#3a5bff"/>
    </g>`,
  spring: `
    <g transform="translate(414 420)">
      <path d="M-40 30 q 18 -34 44 -12 q 22 -26 38 6 q -22 26 -44 12 q -22 16 -38 -6Z" fill="#2f8f4e"/>
      ${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="${(Math.cos((a * Math.PI) / 180) * 18).toFixed(1)}" cy="${(Math.sin((a * Math.PI) / 180) * 18).toFixed(1)}" rx="13" ry="9" transform="rotate(${a})" fill="#fff" opacity="0.95"/>`).join("")}
      <circle r="9" fill="#ffcf5c"/>
    </g>
    <g stroke="#2f8f4e" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.9">
      <path d="M96 470 q -4 -28 10 -44"/><path d="M118 470 q 2 -30 22 -40"/><path d="M140 470 q 4 -22 20 -28"/>
    </g>
    <g transform="translate(120 118)">
      <path d="M-26 12 q 8 -22 26 -22 q 18 0 26 22 q -26 12 -52 0Z" fill="#2f8f4e" opacity="0.75"/>
      <circle cx="0" cy="0" r="7" fill="#ffd166"/>
    </g>`,
  autumn: `
    ${leaf(452, 84, 1.35, 200, "#e76f2e")}
    ${leaf(486, 150, 0.95, 160, "#f2a03d")}
    ${leaf(398, 130, 0.8, 230, "#c8452a")}
    <g transform="translate(104 420)">
      ${leaf(0, 0, 1.15, 25, "#e76f2e")}
      ${leaf(30, 26, 0.85, 110, "#c8452a")}
      ${leaf(-26, 34, 0.7, 190, "#f2a03d")}
    </g>`,
  summer: `
    ${sunburst(412, 96, 52, "#ffd166")}
    ${sunburst(342, 176, 20, "#ffe29a")}
    <path d="M-20 448 Q 90 410 200 444 Q 320 480 420 440 Q 480 418 532 434 L 532 512 L -20 512Z" fill="#9be7ff" opacity="0.75"/>
    <path d="M-20 480 Q 110 448 240 478 Q 360 506 472 472 Q 508 462 532 470 L 532 512 L -20 512Z" fill="#dce5ff" opacity="0.85"/>
    ${[
      [86, 380, "#dce5ff"],
      [116, 350, "#ffffff"],
      [62, 340, "#9be7ff"],
    ]
      .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="5" fill="${c}" opacity="0.9"/>`)
      .join("")}`,
  thanksgiving: `
    <g transform="translate(72 300)">
      ${leaf(0, 0, 1.0, 20, "#e76f2e")}
      ${leaf(28, 22, 0.8, 100, "#c8452a")}
      ${leaf(-24, 26, 0.7, 180, "#f2a03d")}
    </g>
    ${leaf(452, 84, 1.25, 200, "#e76f2e")}
    ${leaf(486, 146, 0.9, 160, "#f2a03d")}
    <g transform="translate(408 428)">
      <path d="M-34 6 q 26 -34 62 -14 q 24 14 6 32 q -26 22 -52 6 q -18 -10 -16 -24Z" fill="#8a4b23"/>
      <path d="M-34 6 q -16 -22 4 -30 q 14 6 14 22Z" fill="#6d3a1b"/>
      <path d="M28 16 q 16 10 6 22 q -16 -2 -20 -14Z" fill="#8a4b23"/>
      <circle cx="-18" cy="-8" r="3.4" fill="#f2f8ff"/>
      <path d="M34 -18 q 10 -14 22 -12 q -6 12 -18 16Z" fill="#f2a03d"/>
      <path d="M30 2 q 12 -10 24 -6 q -8 12 -20 12Z" fill="#e76f2e"/>
    </g>`,
  easter: `
    <g transform="translate(96 424)">
      <path d="M-30 26 q 22 -40 52 -14 q -14 24 -34 20 q -12 8 -18 -6Z" fill="#7cc47f"/>
      <path d="M-6 26 q 6 -34 30 -40" stroke="#4c9a55" stroke-width="5" fill="none" stroke-linecap="round"/>
      ${blossom(30, -18, 18)}
    </g>
    ${egg(68, 470, 0.9, -12, "#ffd6e7")}
    ${egg(100, 476, 0.75, 8, "#d7e6ff")}
    ${egg(40, 478, 0.7, 16, "#e6f4d8")}
    <g transform="translate(438 116)">
      ${blossom(0, 0, 22)}
      <path d="M-26 26 q 16 -20 30 -6 q -12 16 -30 6Z" fill="#7cc47f"/>
    </g>`,
};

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

/* ------------------------------------------------------------------ */
/* Wordmark decorations (960x235 canvas, padded margins only)          */
/* ------------------------------------------------------------------ */

const WORD_W = 960;
const WORD_H = 235;
const LOCKUP_W = 760;
const LOCKUP_X = 100;
const LOCKUP_Y = 24;

/**
 * `variant` is "primary" (dark lettering, for light surfaces) or
 * "reversed" (white lettering, for dark surfaces). A few decorations need a
 * different colour for each so they stay visible without changing the artwork.
 */
function wordDecor(slug, variant) {
  const dark = variant === "reversed";
  const pale = dark ? "#ffffff" : "#9db4ff";
  const softPale = dark ? "#dfe8ff" : "#b9c8ff";
  const web = dark ? "#ffffff" : "#b9c8ff";
  const bat = dark ? "#e6ebff" : "#2a3154";
  const flake = (x, y, r, opacity = 0.9) => snowflake(x, y, r, pale, opacity);
  const sparkle = (x, y, r, c) => {
    const pts = Array.from({ length: 4 }, (_, i) => (i * Math.PI) / 2);
    return `<g transform="translate(${x} ${y})" fill="${c}">${pts
      .map((a) => `<path d="M0 -${r} Q ${r * 0.16} -${r * 0.16} ${r} 0 Q ${r * 0.16} ${r * 0.16} 0 ${r} Q -${r * 0.16} ${r * 0.16} -${r} 0 Q -${r * 0.16} -${r * 0.16} 0 -${r}Z" transform="rotate(${(a * 180) / Math.PI})"/>`)
      .join("")}</g>`;
  };

  switch (slug) {
    case "christmas":
      return `
        ${flake(50, 52, 13)}
        ${flake(80, 96, 7, 0.8)}
        ${flake(906, 48, 15)}
        ${flake(936, 96, 8)}
        ${flake(52, 190, 9)}
        <path d="M18 206 Q 52 190 84 204 L 84 220 Q 50 210 18 220Z" fill="${dark ? "#eaf4ff" : "#dbe7ff"}" opacity="0.9"/>
        <path d="M878 206 Q 912 192 942 204 L 942 220 Q 910 212 878 220Z" fill="${dark ? "#eaf4ff" : "#dbe7ff"}" opacity="0.8"/>`;
    case "halloween":
      return `
        <g transform="translate(930 18)" stroke="${web}" stroke-width="2" fill="none" opacity="0.65" stroke-linecap="round">
          <path d="M-46 46 A 62 62 0 0 1 16 46"/>
          <path d="M-46 32 A 46 46 0 0 1 2 32"/>
          <path d="M-46 46 L 16 46 M -46 32 L 2 32"/>
          <path d="M-46 46 L -46 8 M -32 46 L -32 12 M -18 46 L -18 20"/>
        </g>
        <g fill="${bat}" opacity="0.85">
          <path d="M42 44 l 11 -10 l 4 8 q 6 -7 12 -8 q -4 9 -11 13 l 7 3 q -9 7 -16 1 l -6 7 q -4 -9 -1 -14Z"/>
          <path d="M78 84 l 8 -7 l 3 6 q 4 -5 9 -6 q -3 7 -8 10 l 5 2 q -7 5 -12 1 l -4 5 q -3 -7 -1 -11Z"/>
        </g>
        <g transform="translate(898 186)">
          <ellipse cx="0" cy="4" rx="26" ry="21" fill="#f08c1a"/>
          <ellipse cx="-14" cy="4" rx="8" ry="18" fill="#f8a531"/>
          <ellipse cx="14" cy="4" rx="8" ry="18" fill="#f8a531"/>
          <path d="M-2 -16 q 4 -8 9 -6 q -2 5 -1 8Z" fill="#3b7a2a"/>
          <path d="M-12 -1 l 7 -5 7 5Z" fill="#2a1c10"/>
          <path d="M0 -1 l 7 -5 7 5Z" fill="#2a1c10"/>
          <path d="M-8 8 q 8 7 16 0 q -8 4 -16 0Z" fill="#2a1c10"/>
        </g>`;
    case "valentines":
      return `
        ${heart(48, 66, 0.8, "#ff8fb1")}
        ${heart(70, 108, 0.55, "#ff5d8f")}
        ${heart(898, 62, 1.1, "#ff5d8f")}
        ${heart(932, 110, 0.7, "#ff8fb1")}
        ${heart(958, 62, 0.5, "#ffb3c7")}
        <path d="M20 202 Q 110 184 200 196" stroke="#ff5d8f" stroke-width="3" fill="none" opacity="0.6" stroke-linecap="round"/>
        <path d="M760 202 Q 850 184 940 196" stroke="#ff5d8f" stroke-width="3" fill="none" opacity="0.6" stroke-linecap="round"/>`;
    case "newyear":
      return `
        <g transform="translate(70 46)" stroke="#ffd166" stroke-width="3" stroke-linecap="round" fill="none">
          ${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="0" y1="0" x2="${(Math.cos((a * Math.PI) / 180) * 26).toFixed(1)}" y2="${(Math.sin((a * Math.PI) / 180) * 26).toFixed(1)}"/>`).join("")}
        </g>
        <g transform="translate(902 56)" stroke="#ffe29a" stroke-width="3" stroke-linecap="round" fill="none">
          ${[15, 72, 130, 190, 250, 310].map((a) => `<line x1="0" y1="0" x2="${(Math.cos((a * Math.PI) / 180) * 34).toFixed(1)}" y2="${(Math.sin((a * Math.PI) / 180) * 34).toFixed(1)}"/>`).join("")}
        </g>
        ${[
          [44, 140, "#ffd166"],
          [86, 172, "#ffb3c7"],
          [936, 150, "#9be7ff"],
          [900, 120, "#ffd166"],
          [58, 42, "#9be7ff"],
        ]
          .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="3.6" fill="${c}" opacity="0.9"/>`)
          .join("")}`;
    case "independence":
      return `
        ${star(64, 58, 16)}
        ${star(96, 98, 10)}
        ${star(900, 54, 15)}
        ${star(934, 92, 10)}
        <g transform="translate(18 196)">
          <path d="M0 0 Q 40 -16 84 -10 L 86 4 Q 42 -2 2 12Z" fill="#e63946"/>
          <path d="M2 14 Q 44 0 86 6 L 86 14 Q 44 8 4 22Z" fill="${dark ? "#ffffff" : "#ffffff"}" opacity="${dark ? 0.9 : 1}"/>
          <path d="M4 24 Q 44 10 84 16 L 82 24 Q 44 20 6 32Z" fill="#3a5bff"/>
        </g>
        <g transform="translate(880 196)" fill="#ffffff">
          ${star(0, 0, 9, "#e9eeff")}
          ${star(24, 10, 7, "#e9eeff")}
        </g>`;
    case "spring":
      return `
        <g transform="translate(52 158)">
          <path d="M-24 24 q 18 -32 42 -10 q -12 20 -30 16 q -10 8 -12 -6Z" fill="#7cc47f"/>
          <path d="M-4 24 q 4 -30 26 -34" stroke="#4c9a55" stroke-width="4" fill="none" stroke-linecap="round"/>
        </g>
        <g transform="translate(902 68)">
          ${blossom(0, 0, 22)}
          <path d="M-26 26 q 16 -20 30 -6 q -12 16 -30 6Z" fill="#7cc47f"/>
        </g>
        <g transform="translate(942 160)">
          <path d="M0 0 q 12 -18 26 -14 q -6 16 -18 20Z" fill="#4c9a55"/>
        </g>
        <circle cx="64" cy="60" r="4" fill="#ffd166"/>
        <circle cx="94" cy="86" r="3" fill="#ff9fc4"/>`;
    case "summer":
      return `
        ${sunburst(900, 56, 34, "#ffd166")}
        ${sunburst(846, 108, 14, "#ffe29a")}
        <path d="M0 214 Q 120 196 240 208 Q 360 220 480 206 Q 600 192 720 206 Q 840 220 960 204 L 960 235 L 0 235Z" fill="#9be7ff" opacity="0.65"/>
        <path d="M0 224 Q 130 208 260 220 Q 400 232 520 218 Q 660 204 780 218 Q 870 228 960 218 L 960 235 L 0 235Z" fill="#dce5ff" opacity="0.9"/>
        <circle cx="64" cy="150" r="4.5" fill="#9be7ff"/>
        <circle cx="90" cy="126" r="3.2" fill="${dark ? "#eaf4ff" : "#c9d8ff"}"/>`;
    case "autumn":
      return `
        ${leaf(66, 68, 1.0, 210, "#e76f2e")}
        ${leaf(96, 108, 0.72, 160, "#f2a03d")}
        ${leaf(900, 62, 1.15, 200, "#e76f2e")}
        ${leaf(936, 112, 0.8, 160, "#c8452a")}
        ${leaf(52, 182, 0.62, 20, "#f2a03d")}
        ${leaf(920, 186, 0.55, 220, "#c8452a")}`;
    case "thanksgiving":
      return `
        <g transform="translate(62 92)">
          ${leaf(0, 0, 0.9, 20, "#e76f2e")}
          ${leaf(26, 20, 0.7, 100, "#c8452a")}
          ${leaf(-20, 24, 0.6, 180, "#f2a03d")}
        </g>
        <g transform="translate(898 76)">
          ${leaf(0, 0, 0.85, 200, "#e76f2e")}
          ${leaf(30, 24, 0.6, 150, "#f2a03d")}
        </g>
        <g transform="translate(900 170)" stroke="#c98a2e" stroke-width="2.4" fill="none" stroke-linecap="round" opacity="0.9">
          <path d="M0 22 q 2 -22 12 -34"/>
          <path d="M4 8 l 8 -4 M6 14 l 9 -3 M8 20 l 9 -2 M-4 10 l -7 -5 M-2 16 l -8 -4"/>
        </g>
        <circle cx="60" cy="52" r="3.4" fill="#f2a03d"/>`;
    case "easter":
      return `
        <g transform="translate(56 92)">
          ${blossom(0, 0, 16)}
          <path d="M-18 18 q 12 -16 24 -6 q -10 12 -24 6Z" fill="#7cc47f"/>
        </g>
        ${egg(74, 188, 0.8, -12, "#ffd6e7")}
        ${egg(104, 192, 0.62, 8, "#d7e6ff")}
        <g transform="translate(902 84)">
          ${blossom(0, 0, 18)}
          <path d="M-22 22 q 14 -16 26 -4 q -11 13 -26 4Z" fill="#7cc47f"/>
        </g>
        ${sparkle(940, 168, 6, "#ffd6e7")}
        ${sparkle(56, 150, 5, "#d7e6ff")}`;
    default:
      return "";
  }
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function svgFor(slug) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
    ${DECOR[slug] ?? ""}
  </svg>`;
}

async function themedBuffer(slug) {
  const overlay = await sharp(Buffer.from(svgFor(slug))).png().toBuffer();
  return sharp(BASE).composite([{ input: overlay }]).png().toBuffer();
}

async function maskable(buffer) {
  const inner = await sharp(buffer).resize(410, 410, { fit: "contain" }).png().toBuffer();
  return sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: COBALT } })
    .composite([{ input: inner, left: 51, top: 51 }])
    .png()
    .toBuffer();
}

async function write(file, buffer) {
  fs.writeFileSync(path.join(OUT, file), buffer);
}

/** Rasterise an original lockup SVG and pad it on the shared fixed canvas. */
async function lockupCanvas(svgPath, decorated) {
  const art = await sharp(svgPath, { density: 288 })
    .resize({ width: LOCKUP_W })
    .png()
    .toBuffer();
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
  if (!decorated) return padded;
  const decor = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${WORD_W}" height="${WORD_H}" viewBox="0 0 ${WORD_W} ${WORD_H}">${decorated}</svg>`,
    ),
  )
    .png()
    .toBuffer();
  return sharp(padded).composite([{ input: decor }]).png().toBuffer();
}

/**
 * The symbol has no background tile, so it is inset inside the same 256 canvas
 * for every theme. That keeps the compact logo the same size when a theme
 * switches, and leaves an outer ring where decorations sit without covering
 * the Z.
 */
async function symbolCanvas(svgPath, slug, reversed = false) {
  const INNER = 170;
  const art = await sharp(svgPath, { density: 288 })
    .resize(INNER, INNER, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const offset = Math.round((256 - INNER) / 2);
  const canvas = await sharp({
    create: { width: 256, height: 256, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: art, left: offset, top: offset }])
    .png()
    .toBuffer();
  if (!slug) return canvas;
  // White decorations vanish on light headers, so the light variant shifts
  // them to pale cobalt. The reversed variant keeps the white artwork.
  const lightSafe = reversed
    ? DECOR[slug]
    : DECOR[slug]
        .replaceAll("#ffffff", "#a9bcff")
        .replaceAll("#f4f6ff", "#b9c8ff")
        .replaceAll("#f2f8ff", "#dbe7ff");
  // 512-space decorations halve into the 256 canvas; the inset artwork leaves
  // the outer ring clear so nothing lands on the white Z.
  const decor = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 512 512"><g opacity="0.95">${lightSafe}</g></svg>`,
    ),
  )
    .png()
    .toBuffer();
  return sharp(canvas).composite([{ input: decor }]).png().toBuffer();
}

/* ------------------------------------------------------------------ */
/* Accent overlays (transparent sprites drawn around the live SVG logo) */
/* ------------------------------------------------------------------ */

/**
 * The website renders the original SVG at its natural size and lays one of
 * these sprites over it, so switching themes never rescales the logo. The
 * canvas is deliberately larger than the artwork (96px sides, 23.5px top and
 * bottom for the lockup; a 38px ring for the symbol) and a mask guarantees the
 * artwork area stays fully transparent.
 *
 * Colours are mid-tone on purpose: each decoration has at least ~3:1 contrast
 * against both white (#ffffff) and the midnight header (#151b38), so the same
 * sprite works in light and dark chrome without a second file.
 */
const ACCENT_W = 1152;
const ACCENT_H = 282;
const ACCENT_INSET_X = 96;
const ACCENT_INSET_Y = 23.5;

const SYMBOL_ACCENT = 332;
const SYMBOL_ACCENT_INSET = 38;

const ACCENT = {
  christmas: `
    ${snowflake(44, 46, 15, "#5b78e8", 0.95)}
    ${snowflake(78, 84, 8, "#5b78e8", 0.8)}
    ${snowflake(1106, 52, 17, "#5b78e8", 0.95)}
    ${snowflake(1076, 96, 8, "#5b78e8", 0.75)}
    ${snowflake(50, 236, 9, "#5b78e8", 0.8)}
    ${snowflake(1102, 240, 10, "#5b78e8", 0.8)}
    <path d="M0 272 Q 140 258 300 270 Q 460 282 620 268 Q 800 254 950 270 Q 1060 280 1152 266 L 1152 282 L 0 282Z" fill="#5b78e8" opacity="0.35"/>
    <circle cx="330" cy="278" r="2.4" fill="#5b78e8" opacity="0.7"/>
    <circle cx="820" cy="276" r="2" fill="#c4455f" opacity="0.75"/>
    <circle cx="640" cy="279" r="1.8" fill="#5b78e8" opacity="0.7"/>`,
  halloween: `
    <g transform="translate(1100 30)" stroke="#8a95c2" stroke-width="2" fill="none" opacity="0.85" stroke-linecap="round">
      <path d="M-30 30 A 42 42 0 0 1 12 30"/>
      <path d="M-30 20 A 30 30 0 0 1 0 20"/>
      <path d="M-30 30 L 12 30 M -30 20 L 0 20"/>
      <path d="M-30 30 L -30 4 M -19 30 L -19 8 M -8 30 L -8 14"/>
    </g>
    <g fill="#6b76a8" opacity="0.95">
      <path d="M40 34 l 11 -10 l 4 8 q 6 -7 12 -8 q -4 9 -11 13 l 7 3 q -9 7 -16 1 l -6 7 q -4 -9 -1 -14Z"/>
      <path d="M74 74 l 8 -7 l 3 6 q 4 -5 9 -6 q -3 7 -8 10 l 5 2 q -7 5 -12 1 l -4 5 q -3 -7 -1 -11Z"/>
    </g>
    <g transform="translate(1102 250)">
      <ellipse cx="0" cy="0" rx="20" ry="16" fill="#b4761f"/>
      <ellipse cx="-10" cy="0" rx="6" ry="13" fill="#c4862d"/>
      <ellipse cx="10" cy="0" rx="6" ry="13" fill="#c4862d"/>
      <path d="M-2 -14 q 3 -6 7 -4 q -2 4 -1 6Z" fill="#3f8f52"/>
      <path d="M-9 -2 l 5 -4 5 4Z" fill="#2a1c10" fill-opacity="0.6"/>
      <path d="M0 -2 l 5 -4 5 4Z" fill="#2a1c10" fill-opacity="0.6"/>
    </g>
    <circle cx="48" cy="246" r="2.2" fill="#6b76a8" opacity="0.7"/>`,
  valentines: `
    ${heart(46, 40, 1.15, "#cf4f78")}
    ${heart(84, 82, 0.7, "#b03a62")}
    ${heart(1104, 44, 1.3, "#cf4f78")}
    ${heart(1070, 92, 0.75, "#b03a62")}
    ${heart(1122, 96, 0.5, "#cf4f78")}
    <path d="M0 262 Q 120 244 220 258" stroke="#cf4f78" stroke-width="3" fill="none" opacity="0.55" stroke-linecap="round"/>
    <path d="M932 262 Q 1032 244 1152 258" stroke="#cf4f78" stroke-width="3" fill="none" opacity="0.55" stroke-linecap="round"/>`,
  newyear: `
    <g transform="translate(56 46)" stroke="#a8801f" stroke-width="3" stroke-linecap="round" fill="none">
      ${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="0" y1="0" x2="${(Math.cos((a * Math.PI) / 180) * 24).toFixed(1)}" y2="${(Math.sin((a * Math.PI) / 180) * 24).toFixed(1)}"/>`).join("")}
    </g>
    <g transform="translate(1096 50)" stroke="#8a74c9" stroke-width="2.6" stroke-linecap="round" fill="none">
      ${[15, 72, 130, 190, 250, 310].map((a) => `<line x1="0" y1="0" x2="${(Math.cos((a * Math.PI) / 180) * 30).toFixed(1)}" y2="${(Math.sin((a * Math.PI) / 180) * 30).toFixed(1)}"/>`).join("")}
    </g>
    ${[
      [44, 130, "#a8801f"],
      [86, 168, "#cf4f78"],
      [1112, 140, "#5b78e8"],
      [1074, 116, "#a8801f"],
      [60, 14, "#5b78e8"],
      [340, 12, "#8a74c9"],
      [820, 13, "#a8801f"],
    ]
      .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="3" fill="${c}" opacity="0.85"/>`)
      .join("")}`,
  independence: `
    ${star(50, 42, 14, "#8a95c2")}
    ${star(86, 82, 9, "#c4455f")}
    ${star(1102, 44, 15, "#8a95c2")}
    ${star(1070, 86, 9, "#5b78e8")}
    <g transform="translate(6 252)">
      <path d="M0 0 Q 40 -14 84 -9 L 86 4 Q 42 -1 2 10Z" fill="#c4455f"/>
      <path d="M2 12 Q 44 0 86 5 L 86 12 Q 44 7 4 19Z" fill="#8a95c2" opacity="0.8"/>
      <path d="M4 21 Q 44 9 84 14 L 82 21 Q 44 17 6 28Z" fill="#5b78e8"/>
    </g>
    <g transform="translate(1078 250)">
      <path d="M0 0 Q 40 -14 84 -9 L 86 4 Q 42 -1 2 10Z" fill="#5b78e8"/>
      <path d="M2 12 Q 44 0 86 5 L 86 12 Q 44 7 4 19Z" fill="#8a95c2" opacity="0.8"/>
      <path d="M4 21 Q 44 9 84 14 L 82 21 Q 44 17 6 28Z" fill="#c4455f"/>
    </g>`,
  spring: `
    <g transform="translate(44 232)">
      <path d="M-22 22 q 16 -30 38 -10 q -10 18 -27 14 q -9 8 -11 -4Z" fill="#3f8f52"/>
      <path d="M-4 22 q 4 -26 24 -30" stroke="#3f8f52" stroke-width="4" fill="none" stroke-linecap="round"/>
    </g>
    ${blossom(1096, 48, 17, "#cf4f78", "#a8801f")}
    ${blossom(1070, 96, 10, "#cf4f78", "#a8801f")}
    ${blossom(58, 44, 11, "#cf4f78", "#a8801f")}
    <path d="M900 268 q 26 -16 52 -4 q 26 -12 50 4" stroke="#3f8f52" stroke-width="3" fill="none" opacity="0.6" stroke-linecap="round"/>`,
  autumn: `
    ${leaf(1108, 44, 0.85, 200, "#b85a22")}
    ${leaf(1074, 84, 0.6, 160, "#b04a2c")}
    ${leaf(44, 46, 0.7, 25, "#b0741f")}
    ${leaf(80, 82, 0.5, 110, "#b85a22")}
    ${leaf(42, 238, 0.6, 190, "#b04a2c")}
    ${leaf(1104, 236, 0.6, 300, "#b0741f")}`,
  summer: `
    ${sunburst(1098, 46, 26, "#c08a16")}
    <path d="M0 268 Q 150 250 300 264 Q 460 278 620 262 Q 800 248 950 264 Q 1060 274 1152 260 L 1152 282 L 0 282Z" fill="#4f7fd8" opacity="0.4"/>
    <circle cx="70" cy="40" r="10" fill="none" stroke="#4f7fd8" stroke-width="2.4" opacity="0.8"/>
    <circle cx="96" cy="70" r="5" fill="none" stroke="#4f7fd8" stroke-width="2" opacity="0.7"/>
    <circle cx="60" cy="252" r="7" fill="none" stroke="#4f7fd8" stroke-width="2" opacity="0.65"/>`,
  thanksgiving: `
    ${leaf(48, 44, 0.8, 30, "#b0741f")}
    ${leaf(86, 84, 0.55, 120, "#b04a2c")}
    ${leaf(1104, 46, 0.9, 210, "#b85a22")}
    ${leaf(1070, 88, 0.55, 170, "#b0741f")}
    <g transform="translate(64 258)" stroke="#a8801f" stroke-width="2.6" fill="none" stroke-linecap="round">
      <path d="M0 0 q 4 -18 14 -24"/>
      <path d="M6 -6 q 10 -6 16 -2"/>
      <path d="M3 -14 q 9 -6 15 -3"/>
    </g>
    <g transform="translate(1092 256)" stroke="#a8801f" stroke-width="2.6" fill="none" stroke-linecap="round">
      <path d="M0 0 q 4 -18 14 -24"/>
      <path d="M6 -6 q 10 -6 16 -2"/>
    </g>`,
  easter: `
    ${blossom(1094, 46, 16, "#cf4f78", "#a8801f")}
    ${blossom(1068, 90, 10, "#cf4f78", "#a8801f")}
    ${egg(52, 40, 0.9, -18, "#6a8fd8")}
    ${egg(88, 74, 0.7, 14, "#b58a1e")}
    <path d="M20 84 q 16 -22 34 -6 q -10 16 -24 12Z" fill="#3f8f52" opacity="0.9"/>
    <path d="M936 268 q 30 -14 58 -2 q 28 -10 54 4" stroke="#3f8f52" stroke-width="3" fill="none" opacity="0.6" stroke-linecap="round"/>`,
};

function accentSvg(slug) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ACCENT_W}" height="${ACCENT_H}" viewBox="0 0 ${ACCENT_W} ${ACCENT_H}">
    <defs>
      <mask id="ring" maskUnits="userSpaceOnUse" x="0" y="0" width="${ACCENT_W}" height="${ACCENT_H}">
        <rect width="${ACCENT_W}" height="${ACCENT_H}" fill="#fff"/>
        <rect x="${ACCENT_INSET_X}" y="${ACCENT_INSET_Y}" width="960" height="235" fill="#000"/>
      </mask>
    </defs>
    <g mask="url(#ring)">${ACCENT[slug] ?? ""}</g>
  </svg>`;
}

/**
 * Ring-specific layouts. The wordmark coordinates are far too large for the
 * 332px symbol canvas (they would land inside the dead zone and be clipped), so
 * the symbol gets its own sparse set of marks around the 38px ring.
 */
const RING_DECOR = {
  christmas: `
    ${snowflake(20, 20, 9, "#5b78e8", 0.95)}
    ${snowflake(312, 20, 10, "#5b78e8", 0.95)}
    ${snowflake(20, 312, 9, "#5b78e8", 0.9)}
    ${snowflake(312, 312, 8, "#5b78e8", 0.9)}
    ${snowflake(166, 14, 5, "#5b78e8", 0.7)}
    <circle cx="166" cy="318" r="2" fill="#c4455f" opacity="0.8"/>`,
  halloween: `
    <g transform="translate(312 18)" stroke="#8a95c2" stroke-width="1.6" fill="none" opacity="0.9" stroke-linecap="round">
      <path d="M-20 20 A 28 28 0 0 1 8 20"/>
      <path d="M-20 13 A 20 20 0 0 1 0 13"/>
      <path d="M-20 20 L 8 20 M -20 13 L 0 13"/>
      <path d="M-20 20 L -20 3 M -12 20 L -12 6"/>
    </g>
    <g fill="#6b76a8">
      <path d="M18 18 l 7 -6 l 2 5 q 4 -4 8 -5 q -3 6 -7 8 l 4 2 q -6 5 -10 1 l -4 4 q -2 -6 0 -9Z"/>
      <path d="M44 44 l 5 -5 l 2 4 q 3 -3 6 -4 q -2 5 -5 7 l 3 1 q -4 4 -8 1 l -3 3 q -2 -4 0 -7Z"/>
    </g>
    <g transform="translate(310 310)">
      <ellipse cx="0" cy="0" rx="11" ry="9" fill="#b4761f"/>
      <ellipse cx="-6" cy="0" rx="3.5" ry="7" fill="#c4862d"/>
      <ellipse cx="6" cy="0" rx="3.5" ry="7" fill="#c4862d"/>
    </g>`,
  valentines: `
    ${heart(20, 14, 0.55, "#cf4f78")}
    ${heart(310, 16, 0.6, "#cf4f78")}
    ${heart(20, 306, 0.5, "#b03a62")}
    ${heart(310, 308, 0.5, "#b03a62")}
    <path d="M150 320 q 16 -7 32 0" stroke="#cf4f78" stroke-width="2" fill="none" opacity="0.7" stroke-linecap="round"/>`,
  newyear: `
    <g transform="translate(22 22)" stroke="#a8801f" stroke-width="2" stroke-linecap="round" fill="none">
      ${[0, 60, 120, 180, 240, 300].map((a) => `<line x1="0" y1="0" x2="${(Math.cos((a * Math.PI) / 180) * 12).toFixed(1)}" y2="${(Math.sin((a * Math.PI) / 180) * 12).toFixed(1)}"/>`).join("")}
    </g>
    <g transform="translate(310 24)" stroke="#8a74c9" stroke-width="1.8" stroke-linecap="round" fill="none">
      ${[15, 90, 165, 240, 315].map((a) => `<line x1="0" y1="0" x2="${(Math.cos((a * Math.PI) / 180) * 10).toFixed(1)}" y2="${(Math.sin((a * Math.PI) / 180) * 10).toFixed(1)}"/>`).join("")}
    </g>
    ${[
      [20, 306, "#a8801f"],
      [310, 306, "#5b78e8"],
      [166, 12, "#cf4f78"],
      [166, 320, "#a8801f"],
    ]
      .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${c}" opacity="0.9"/>`)
      .join("")}`,
  independence: `
    ${star(20, 20, 9, "#8a95c2")}
    ${star(312, 20, 9, "#5b78e8")}
    ${star(20, 312, 8, "#c4455f")}
    ${star(312, 312, 8, "#8a95c2")}
    ${star(166, 13, 5, "#c4455f")}`,
  spring: `
    ${blossom(22, 22, 11, "#cf4f78", "#a8801f")}
    ${blossom(310, 20, 10, "#cf4f78", "#a8801f")}
    <g transform="translate(18 306)">
      <path d="M-12 12 q 9 -17 21 -6 q -6 10 -15 8 q -5 4 -6 -2Z" fill="#3f8f52"/>
      <path d="M-2 12 q 2 -14 13 -16" stroke="#3f8f52" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    </g>`,
  autumn: `
    ${leaf(20, 20, 0.42, 25, "#b0741f")}
    ${leaf(312, 20, 0.42, 200, "#b85a22")}
    ${leaf(20, 310, 0.4, 190, "#b04a2c")}
    ${leaf(312, 310, 0.4, 300, "#b0741f")}`,
  summer: `
    ${sunburst(310, 22, 15, "#c08a16")}
    <circle cx="22" cy="22" r="7" fill="none" stroke="#4f7fd8" stroke-width="2" opacity="0.85"/>
    <circle cx="20" cy="306" r="5" fill="none" stroke="#4f7fd8" stroke-width="1.8" opacity="0.8"/>
    <path d="M120 320 q 46 -10 92 0" stroke="#4f7fd8" stroke-width="2.4" fill="none" opacity="0.7" stroke-linecap="round"/>`,
  thanksgiving: `
    ${leaf(20, 20, 0.42, 30, "#b0741f")}
    ${leaf(312, 20, 0.44, 210, "#b85a22")}
    ${leaf(20, 310, 0.4, 190, "#b04a2c")}
    <g transform="translate(310 306)" stroke="#a8801f" stroke-width="2" fill="none" stroke-linecap="round">
      <path d="M0 0 q 3 -12 10 -16"/>
      <path d="M4 -4 q 7 -4 11 -1"/>
    </g>`,
  easter: `
    ${blossom(20, 20, 10, "#cf4f78", "#a8801f")}
    ${blossom(312, 20, 10, "#cf4f78", "#a8801f")}
    ${egg(22, 306, 0.55, -16, "#6a8fd8")}
    ${egg(310, 306, 0.55, 18, "#b58a1e")}`,
};

function symbolAccentSvg(slug) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SYMBOL_ACCENT}" height="${SYMBOL_ACCENT}" viewBox="0 0 ${SYMBOL_ACCENT} ${SYMBOL_ACCENT}">
    <defs>
      <mask id="ring" maskUnits="userSpaceOnUse" x="0" y="0" width="${SYMBOL_ACCENT}" height="${SYMBOL_ACCENT}">
        <rect width="${SYMBOL_ACCENT}" height="${SYMBOL_ACCENT}" fill="#fff"/>
        <rect x="${SYMBOL_ACCENT_INSET}" y="${SYMBOL_ACCENT_INSET}" width="256" height="256" fill="#000"/>
      </mask>
    </defs>
    <g mask="url(#ring)">${RING_DECOR[slug] ?? ""}</g>
  </svg>`;
}

async function accentBuffer(slug) {
  return sharp(Buffer.from(accentSvg(slug))).png().toBuffer();
}

async function symbolAccentBuffer(slug) {
  return sharp(Buffer.from(symbolAccentSvg(slug))).png().toBuffer();
}

const SLUGS = Object.keys(DECOR);
const results = [];

fs.mkdirSync(OUT, { recursive: true });

async function emitSet(slug, label) {
  const prefix = slug ?? "default";
  const themed = slug ? await themedBuffer(slug) : null;
  const icon512Buffer = themed ?? fs.readFileSync(BASE);
  const assets = {};

  // Default keeps a byte-identical 512 and only shares the path family.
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

  assets.accent = slug ? `/brand/seasonal/${prefix}-accent.png` : null;
  assets.symbolAccent = slug ? `/brand/seasonal/${prefix}-symbol-accent.png` : null;

  assets.wordmark = `/brand/seasonal/${prefix}-wordmark.png`;
  assets.wordmarkReversed = `/brand/seasonal/${prefix}-wordmark-reversed.png`;
  assets.symbol = `/brand/seasonal/${prefix}-symbol.png`;
  assets.symbolReversed = `/brand/seasonal/${prefix}-symbol-reversed.png`;

  await write(
    `${prefix}-wordmark.png`,
    await lockupCanvas(PRIMARY_SVG, slug ? wordDecor(slug, "primary") : ""),
  );
  await write(
    `${prefix}-wordmark-reversed.png`,
    await lockupCanvas(REVERSED_SVG, slug ? wordDecor(slug, "reversed") : ""),
  );
  await write(`${prefix}-symbol.png`, await symbolCanvas(SYMBOL_SVG, slug, false));
  await write(`${prefix}-symbol-reversed.png`, await symbolCanvas(SYMBOL_REVERSED_SVG, slug, true));
  if (slug) {
    await write(`${prefix}-accent.png`, await accentBuffer(slug));
    await write(`${prefix}-symbol-accent.png`, await symbolAccentBuffer(slug));
  }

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
  note: "Seasonal decorations overlay the original Zenvio artwork near its edges. The cobalt background, white Z, wordmark lettering and lockup proportions are unchanged.",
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
      // Kept for the earlier manifest/PWA code paths.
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
  [1152, 282, "accent"],
  [332, 332, "symbol-accent"],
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
    if (entry.slug === "default" && (suffix === "accent" || suffix === "symbol-accent")) continue;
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

// The central artwork area of every accent sprite must be completely empty,
// otherwise decorations would sit on top of the logo.
for (const entry of results) {
  if (entry.slug === "default") continue;
  const zones = [
    [`${entry.slug}-accent.png`, { left: ACCENT_INSET_X, top: Math.ceil(ACCENT_INSET_Y), width: 960, height: 234 }],
    [
      `${entry.slug}-symbol-accent.png`,
      { left: SYMBOL_ACCENT_INSET, top: SYMBOL_ACCENT_INSET, width: 256, height: 256 },
    ],
  ];
  for (const [name, region] of zones) {
    const file = path.join(OUT, name);
    if (!fs.existsSync(file)) {
      problems.push(`missing ${name}`);
      continue;
    }
    const { data, info } = await sharp(file)
      .ensureAlpha()
      .extract(region)
      .raw()
      .toBuffer({ resolveWithObject: true });
    let opaque = 0;
    for (let index = 3; index < data.length; index += 4) if (data[index] !== 0) opaque += 1;
    if (opaque > 0) {
      problems.push(`${name} dead zone is not transparent (${opaque} opaque pixels of ${info.width * info.height})`);
    }
  }
}

const files = fs.readdirSync(OUT).filter((name) => name.endsWith(".png"));
if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const problem of problems) console.error(` - ${problem}`);
  process.exitCode = 1;
} else {
  console.log(
    `\nverified ${files.length} PNGs across ${results.length} sets (${SLUGS.length} themes + default) at 1152x282, 332x332, 960x235, 256x256, 512, 192, 180 and 32; lockups have alpha and transparent corners; accent sprites have empty central artwork zones`,
  );
}
