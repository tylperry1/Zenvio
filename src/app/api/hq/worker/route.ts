import { NextRequest } from "next/server";
import { jobsAuthorized } from "@/lib/job-authorization";
import { currentHqCeo } from "@/lib/hq/auth";
import { runWorker, retryOrResumeFailure } from "@/lib/hq/runtime";
import { sameOrigin } from "@/lib/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const json = (data: unknown) =>
  Response.json(data, { headers: { "Cache-Control": "no-store" } });

async function schedulerAuthorized(request: NextRequest) {
  if (await jobsAuthorized(request.headers.get("authorization"))) return true;
  const ceo = await currentHqCeo();
  if (!ceo) return false;
  sameOrigin(request);
  return true;
}

/**
 * Durable HQ worker. Scheduled infrastructure (GitHub Actions or Vercel Cron
 * with CRON_SECRET) or the signed-in CEO can drain the queue. Work survives the
 * request: every unit is a Postgres row with a lease.
 */
export async function GET(request: NextRequest) {
  try {
    if (!(await schedulerAuthorized(request)))
      return json({ error: "Unauthorized" });
  } catch {
    return json({ error: "Unauthorized" });
  }
  try {
    return json({ ok: true, result: await runWorker({ trigger: "worker" }) });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "HQ worker failed.";
    await retryOrResumeFailure("worker", message).catch(() => null);
    return Response.json(
      { error: "The HQ worker could not complete. Check the HQ audit log." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(request: NextRequest) {
  return GET(request);
}
