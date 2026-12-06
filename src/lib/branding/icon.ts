/**
 * Server-side raster rendering for surfaces that are not HTML.
 *
 * Web Push payloads, Wallet passes, the browser-tab icon and the social share
 * card cannot use `BrandLogo` or the manifest; they all need bytes (or a public
 * image URL) for whichever theme is active right now. Built-in themes read
 * their pre-generated PNGs; custom themes are composited from the untouched
 * original artwork plus the administrator's uploaded overlay, exactly like the
 * public asset route.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { SAFE_SLUG, brandAssets } from "./assets";
import { readThemeAsset } from "./store";
import type { SeasonalTheme } from "./engine";

const COBALT = "#365cff";

function assetPath(...parts: string[]) {
  return path.join(process.cwd(), "public", "brand", ...parts);
}

/** Original Zenvio bitmap plus an uploaded overlay; custom themes only. */
export async function composeCustomIcon(overlay: Buffer | null, maskable = false) {
  const base = await readFile(assetPath("icon-512.png"));
  let composed = base;
  if (overlay) {
    const paint = await sharp(overlay)
      .resize(512, 512, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    composed = await sharp(base).composite([{ input: paint }]).png().toBuffer();
  }
  if (!maskable) return composed;
  const inner = await sharp(composed).resize(410, 410, { fit: "contain" }).png().toBuffer();
  return sharp({ create: { width: 512, height: 512, channels: 4, background: COBALT } })
    .composite([{ input: inner, left: 51, top: 51 }])
    .png()
    .toBuffer();
}

/** The original vector tab icon, served whenever no seasonal theme is active. */
export const DEFAULT_TAB_ICON =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><path fill='#365CFF' d='M22.0,0.0L63.0,0.0C76.0,0.0 82.0,6.0 82.0,19.0L82.0,25.0C82.0,31.0 80.0,36.0 76.0,40.0L69.0,47.0L20.0,47.0C6.0,47.0 0.0,41.0 0.0,27.0L0.0,22.0C0.0,7.0 7.0,0.0 22.0,0.0ZM22.0,0.0'/><path fill='#A8B8FF' d='M78.0,100.0L37.0,100.0C24.0,100.0 18.0,94.0 18.0,81.0L18.0,75.0C18.0,69.0 20.0,64.0 24.0,60.0L31.0,53.0L80.0,53.0C94.0,53.0 100.0,59.0 100.0,73.0L100.0,78.0C100.0,93.0 93.0,100.0 78.0,100.0ZM78.0,100.0'/><path fill='#151B38' d='M43 40H76L57 60H24Z'/></svg>";

/**
 * Favicon and apple-touch artwork for the stable head-icon URLs. With no theme
 * the committed file is returned byte for byte; otherwise the themed square
 * icon is rendered at the requested size. Prerendered pages link these URLs, so
 * the theme is resolved on every request instead of being frozen at build time.
 */
export async function headIconPng(theme: SeasonalTheme | null, file: string, size: number): Promise<Buffer> {
  if (!theme) return readFile(assetPath(file));
  return themeIconPng(theme, size);
}

/** PNG bytes for the theme's square icon. `null` is the permanent Zenvio mark. */
export async function themeIconPng(theme: SeasonalTheme | null, size = 512, maskable = false): Promise<Buffer> {
  const source = (maskable ? brandAssets(theme).maskable512 : brandAssets(theme).icon512).split("?")[0];
  const png = source.startsWith("/brand/")
    ? await readFile(assetPath(source.slice("/brand/".length)))
    : await composeCustomIcon(
        theme ? ((await readThemeAsset(theme.slug, "icon_overlay"))?.data ?? null) : null,
        maskable,
      );
  const meta = await sharp(png).metadata();
  return meta.width === size ? png : sharp(png).resize(size, size).png().toBuffer();
}

/**
 * The white lockup used on dark backgrounds, with the active theme's prop.
 * Custom themes reuse the default lockup plus the uploaded overlay, matching
 * the public wordmark route byte for byte.
 */
export async function composeCustomWordmark(overlay: Buffer | null, reversed = true) {
  const file = reversed ? "default-wordmark-reversed.png" : "default-wordmark.png";
  const base = await readFile(assetPath("seasonal", file));
  if (!overlay) return base;
  const meta = await sharp(base).metadata();
  const width = meta.width ?? 960;
  const height = meta.height ?? 235;
  const paint = await sharp(overlay)
    .resize({ width: Math.round(width * 0.34), fit: "inside", withoutEnlargement: false })
    .png()
    .toBuffer();
  const paintMeta = await sharp(paint).metadata();
  const left = Math.max(0, width - (paintMeta.width ?? 0) - Math.round(width * 0.02));
  const top = Math.max(0, Math.round((height - (paintMeta.height ?? height)) / 2));
  return sharp(base).composite([{ input: paint, left, top }]).png().toBuffer();
}

export async function themeWordmarkPng(theme: SeasonalTheme | null): Promise<Buffer> {
  if (theme) {
    const source = brandAssets(theme).wordmarkReversed.split("?")[0];
    if (source.startsWith("/brand/")) {
      return readFile(assetPath(source.slice("/brand/".length)));
    }
    if (SAFE_SLUG.test(theme.slug)) {
      const overlay = (await readThemeAsset(theme.slug, "wordmark_overlay"))?.data ?? null;
      return composeCustomWordmark(overlay);
    }
  }
  return composeCustomWordmark(null);
}

/**
 * 1200x630 share card. The default card is the original file, untouched; a
 * seasonal card swaps only the top-left lockup, leaving the headline, gradient
 * and tagline exactly as designed.
 */
const OG_LOGO = { left: 70, top: 103, width: 291, height: 72 };
/** Bottom edge of the original lockup's text, so every theme keeps the baseline. */
const OG_LOGO_BASELINE = OG_LOGO.top + OG_LOGO.height;
const ogCache = new Map<string, Buffer>();

export async function ogSharePng(theme: SeasonalTheme | null): Promise<Buffer> {
  const key = theme ? `${theme.slug}-${theme.version}` : "default";
  const cached = ogCache.get(key);
  if (cached) return cached;
  const base = await readFile(assetPath("og-share-base.png"));
  let output = base;
  try {
    if (theme) {
      const trimmed = await sharp(await themeWordmarkPng(theme)).trim().png().toBuffer();
      // Scale by width, not height: a prop that rises above the mark (New Year
      // numerals, summer sun) makes the trim taller, and scaling that to a
      // fixed height would shrink the mark and the "zenvio" text relative to
      // the default card. Every generated wordmark is 685px wide, so matching
      // the width keeps the lettering identical and lets the prop grow upward.
      const lockup = await sharp(trimmed).resize({ width: OG_LOGO.width }).png().toBuffer();
      const meta = await sharp(lockup).metadata();
      const placedTop = OG_LOGO_BASELINE - (meta.height ?? OG_LOGO.height);
      // Clear the original lockup with the same gradient taken from just to its
      // right, then draw the themed one in the same place at the same size.
      const patch = await sharp(base)
        .extract({ left: 560, top: OG_LOGO.top - 6, width: 240, height: OG_LOGO.height + 12 })
        .resize(OG_LOGO.width + 12, OG_LOGO.height + 12, { fit: "fill" })
        .png()
        .toBuffer();
      const plate = await sharp(base)
        .composite([{ input: patch, left: OG_LOGO.left - 6, top: OG_LOGO.top - 6 }])
        .png()
        .toBuffer();
      output = await sharp(plate)
        .composite([
          {
            input: lockup,
            left: OG_LOGO.left,
            top: placedTop,
          },
        ])
        .png()
        .toBuffer();
    }
  } catch {
    // A broken theme asset must never take the share card down.
    output = base;
  }
  if (ogCache.size >= 8) ogCache.clear();
  ogCache.set(key, output);
  return output;
}
