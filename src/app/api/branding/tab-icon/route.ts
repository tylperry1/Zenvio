/**
 * The browser-tab icon.
 *
 * This used to be the static `icon.svg` metadata file, which meant the tab kept
 * the default Zenvio mark while the rest of the site was themed. The artwork
 * resolves the active theme now. The route lives under /api because a directory
 * named `icon.svg` in the app root is mistaken for a Next metadata icon file;
 * next.config.ts rewrites the public /icon.svg URL here instead.
 */
import { DEFAULT_TAB_ICON, themeIconPng } from "@/lib/branding/icon";
import { activeTheme } from "@/lib/branding/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = {
  "Content-Type": "image/svg+xml; charset=utf-8",
  // The URL is fixed, so the theme can change behind it. Keep the CDN copy
  // short-lived instead of the immutable caching used for versioned artwork.
  "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=86400",
};

export async function GET() {
  const theme = await activeTheme();
  if (!theme) return new Response(DEFAULT_TAB_ICON, { headers: HEADERS });
  const png = await themeIconPng(theme, 512);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">` +
    `<image width="512" height="512" href="data:image/png;base64,${png.toString("base64")}"/></svg>`;
  return new Response(svg, { headers: HEADERS });
}
