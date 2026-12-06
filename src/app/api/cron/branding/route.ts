/**
 * Seasonal branding reconcile endpoint.
 *
 * The active theme is resolved from the clock, not from stored state, so a page
 * viewed after a quiet week is still correct without any job running. This
 * endpoint exists so a scheduler can record the activation in the history and
 * trigger cache invalidation at the moment the calendar changes. It never
 * rewrites imagery and never fails the deployment when no database is present.
 *
 * Protect it with CRON_SECRET (Authorization: Bearer …). Without that variable
 * the endpoint is a read-only status probe.
 */
import type { NextRequest } from "next/server";
import { resolveBranding } from "@/lib/branding/engine";
import { brandingHistory, loadBranding, logHistory } from "@/lib/branding/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { state, source } = await loadBranding();
  const resolution = resolveBranding(state, new Date());
  const slug = resolution.theme?.slug ?? "default";

  let recorded = false;
  if (secret) {
    const [latest] = await brandingHistory(1);
    if (!latest || latest.theme !== slug || latest.action !== "scheduled_activation") {
      await logHistory({
        theme: slug,
        previousTheme: latest?.theme ?? null,
        action: "scheduled_activation",
        source: "scheduler",
        actorId: null,
        detail: { reason: resolution.reason, timezone: state.timezone },
      });
      recorded = true;
    }
  }

  return Response.json(
    {
      active: slug,
      label: resolution.theme?.label ?? "Default Zenvio",
      reason: resolution.reason,
      timezone: state.timezone,
      source,
      recorded,
      at: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
