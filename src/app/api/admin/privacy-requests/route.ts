import { NextRequest } from "next/server";
import { adminSession } from "@/lib/admin";
import { getPool } from "@/lib/db";
import { ApiError, body, failure, sameOrigin, string } from "@/lib/server";

export const dynamic = "force-dynamic";

const STATUSES = ["received", "verifying", "in-progress", "completed", "refused"];

export async function GET() {
  try {
    await adminSession();
    const { rows } = await getPool().query(
      `select id, email, kind, jurisdiction, details, status, resolution, received_at, updated_at
       from private.privacy_requests order by received_at desc limit 200`,
    );
    return Response.json({ requests: rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    sameOrigin(request);
    const { token } = await adminSession();
    const input = await body(request);
    const id = string(input.id, "request id", 64);
    const status = String(input.status || "");
    if (!STATUSES.includes(status)) throw new ApiError("Invalid status.");
    const resolution = input.resolution ? string(input.resolution, "resolution", 2000) : null;
    const { rowCount } = await getPool().query(
      `update private.privacy_requests set status=$2, resolution=$3, updated_at=now() where id=$1`,
      [id, status, resolution],
    );
    if (!rowCount) throw new ApiError("Request not found.", 404);
    await getPool().query(
      `insert into private.admin_audit_log(actor_id, action, details) values($1,'privacy_request_update',$2)`,
      [token, JSON.stringify({ request: id, status })],
    ).catch(() => {});
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
