import { emailDiagnostics } from "@/lib/resend-diagnostics";
import { NextRequest } from "next/server";
import { jobsAuthorized } from "@/lib/job-authorization";
import { processScheduledJobs, runnerStatus } from "@/lib/job-runner";
import { mailReady } from "@/lib/mail";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export async function GET(r: NextRequest) {
  if (!(await jobsAuthorized(r.headers.get("authorization"))))
    return Response.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  try {
    // The trusted scheduled workflow also drains the durable HQ execution queue.
    // HQ work is independent of mail delivery, so it runs before that check.
    if (r.nextUrl.searchParams.get("hq") === "1") {
      const { runWorker } = await import("@/lib/hq/runtime");
      const result = await runWorker({ trigger: "worker" });
      let briefings: string[] = [];
      try {
        const reports = await import("@/lib/hq/reports");
        briefings = await reports.ensureScheduledBriefings("scheduled worker");
      } catch {
        // A missing briefing must never fail task dispatch.
      }
      let monitoring: { checked: number; changed: number; failed: number } | null = null;
      try {
        const legal = await import("@/lib/hq/legal");
        monitoring = await legal.runRegulatoryMonitor({ limit: 2, actor: "scheduled worker" });
      } catch {
        // No external source may fail task dispatch. Failures are recorded per source.
      }
      return Response.json(
        { ok: true, result, briefings, monitoring },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (r.nextUrl.searchParams.get("probe") === "1")
      return Response.json(
        {
          ok: true,
          configured: await mailReady(),
          scheduler: await runnerStatus(),
          emailDiagnostics: await emailDiagnostics(),
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    return Response.json(await processScheduledJobs(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      {
        error:
          "Job processing failed. Review scheduler health and delivery settings.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
