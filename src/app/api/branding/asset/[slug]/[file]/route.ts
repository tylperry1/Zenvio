/**
 * On-demand artwork for custom seasonal themes.
 *
 * Built-in themes are pre-generated. A custom theme is the original Zenvio
 * artwork plus whatever overlay an administrator uploaded, composited with
 * sharp at request time and cached at the edge with a versioned URL. Nothing
 * here can produce a non-Zenvio mark: the base bitmap is always the repository
 * icon/wordmark.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";
import sharp from "sharp";
import { SAFE_SLUG } from "@/lib/branding/assets";
import { readThemeAsset, readThemeVersion } from "@/lib/branding/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COBALT = "#365cff";
const ICON_FILES = new Set(["icon-192", "icon-512", "icon-maskable-512", "icon-180", "icon-32"]);

function assetPath(...parts: string[]) {
  return path.join(process.cwd(), "public", "brand", ...parts);
}

function send(buffer: Buffer, etag: string, cacheable: boolean) {
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": cacheable
        ? "public, max-age=604800, s-maxage=31536000, immutable"
        : "no-store",
      ETag: etag,
    },
  });
}

async function composeIcon(overlay: Buffer | null, maskable: boolean) {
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

async function composeWordmark(overlay: Buffer | null, reversed: boolean) {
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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string; file: string }> },
) {
  const { slug, file } = await params;
  if (!SAFE_SLUG.test(slug)) return new Response("Not found", { status: 404 });
  const versioned = request.nextUrl.searchParams.has("v");
  const reversed = request.nextUrl.searchParams.get("reversed") === "1";
  const version = await readThemeVersion(slug);
  const etag = `"${slug}-${version ?? 0}-${file}-${reversed ? "r" : "l"}"`;

  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag } });
  }

  try {
    if (file === "wordmark") {
      const overlay = (await readThemeAsset(slug, "wordmark_overlay"))?.data ?? null;
      return send(await composeWordmark(overlay, reversed), etag, versioned);
    }
    if (file === "symbol") {
      const overlay = (await readThemeAsset(slug, "icon_overlay"))?.data ?? null;
      const base = await readFile(assetPath("seasonal", "default-symbol.png"));
      if (!overlay) return send(base, etag, versioned);
      const paint = await sharp(overlay).resize(256, 256, { fit: "contain" }).png().toBuffer();
      const composed = await sharp(base).composite([{ input: paint }]).png().toBuffer();
      return send(composed, etag, versioned);
    }
    if (file === "accent" || file === "symbol-accent") {
      const kind = file === "accent" ? "wordmark_overlay" : "icon_overlay";
      const overlay = await readThemeAsset(slug, kind);
      if (!overlay) {
        // A transparent pixel keeps the layout intact when a custom theme has
        // no uploaded decoration yet.
        const empty = await sharp({
          create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
        })
          .png()
          .toBuffer();
        return send(empty, `"${slug}-${file}-empty"`, versioned);
      }
      return send(overlay.data, etag, versioned);
    }
    if (!ICON_FILES.has(file)) return new Response("Not found", { status: 404 });

    const overlay = (await readThemeAsset(slug, "icon_overlay"))?.data ?? null;
    const maskable = file === "icon-maskable-512";
    const composed = await composeIcon(overlay, maskable);
    const size = file === "icon-192" ? 192 : file === "icon-180" ? 180 : file === "icon-32" ? 32 : 512;
    const resized = size === 512 ? composed : await sharp(composed).resize(size, size).png().toBuffer();
    return send(resized, etag, versioned);
  } catch {
    // A missing theme or unreadable asset must not produce a broken icon.
    try {
      const fallback = await readFile(assetPath("icon-192.png"));
      return send(fallback, '"branding-fallback"', false);
    } catch {
      return new Response("Not found", { status: 404 });
    }
  }
}
