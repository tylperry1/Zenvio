import { NextRequest } from "next/server";
import { adminSession } from "@/lib/admin";
import { getPool } from "@/lib/db";
import { ApiError, body, failure, sameOrigin, uuid } from "@/lib/server";
import { checkDestination, checkName, checkSlug, createLink, listLinks, updateLink } from "@/lib/analytics/links";
import { recordSystemEvent } from "@/lib/analytics/ingest";

export const dynamic = "force-dynamic";

/** Master admin only: platform links are not a tenant feature. */
export async function GET() {
  try {
    await adminSession();
    const links = await listLinks();
    return Response.json({ links }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await adminSession();
    sameOrigin(request);
    const input = (await body(request)) as Record<string, unknown>;
    const name = checkName(input.name);
    if (!name.ok) throw new ApiError(name.reason);
    const slug = checkSlug(input.slug);
    if (!slug.ok) throw new ApiError(slug.reason);
    const destination = checkDestination(input.destination);
    if (!destination.ok) throw new ApiError(destination.reason);
    const expiresAt = typeof input.expiresAt === "string" && input.expiresAt ? new Date(`${input.expiresAt}T23:59:59Z`) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) throw new ApiError("That expiry date is not valid.");
    try {
      const link = await createLink(
        {
          slug: slug.value,
          name: name.value,
          destination: destination.value,
          source: typeof input.source === "string" ? input.source.slice(0, 40) : null,
          medium: typeof input.medium === "string" ? input.medium.slice(0, 40) : null,
          campaign: typeof input.campaign === "string" ? input.campaign.slice(0, 80) : null,
          expiresAt,
        },
        user.id,
      );
      return Response.json({ link }, { status: 201, headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new ApiError("That slug is already in use.", 409);
      throw error;
    }
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user } = await adminSession();
    sameOrigin(request);
    const input = (await body(request)) as Record<string, unknown>;
    const id = uuid(input.id);
    const changes: Parameters<typeof updateLink>[1] = {};
    if (input.destination !== undefined) {
      const destination = checkDestination(input.destination);
      if (!destination.ok) throw new ApiError(destination.reason);
      changes.destination = destination.value;
    }
    if (input.name !== undefined) {
      const name = checkName(input.name);
      if (!name.ok) throw new ApiError(name.reason);
      changes.name = name.value;
    }
    if (typeof input.enabled === "boolean") changes.enabled = input.enabled;
    if (typeof input.campaign === "string") changes.campaign = input.campaign.slice(0, 80);
    if (typeof input.expiresAt === "string") {
      const expires = input.expiresAt ? new Date(`${input.expiresAt}T23:59:59Z`) : null;
      if (expires && Number.isNaN(expires.getTime())) throw new ApiError("That expiry date is not valid.");
      changes.expiresAt = expires;
    }
    const link = await updateLink(id, changes, user.id);
    if (!link) throw new ApiError("That link no longer exists.", 404);
    return Response.json({ link }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    await recordSystemEvent({
      kind: "analytics_link_update_failed",
      severity: "low",
      route: "/api/admin/analytics/links",
      dedupeKey: `link-update-${new Date().toISOString().slice(0, 13)}`,
    });
    return failure(error);
  }
}
