import type { NextRequest } from "next/server";
import { createHelpRequest } from "@/lib/help/service";
import { failure } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Creates a Help Center support request for the signed-in customer. */
export async function POST(request: NextRequest) {
  try {
    return Response.json(await createHelpRequest(request));
  } catch (error) {
    return failure(error);
  }
}
