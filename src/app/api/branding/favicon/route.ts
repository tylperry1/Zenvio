/**
 * The 32px tab favicon at its permanent public URL.
 *
 * The root layout links `/brand/favicon-32.png` from static metadata, which is
 * rendered once at build time. Serving that URL from a route instead of the
 * static file means every page — including prerendered ones — points at the
 * active seasonal theme without any client JavaScript.
 */
import { headIconPng } from "@/lib/branding/icon";
import { activeTheme } from "@/lib/branding/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const png = await headIconPng(await activeTheme(), "favicon-32.png", 32);
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      // The URL is fixed, so keep the CDN copy short-lived instead of immutable.
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=86400",
    },
  });
}
