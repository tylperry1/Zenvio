import type { NextRequest } from "next/server";
import { adminSession } from "@/lib/admin";
import { getPool } from "@/lib/db";
import { ApiError, failure, sameOrigin } from "@/lib/server";
import { agentCapabilities, requireCap } from "@/lib/support-ops";
import { normalizeAttachment, readUpload } from "@/lib/uploads";

export const dynamic = "force-dynamic";

/**
 * Knowledge-base image upload. Same content validation as customer attachments
 * (re-encoded JPEG, metadata stripped, 2 MB cap) and the same capability gate as
 * article editing. Images are served by id from /api/help/media/[id].
 */
export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    const current = await adminSession("support");
    const caps = await agentCapabilities(getPool(), current.token, current.access);
    requireCap(caps, "kb_manage");

    const source = await readUpload(request, 2_000_000, "image");
    const file = await normalizeAttachment(
      source,
      request.nextUrl.searchParams.get("filename") || "help-center-image",
    );
    if (file.contentType !== "image/jpeg") {
      throw new ApiError("Upload a JPEG, PNG or WebP image under 2 MB.", 415);
    }
    const alt = (request.nextUrl.searchParams.get("alt") || file.filename)
      .replace(/[<>]/g, "")
      .slice(0, 200);

    const row = (
      await getPool().query(
        `INSERT INTO private.support_kb_media(content_type,filename,alt,data,created_by)
         VALUES($1,$2,$3,$4,$5) RETURNING id`,
        [file.contentType, file.filename, alt, file.data, current.token],
      )
    ).rows[0];
    await getPool().query(
      "INSERT INTO private.operation_log(actor_id,action,details) VALUES($1,'help_kb_media_uploaded',$2::jsonb)",
      [current.token, JSON.stringify({ media: row.id, filename: file.filename })],
    );
    return Response.json({ ok: true, id: row.id, url: `/api/help/media/${row.id}`, alt });
  } catch (error) {
    return failure(error);
  }
}
