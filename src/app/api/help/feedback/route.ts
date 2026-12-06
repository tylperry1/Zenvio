import type { NextRequest } from "next/server";
import { allowRequest, clientIp } from "@/lib/booking-protection";
import { recordArticleFeedback } from "@/lib/help/service";
import { ApiError, body, failure, sameOrigin, string } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Article feedback. One vote per visitor per article per day; changing a vote updates it. */
export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    if (!(await allowRequest("help-feedback", clientIp(request), 30, 3600))) {
      throw new ApiError("Too many feedback submissions. Please try again later.", 429);
    }
    const input = await body(request);
    const slug = string(input.slug, "article", 160);
    if (typeof input.helpful !== "boolean") throw new ApiError("Choose whether the article helped.");
    const reason = typeof input.reason === "string" ? input.reason.slice(0, 80) : "";
    const comment = typeof input.comment === "string" ? input.comment.slice(0, 1000) : "";
    const result = await recordArticleFeedback(request, {
      slug,
      helpful: input.helpful,
      reason,
      comment,
    });
    return Response.json(result);
  } catch (error) {
    return failure(error);
  }
}
