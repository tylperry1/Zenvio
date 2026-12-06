import { NextRequest } from "next/server";
import { adminSession } from "@/lib/admin";
import { getPool } from "@/lib/db";
import { ApiError, body, failure, sameOrigin, string } from "@/lib/server";
import { catalogItem } from "@/components/compliance/catalog";
import { loadCompliance } from "@/components/compliance/data";
import { COMPLIANCE_STATUSES, INCIDENT_SEVERITIES, INCIDENT_STATUSES } from "@/components/compliance/tabs";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function audit(actor: string, action: string, detail: Record<string, unknown>) {
  await getPool()
    .query(`insert into private.admin_audit_log(actor_id, action, details) values($1,$2,$3)`, [
      actor,
      action,
      JSON.stringify(detail),
    ])
    .catch(() => {});
}

export async function GET() {
  try {
    await adminSession();
    return Response.json(await loadCompliance(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    const { token } = await adminSession();
    const input = await body(request);
    const kind = String(input.kind || "");

    if (kind === "evidence") {
      const itemId = string(input.itemId, "checklist item", 120);
      if (!catalogItem(itemId)) throw new ApiError("Unknown checklist item.");
      const label = string(input.label, "label", 120, 2);
      const reference = string(input.reference, "reference", 500, 2);
      await getPool().query(
        `insert into private.compliance_evidence(item_id, label, reference) values($1,$2,$3)`,
        [itemId, label, reference],
      );
      await audit(token, "compliance_evidence_added", { item: itemId, label });
      return Response.json({ ok: true });
    }

    if (kind === "incident") {
      const title = string(input.title, "title", 160, 3);
      const summary = string(input.summary, "summary", 4000, 10);
      const severity = String(input.severity || "");
      if (!INCIDENT_SEVERITIES.includes(severity as (typeof INCIDENT_SEVERITIES)[number]))
        throw new ApiError("Invalid severity.");
      const notificationRequired = input.notificationRequired === true;
      const { rows } = await getPool().query<{ id: string }>(
        `insert into private.incidents(title, severity, summary, notification_required)
         values($1,$2,$3,$4) returning id`,
        [title, severity, summary, notificationRequired],
      );
      await audit(token, "compliance_incident_opened", {
        incident: rows[0]?.id,
        severity,
        notificationRequired,
      });
      return Response.json({ ok: true, id: rows[0]?.id });
    }

    throw new ApiError("Invalid kind.");
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    sameOrigin(request);
    const { token } = await adminSession();
    const input = await body(request);
    const kind = String(input.kind || "");

    if (kind === "item") {
      const id = string(input.id, "item", 120);
      const item = catalogItem(id);
      if (!item) throw new ApiError("Unknown checklist item.");
      const status = String(input.status || "");
      if (!COMPLIANCE_STATUSES.includes(status as (typeof COMPLIANCE_STATUSES)[number]))
        throw new ApiError("Invalid status.");
      const owner = input.owner ? string(input.owner, "owner", 120) : null;
      const notes = input.notes ? string(input.notes, "notes", 2000) : null;
      let nextReviewAt: string | null = null;
      if (input.nextReviewAt) {
        const raw = string(input.nextReviewAt, "next review", 40);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new ApiError("Next review must be a date.");
        nextReviewAt = raw;
      }
      await getPool().query(
        `insert into private.compliance_items(id, category, title, status, owner, last_reviewed_at, next_review_at, notes, updated_at)
         values($1,$2,$3,$4,$5,now(),$6,$7,now())
         on conflict (id) do update set
           status = excluded.status,
           owner = excluded.owner,
           last_reviewed_at = now(),
           next_review_at = excluded.next_review_at,
           notes = excluded.notes,
           updated_at = now()`,
        [id, item.category, item.title, status, owner, nextReviewAt, notes],
      );
      await audit(token, "compliance_item_reviewed", { item: id, status });
      return Response.json({ ok: true });
    }

    if (kind === "incident") {
      const id = string(input.id, "incident", 64);
      if (!UUID.test(id)) throw new ApiError("Invalid incident.");
      const status = String(input.status || "");
      if (!INCIDENT_STATUSES.includes(status as (typeof INCIDENT_STATUSES)[number]))
        throw new ApiError("Invalid status.");
      const markNotified = input.markNotified === true;
      const { rowCount } = await getPool().query(
        `update private.incidents set
           status = $2,
           notified_at = case when $3 then coalesce(notified_at, now()) else null end,
           resolved_at = case when $2 = 'resolved' then coalesce(resolved_at, now()) else null end,
           updated_at = now()
         where id = $1`,
        [id, status, markNotified],
      );
      if (!rowCount) throw new ApiError("Incident not found.", 404);
      await audit(token, "compliance_incident_updated", { incident: id, status, notified: markNotified });
      return Response.json({ ok: true });
    }

    throw new ApiError("Invalid kind.");
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    sameOrigin(request);
    const { token } = await adminSession();
    const input = await body(request);
    if (String(input.kind) !== "evidence") throw new ApiError("Invalid kind.");
    const id = string(input.id, "evidence", 64);
    if (!UUID.test(id)) throw new ApiError("Invalid evidence.");
    const { rowCount } = await getPool().query(`delete from private.compliance_evidence where id=$1`, [id]);
    if (!rowCount) throw new ApiError("Evidence not found.", 404);
    await audit(token, "compliance_evidence_removed", { evidence: id });
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
