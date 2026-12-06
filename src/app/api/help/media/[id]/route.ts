import type { NextRequest } from "next/server";
import { getPool } from "@/lib/db";
import { ApiError, failure } from "@/lib/server";

export const dynamic = "force-dynamic";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

/**
 * Public article images. Only published article media is reachable, the id is a
 * random UUID (not enumerable), and the response is locked down to an image.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!UUID.test(id)) throw new ApiError("Image not found.", 404);
    const row = (
      await getPool().query(
        `SELECT m.content_type, m.filename, m.data
           FROM private.support_kb_media m
          WHERE m.id=$1
            AND EXISTS (
              SELECT 1 FROM private.support_kb_articles a
               WHERE a.status='published'
                 AND a.audience IN ('customer','both')
                 AND a.body LIKE '%' || m.id::text || '%'
            )`,
        [id],
      )
    ).rows[0];
    if (!row) throw new ApiError("Image not found.", 404);
    const filename = String(row.filename).replace(/["\\\r\n]/g, "_");
    return new Response(new Uint8Array(row.data), {
      headers: {
        "Content-Type": row.content_type,
        "Content-Disposition": `inline; filename="${filename}"`,
        // Random immutable id; editors never overwrite, they upload a new image.
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
