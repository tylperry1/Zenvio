/**
 * Compose marketing-ready images from genuine Zenvio screenshots.
 *
 * The screenshot is placed inside the layout exactly as captured: it is only
 * scaled and rounded, never retouched. Promotional copy sits outside the
 * screenshot, so nothing inside the product image is invented or changed.
 *
 * Brand inputs: official wordmark (public/brand/seasonal/default-wordmark-reversed.png),
 * Zenvio ink (#151B38) and cobalt (#1B46FF), Inter typeface.
 *
 * Usage: node scripts/marketing/compose.mjs
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const ASSETS = path.join(ROOT, "ZENVIO-MARKETING-ASSETS");
const SHOTS = path.join(ASSETS, "Screenshots");
const OUT = path.join(ASSETS, "Marketing-Ready");
const FONT_DIR = path.join(ROOT, ".zenvio-demo", "fonts");

const INK = "#151B38";
const INK_DEEP = "#0B1024";
const COBALT = "#1B46FF";
const COBALT_SOFT = "#5B7BFF";
const WHITE = "#FFFFFF";
const MUTED = "#C3CCE8";

/**
 * Make Inter available to the SVG renderer. Falls back to the system sans
 * font when the download is unavailable, and records which font was used.
 */
async function prepareFont() {
  fs.mkdirSync(FONT_DIR, { recursive: true });
  const fontFile = path.join(FONT_DIR, "Inter-Variable.ttf");
  if (!fs.existsSync(fontFile)) {
    const url = "https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf";
    try {
      const response = await fetch(url);
      if (response.ok) fs.writeFileSync(fontFile, Buffer.from(await response.arrayBuffer()));
    } catch {
      // Offline is acceptable: the fallback font is reported in the results.
    }
  }
  const paths = [FONT_DIR];
  if (fs.existsSync("/tmp/alx/usr/share/fonts/truetype")) paths.push("/tmp/alx/usr/share/fonts/truetype");
  const conf = path.join(ROOT, ".zenvio-demo", "fonts.conf");
  fs.writeFileSync(
    conf,
    `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig>\n${paths
      .map((p) => `  <dir>${p}</dir>`)
      .join("\n")}\n  <cachedir>${path.join(ROOT, ".zenvio-demo", "fc-cache")}</cachedir>\n</fontconfig>\n`,
  );
  process.env.FONTCONFIG_FILE = conf;
  return fs.existsSync(fontFile) ? "Inter" : "DejaVu Sans";
}

const font = await prepareFont();
const sharp = (await import("sharp")).default;

/** Hero screenshots and the copy that introduces them. */
const HEROES = [
  {
    key: "dashboard",
    headline: "Your day, already in order.",
    support: "Appointments, clients and services in one calm workspace.",
    shot: path.join(SHOTS, "Desktop/Dashboard/dashboard-1440x900.png"),
    device: "desktop",
  },
  {
    key: "calendar",
    headline: "See the week at a glance.",
    support: "A calendar that shows real availability, not guesswork.",
    shot: path.join(SHOTS, "Desktop/Calendar/calendar-1440x900.png"),
    device: "desktop",
  },
  {
    key: "customers",
    headline: "Know who you are meeting.",
    support: "Client records, history and booking links together.",
    shot: path.join(SHOTS, "Desktop/Customers/customers-1440x900.png"),
    device: "desktop",
  },
  {
    key: "inbox",
    headline: "Every conversation, one inbox.",
    support: "Messages, appointments and client context side by side.",
    shot: path.join(SHOTS, "Desktop/Messaging/inbox-1440x900.png"),
    device: "desktop",
  },
  {
    key: "booking",
    headline: "Booking that feels effortless.",
    support: "Guests pick a real time in four steps.",
    shot: path.join(SHOTS, "Desktop/Booking/booking-page-1440x900.png"),
    device: "desktop",
  },
  {
    key: "digital-card",
    headline: "A digital card that books.",
    support: "Share your details, reviews and booking link in one tap.",
    shot: path.join(SHOTS, "Mobile/Digital-Cards/public-digital-card-390x844.png"),
    device: "mobile",
  },
];

