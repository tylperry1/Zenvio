import type { NextRequest } from "next/server";
import { adminSession } from "@/lib/admin";
import { getPool } from "@/lib/db";
import {
  createDirectorDraft,
  directorQueue,
  directorTicketWorkspace,
  escalateTicketToTechnology,
  reviewDirectorDraft,
  supportDirectorInsights,
} from "@/lib/support-director";
import { agentCapabilities, requireCap } from "@/lib/support-ops";
import { ApiError, body, failure, sameOrigin, uuid } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Operations Director reads. Every view is derived from recorded support data. */
export async function GET(request: NextRequest) {
  try {
    const current = await adminSession("support");
    const db = getPool();
    const caps = await agentCapabilities(db, current.token, current.access);
    requireCap(caps, "inbox");

    const view = request.nextUrl.searchParams.get("view") || "insights";
    if (view === "insights") {
      return Response.json(
        { ...(await supportDirectorInsights(db)), capabilities: caps },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (view === "queue") {
      const q = request.nextUrl.searchParams.get("q") || "";
      return Response.json(
        { tickets: await directorQueue(q, db) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (view === "drafts") {
      const ticket = request.nextUrl.searchParams.get("ticket") || "";
      if (!ticket) throw new ApiError("Choose a ticket.");
      return Response.json(
        { ...(await directorTicketWorkspace(ticket, db)), capabilities: caps },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    throw new ApiError("Unknown director view.");
  } catch (error) {
    return failure(error);
  }
}

/**
 * Operations Director actions. Drafts are prepared for review only; no action
 * here delivers a message to a customer.
 */
export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    const current = await adminSession("support");
    const db = getPool();
    const caps = await agentCapabilities(db, current.token, current.access);
    const input = await body(request);

    if (input.action === "draft") {
      requireCap(caps, "reply");
      const ticket = uuid(input.ticket);
      return Response.json(await createDirectorDraft(ticket, current.token, caps));
    }
    if (input.action === "approve-draft" || input.action === "discard-draft") {
      if (input.action === "approve-draft") requireCap(caps, "reply");
      const draft = uuid(input.draft);
      return Response.json(
        await reviewDirectorDraft(draft, current.token, input.action === "approve-draft" ? "approve" : "discard"),
      );
    }
    if (input.action === "escalate-tech") {
      requireCap(caps, "escalate");
      const ticket = uuid(input.ticket);
      const summary = typeof input.summary === "string" ? input.summary : "";
      return Response.json(await escalateTicketToTechnology(ticket, current.token, caps, summary));
    }
    throw new ApiError("Unknown director action.");
  } catch (error) {
    return failure(error);
  }
}
