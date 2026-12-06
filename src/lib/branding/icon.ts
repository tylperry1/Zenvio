/**
 * Server-side square icon rendering.
 *
 * Web Push payloads and Wallet passes are not HTML, so they cannot use
 * `BrandLogo` or the manifest; both need PNG bytes (or a public icon URL) for
 * whichever theme is active right now. Built-in themes read their pre-generated
 * PNGs; custom themes are composited from the untouched original bitmap plus
 * the administrator's uploaded overlay, exactly like the public asset route.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { brandAssets } from "./assets";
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
