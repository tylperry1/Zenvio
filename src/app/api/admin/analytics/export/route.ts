import { NextRequest } from "next/server";
import { adminSession } from "@/lib/admin";
import { getPool } from "@/lib/db";
import { ApiError, failure } from "@/lib/server";
import { resolveRange } from "@/lib/analytics/range";
import {
  acquisitionReport,
  customerReport,
  linksReport,
  overviewReport,
  productReport,
  revenueReport,
  websiteReport,
} from "@/lib/analytics/reports";

export const dynamic = "force-dynamic";

/** Neutralises spreadsheet formulas in values that originate from visitors. */
function cell(value: unknown) {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function csv(rows: unknown[][], header: string[]) {
  return [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
}

const REPORTS = new Set(["overview", "website", "acquisition", "product", "customers", "revenue", "links"]);

/** Authorized CSV export. Every export is written to the admin audit log. */
export async function GET(request: NextRequest) {
  try {
    const { user } = await adminSession();
    const params = request.nextUrl.searchParams;
    const report = params.get("report") || "overview";
    if (!REPORTS.has(report)) throw new ApiError("Unknown report.");
    const range = resolveRange({ preset: params.get("preset"), from: params.get("from"), to: params.get("to") });
    let body = "";
    let name = report;
    if (report === "overview") {
      const data = await overviewReport(range);
      body = csv(
        Object.entries(data.metrics).map(([key, metric]) => [key, metric.value ?? "", metric.change ?? "", metric.definition]),
        ["metric", "value", "change_percent", "definition"],
      );
    } else if (report === "website") {
      const data = await websiteReport(range);
      body = csv(
        data.pages.map((row) => [row.label, row.value, row.share ?? ""]),
        ["page", "views", "share_percent"],
      );
    } else if (report === "acquisition") {
      const data = await acquisitionReport(range);
      body = csv(
        data.channels.map((row) => [row.label, row.value, row.share ?? ""]),
        ["channel", "visitors", "share_percent"],
      );
    } else if (report === "product") {
      const data = await productReport(range);
      body = csv(
        data.features.map((row) => [row.event, row.label, row.category, row.count, row.businesses]),
        ["event", "feature", "category", "events", "businesses"],
      );
    } else if (report === "customers") {
      const data = await customerReport(range);
      body = csv(
        data.retention.map((row) => [row.cohort, row.size, row.d7 ?? "", row.d30 ?? "", row.d90 ?? ""]),
        ["cohort_week", "businesses", "d7_percent", "d30_percent", "d90_percent"],
      );
    } else if (report === "revenue") {
      const data = await revenueReport(range);
      body = csv(
        data.byPlan.map((row) => [row.plan, row.businesses, row.mrrCents]),
        ["plan", "businesses", "monthly_amount_cents"],
      );
    } else {
      const data = await linksReport(range);
      body = csv(
        data.links.map((row) => [row.name, row.slug, row.destination, row.clicks, row.uniqueVisitors, row.botClicks, row.registrations, row.bookings]),
        ["name", "slug", "destination", "clicks", "unique_visitors", "bot_hits", "registrations", "bookings"],
      );
      name = "links";
    }
    await getPool().query("insert into private.admin_audit_log(actor_id,action,details) values($1,$2,$3)", [
      user.id,
      "analytics.export",
      JSON.stringify({ report, from: range.from, to: range.to }),
    ]);
    return new Response(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="zenvio-${name}-${range.from}-${range.to}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
