import { NextRequest } from "next/server";
import { adminSession } from "@/lib/admin";
import { getPool } from "@/lib/db";
import { ApiError, body, failure, sameOrigin, string } from "@/lib/server";
import { FINDING_SEVERITIES, FINDING_STATUSES } from "@/components/compliance/tabs";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DETECTED_BY = ["manual", "axe", "screen-reader", "keyboard"] as const;

export async function GET() {
  try {
    await adminSession();
    const { rows } = await getPool().query(
      `select id, area, wcag, severity, description, status, evidence, detected_by, created_at, resolved_at
       from private.accessibility_findings order by created_at desc limit 200`,
    );
    return Response.json({ findings: rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    const { token } = await adminSession();
    const input = await body(request);
    const area = string(input.area, "area", 80, 2);
    const wcag = string(input.wcag, "WCAG criterion", 40, 2);
    const severity = String(input.severity || "");
    if (!FINDING_SEVERITIES.includes(severity as (typeof FINDING_SEVERITIES)[number]))
      throw new ApiError("Invalid severity.");
    const description = string(input.description, "description", 2000, 10);
    const evidence = input.evidence ? string(input.evidence, "evidence", 500) : null;
    const detectedBy = String(input.detectedBy || "manual");
    if (!DETECTED_BY.includes(detectedBy as (typeof DETECTED_BY)[number]))
      throw new ApiError("Invalid detection source.");
    const { rows } = await getPool().query<{ id: string }>(
      `insert into private.accessibility_findings(area, wcag, severity, description, evidence, detected_by)
       values($1,$2,$3,$4,$5,$6) returning id`,
      [area, wcag, severity, description, evidence, detectedBy],
    );
    await getPool()
      .query(`insert into private.admin_audit_log(actor_id, action, details) values($1,$2,$3)`, [
        token,
        "accessibility_finding_added",
        JSON.stringify({ finding: rows[0]?.id, severity, area }),
      ])
      .catch(() => {});
    return Response.json({ ok: true, id: rows[0]?.id });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    sameOrigin(request);
    const { token } = await adminSession();
    const input = await body(request);
    const id = string(input.id, "finding", 64);
    if (!UUID.test(id)) throw new ApiError("Invalid finding.");
    const status = String(input.status || "");
    if (!FINDING_STATUSES.includes(status as (typeof FINDING_STATUSES)[number]))
      throw new ApiError("Invalid status.");
    const { rowCount } = await getPool().query(
      `update private.accessibility_findings set
         status = $2,
         resolved_at = case when $2 = 'fixed' then coalesce(resolved_at, now()) else null end
       where id = $1`,
      [id, status],
    );
    if (!rowCount) throw new ApiError("Finding not found.", 404);
    await getPool()
      .query(`insert into private.admin_audit_log(actor_id, action, details) values($1,$2,$3)`, [
        token,
        "accessibility_finding_updated",
        JSON.stringify({ finding: id, status }),
      ])
      .catch(() => {});
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
