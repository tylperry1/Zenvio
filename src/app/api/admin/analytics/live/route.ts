import { NextRequest } from "next/server";
import { adminSession } from "@/lib/admin";
import { liveReport } from "@/lib/analytics/reports";
import { failure } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Live activity feed. Master admin only; polling, no persistent connection. */
export async function GET(request: NextRequest) {
  try {
    await adminSession();
    const params = request.nextUrl.searchParams;
    const report = await liveReport({
      after: params.get("after") || undefined,
      category: params.get("category") || undefined,
      search: params.get("search") || undefined,
    });
    return Response.json(report, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}
