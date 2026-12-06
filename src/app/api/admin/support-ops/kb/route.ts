import type { NextRequest } from "next/server";
import { failure } from "@/lib/server";
import { kbAdminGet, kbAdminPost } from "@/lib/support-kb-admin";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    return Response.json(await kbAdminGet(request), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    return Response.json(await kbAdminPost(request));
  } catch (error) {
    return failure(error);
  }
}
