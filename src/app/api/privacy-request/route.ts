import { NextRequest } from "next/server";
import { getPool } from "@/lib/db";
import { ApiError, body, email, failure, sameOrigin, string } from "@/lib/server";
import { allowRequest, clientIp } from "@/lib/booking-protection";

export const dynamic = "force-dynamic";

const KINDS = ["access", "correction", "deletion", "portability", "opt-out", "appeal", "other"];

/**
 * Public privacy-request intake. A request is stored even when the sender has
 * no account, so nobody has to hold an inbox thread to exercise a right.
 */
export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    if (!(await allowRequest("privacy-request", clientIp(request), 5, 600).catch(() => false)))
      throw new ApiError("Too many requests. Please wait a few minutes and try again.", 429);
    const input = await body(request);
    // Bot trap: a real person never fills this hidden field.
    if (typeof input.website === "string" && input.website.trim()) return Response.json({ ok: true });
    const address = email(input.email);
    const kind = String(input.kind || "");
    if (!KINDS.includes(kind)) throw new ApiError("Choose what you are asking for.");
    const jurisdiction = input.jurisdiction ? string(input.jurisdiction, "state or country", 80) : null;
    const details = string(input.details, "details", 4000, 10);
    const { rows } = await getPool().query(
      `insert into private.privacy_requests(email, kind, jurisdiction, details)
       values($1,$2,$3,$4) returning received_at`,
      [address, kind, jurisdiction, details],
    );
    return Response.json(
      { ok: true, receivedAt: rows[0]?.received_at ?? new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