const FORMATS = {
  Facebook: [{ name: "feed", width: 1200, height: 630 }],
  LinkedIn: [{ name: "feed", width: 1200, height: 627 }],
  "Product-Hunt": [{ name: "gallery", width: 1270, height: 760 }],
  Website: [{ name: "hero", width: 1600, height: 900 }],
  "Promotional-Carousels": [
    { name: "square", width: 1080, height: 1080 },
    { name: "portrait", width: 1080, height: 1350 },
    { name: "landscape", width: 1920, height: 1080 },
  ],
};

function escapeXml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Greedy word wrap with an approximate character budget for the given size. */
function wrap(text, maxChars) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (!line) line = word;
    else if ((line + " " + word).length <= maxChars) line += " " + word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function background(width, height) {
  return Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${INK_DEEP}"/>
          <stop offset="0.55" stop-color="${INK}"/>
          <stop offset="1" stop-color="#1B2A5E"/>
        </linearGradient>
        <radialGradient id="glow" cx="0.12" cy="0.08" r="0.85">
          <stop offset="0" stop-color="${COBALT}" stop-opacity="0.42"/>
          <stop offset="1" stop-color="${COBALT}" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="glow2" cx="0.95" cy="1" r="0.7">
          <stop offset="0" stop-color="${COBALT_SOFT}" stop-opacity="0.22"/>
          <stop offset="1" stop-color="${COBALT_SOFT}" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="url(#bg)"/>
      <rect width="${width}" height="${height}" fill="url(#glow)"/>
      <rect width="${width}" height="${height}" fill="url(#glow2)"/>
    </svg>`,
  );
}

/** Rounded, bordered screenshot card, scaled to fit without cropping. */
async function framedShot(file, maxWidth, maxHeight, radius) {
  const width = Math.max(1, Math.round(maxWidth));
  const height = Math.max(1, Math.round(maxHeight));
  const image = sharp(file).resize(width, height, { fit: "inside", withoutEnlargement: false });
  const { data, info } = await image.png().toBuffer({ resolveWithObject: true });
  const mask = Buffer.from(
    `<svg width="${info.width}" height="${info.height}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" rx="${radius}" ry="${radius}" fill="#fff"/>
    </svg>`,
  );
  const rounded = await sharp(data)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
  const border = Buffer.from(
    `<svg width="${info.width}" height="${info.height}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0.5" y="0.5" width="${info.width - 1}" height="${info.height - 1}" rx="${radius}" ry="${radius}"
        fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="1"/>
    </svg>`,
  );
  const withBorder = await sharp(rounded).composite([{ input: border }]).png().toBuffer();
  return { buffer: withBorder, width: info.width, height: info.height };
}

const wordmarkPath = path.join(ROOT, "public/brand/seasonal/default-wordmark-reversed.png");
const wordmark = fs.existsSync(wordmarkPath) ? await sharp(wordmarkPath).resize({ height: 46 }).png().toBuffer() : null;

async function compose(hero, format) {
  const { width, height } = format;
  const wide = width / height > 1.25;
  const portrait = height > width;
  const pad = Math.round(width * 0.055);
  const logoHeight = Math.max(30, Math.round(height * 0.055));
  const headlineSize = Math.round(
    portrait ? width * 0.072 : wide ? Math.min(width * 0.048, height * 0.085) : width * 0.062,
  );
  const supportSize = Math.round(headlineSize * 0.42);
  const textWidth = portrait ? width - pad * 2 : wide ? Math.round(width * 0.4) : Math.round(width * 0.44);
  const headlineLines = wrap(hero.headline, Math.max(14, Math.floor(textWidth / (headlineSize * 0.5))));
  const supportLines = wrap(hero.support, Math.max(24, Math.floor(textWidth / (supportSize * 0.52))));

  const textTop = portrait ? pad + logoHeight + Math.round(height * 0.05) : Math.round(height * 0.27);
  const lineHeight = Math.round(headlineSize * 1.08);
  const supportTop = textTop + headlineLines.length * lineHeight + Math.round(supportSize * 1.1);

  const shotMaxWidth = portrait ? width - pad * 2 : width - pad * 2 - textWidth;
  const portraitTop = Math.round(Math.max(supportTop + supportLines.length * supportSize * 1.45 + pad * 0.5, pad));
  const shotMaxHeight = portrait ? height - portraitTop - pad : height - pad * 2 - Math.round(logoHeight * 0.4);
  const radius = hero.device === "mobile" ? Math.round(Math.min(width, height) * 0.03) : Math.round(Math.min(width, height) * 0.018);
  const shot = await framedShot(hero.shot, shotMaxWidth, shotMaxHeight, radius);

  const shotLeft = Math.round(portrait ? (width - shot.width) / 2 : width - pad - shot.width);
  const shotTop = portrait ? portraitTop : Math.round((height - shot.height) / 2);

  const watermark = `<text x="${width - pad}" y="${height - pad * 0.55}" text-anchor="end" font-family="${font}"
      font-size="${Math.round(height * 0.024)}" fill="${MUTED}" fill-opacity="0.75">zenvio.com</text>`;

  const overlay = Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      ${headlineLines
        .map(
          (line, index) =>
            `<text x="${pad}" y="${textTop + (index + 1) * lineHeight - Math.round(lineHeight * 0.28)}" font-family="${font}"
               font-size="${headlineSize}" font-weight="700" fill="${WHITE}" letter-spacing="-1">${escapeXml(line)}</text>`,
        )
        .join("\n")}
      ${supportLines
        .map(
          (line, index) =>
            `<text x="${pad}" y="${supportTop + index * Math.round(supportSize * 1.45)}" font-family="${font}"
               font-size="${supportSize}" fill="${MUTED}">${escapeXml(line)}</text>`,
        )
        .join("\n")}
      ${watermark}
    </svg>`,
  );

  const canvas = await sharp(background(width, height))
    .composite([
      { input: shot.buffer, left: shotLeft, top: shotTop },
      { input: overlay, left: 0, top: 0 },
    ])
    .png()
    .toBuffer();

  const withLogo = wordmark
    ? await sharp(canvas)
        .composite([{ input: await sharp(wordmark).resize({ height: logoHeight }).png().toBuffer(), left: pad, top: pad }])
        .png()
        .toBuffer()
    : canvas;

  return { buffer: withLogo, width, height, screenshot: { width: shot.width, height: shot.height, left: shotLeft, top: shotTop } };
}

// ── Build every format ──────────────────────────────────────────────────────
fs.mkdirSync(OUT, { recursive: true });
const written = [];
for (const [platform, formats] of Object.entries(FORMATS)) {
  const dir = path.join(OUT, platform);
  fs.mkdirSync(dir, { recursive: true });
  for (const format of formats) {
    for (const hero of HEROES) {
      if (!fs.existsSync(hero.shot)) {
        console.log(`skip ${platform}/${hero.key}: missing ${path.relative(ROOT, hero.shot)}`);
        continue;
      }
      const result = await compose(hero, format);
      const file = path.join(dir, `${hero.key}-${format.name}-${format.width}x${format.height}.png`);
      fs.writeFileSync(file, result.buffer);
      written.push({ platform, format: format.name, hero: hero.key, file, ...result.screenshot });
      console.log(`wrote ${path.relative(ROOT, file)}`);
    }
  }
}

fs.writeFileSync(
  path.join(OUT, "compositions.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), font, wordmark: wordmark ? "brand/seasonal/default-wordmark-reversed.png" : "none", images: written }, null, 2) + "\n",
);

console.log(`\n${written.length} marketing images in ${path.relative(ROOT, OUT)} (typeface: ${font}).`);
