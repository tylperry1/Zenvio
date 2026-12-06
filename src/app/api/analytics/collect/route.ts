import { NextRequest } from "next/server";
import { allowRequest, clientIp } from "@/lib/booking-protection";
import { body, sameOriginBrowser } from "@/lib/server";
import { validateBatch } from "@/lib/analytics/schema";
import { ingestClientBatch, recordSystemEvent } from "@/lib/analytics/ingest";
import { countryFor } from "@/lib/analytics/http";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * First-party collection endpoint for the browser tracker.
 *
 * It always answers 204, even when the payload is invalid or the database is
 * down: analytics must never surface an error to a visitor or break a page.
 * Rejections are counted through the system event log for diagnosis.
 */
export async function POST(request: NextRequest) {
  try {
    sameOriginBrowser(request);
    const ip = clientIp(request);
    // Comfortably above real browsing (a page view plus a few interactions per
    // minute) but low enough that a script cannot inflate counts cheaply.
    if (!(await allowRequest("analytics-collect", ip, 120, 60))) return new Response(null, { status: 204, headers: NO_STORE });
    const payload = (await body(request)) as { events?: unknown } | unknown[];
    const list = Array.isArray(payload) ? payload : payload?.events;
    const { accepted } = validateBatch(list);
    if (!accepted.length) return new Response(null, { status: 204, headers: NO_STORE });
    await ingestClientBatch(accepted, {
      userAgent: request.headers.get("user-agent"),
      country: countryFor(request),
      referrer: request.headers.get("referer"),
      ownHost: request.nextUrl.hostname,
    });
    return new Response(null, { status: 204, headers: NO_STORE });
  } catch {
    // Only failures worth an operator's attention reach System Health; a bot
    // posting junk is normal background noise.
    await recordSystemEvent({
      kind: "analytics_ingestion_failed",
      severity: "low",
      route: "/api/analytics/collect",
      dedupeKey: `analytics-collect-${new Date().toISOString().slice(0, 13)}`,
    });
    return new Response(null, { status: 204, headers: NO_STORE });
  }
}

