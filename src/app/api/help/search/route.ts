import { after, type NextRequest } from "next/server";
import { allowRequest, clientIp } from "@/lib/booking-protection";
import { helpCatalog, recordSearch } from "@/lib/help/service";
import { rankArticles, suggestArticles } from "@/lib/help/search.mjs";
import { ApiError, failure } from "@/lib/server";

export const dynamic = "force-dynamic";

/**
 * Public Help Center search.
 *
 * Deterministic and database-backed: results are ranked from published articles
 * only. Every response is no-store because ranking depends on the live catalog.
 */
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const query = (params.get("q") || "").slice(0, 120);
    const category = (params.get("category") || "").slice(0, 80);
    const limit = Math.min(Math.max(Number(params.get("limit")) || 8, 1), 20);
    // Typeahead requests are prefixes, not searches a person submitted. Recording
    // them would bury real search terms under "ref", "refu", "refun".
    const suggest = params.get("suggest") === "1";
    try {
      if (!(await allowRequest("help-search", clientIp(request), 120, 3600))) {
        throw new ApiError("Too many searches. Please wait a moment and try again.", 429);
      }
    } catch (error) {
      // A limiter outage must not take reading down with it; a configured limit
      // still rejects with 429. Only infrastructure failures fall through.
      if (error instanceof ApiError) throw error;
    }
    const catalog = await helpCatalog({ includeBody: true });

    if (query.trim().length < 2) {
      return Response.json(
        { q: query, kind: "suggestions", results: suggestArticles(catalog.articles, "", { limit }) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const ranked = rankArticles(catalog.articles, query, { limit, categorySlug: category });
    // Analytics are best-effort and never block the answer.
    if (!suggest) {
      after(() =>
        recordSearch({ query, results: ranked.total, categorySlug: category }).catch(() => null),
      );
    }
    return Response.json(
      { q: query, kind: "results", ...ranked },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    // Never log the query itself: search terms can contain personal detail.
    if (!(error instanceof ApiError)) console.error("Help Center search failed", error);
    return failure(error);
  }
}
