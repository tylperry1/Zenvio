/**
 * The 180px apple-touch icon at its permanent public URL.
 *
 * iOS reads `<link rel="apple-touch-icon">` from the HTML, and a prerendered
 * page would otherwise advertise the artwork that existed at build time. The
 * layout links this stable URL, so the route decides the theme per request.
 */
import { headIconPng } from "@/lib/branding/icon";
import { activeTheme } from "@/lib/branding/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const png = await headIconPng(await activeTheme(), "apple-touch-icon.png", 180);
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=86400",
    },
  });
}
