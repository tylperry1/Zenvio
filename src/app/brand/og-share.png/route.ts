/**
 * The Open Graph / Twitter share card.
 *
 * The static `og-share.png` kept the default lockup while the site was themed.
 * The URL is preserved, but it is resolved on the server now: with no active
 * theme it returns the original file byte for byte; with a theme it swaps the
 * top-left lockup and leaves the headline, gradient and tagline untouched.
 */
import { ogSharePng } from "@/lib/branding/icon";
import { activeTheme } from "@/lib/branding/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const png = await ogSharePng(await activeTheme());
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      // Social crawlers cache aggressively; this only controls the CDN copy,
      // which has to notice a theme change at the same URL.
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=86400",
    },
  });
}
