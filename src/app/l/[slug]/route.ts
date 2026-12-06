import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { allowRequest, clientIp } from "@/lib/booking-protection";
import { recordLinkClick, resolveLink } from "@/lib/analytics/links";
import { VISITOR_COOKIE, VISITOR_PATTERN, countryFor } from "@/lib/analytics/http";

export const dynamic = "force-dynamic";

const VISITOR = VISITOR_PATTERN;

/**
 * First-party short links: /l/{slug}.
 *
 * The redirect is resolved before anything is recorded and is returned even if
 * recording fails, so a tracking outage can never take a link down.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug: raw } = await params;
  const slug = raw.toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(slug)) return new NextResponse("Not found", { status: 404 });
  const link = await resolveLink(slug);
  if (!link) return new NextResponse("This link is no longer active.", { status: 404, headers: { "Cache-Control": "no-store" } });

  const url = new URL(link.destination, request.nextUrl.origin);
  // Carry campaign tags through to the destination but never internal tracking keys.
  for (const [key, value] of request.nextUrl.searchParams) {
    if (key === "zv" || key === VISITOR_COOKIE) continue;
    if (!url.searchParams.has(key)) url.searchParams.set(key, value);
  }

  // Global Privacy Control and Do Not Track are opt-outs: the link still works,
  // but nothing is measured and no visitor identifier is created.
  const signalOptOut =
    request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1";

  let visitor = signalOptOut ? "" : request.cookies.get(VISITOR_COOKIE)?.value ?? "";
  const isNewVisitor = !signalOptOut && !VISITOR.test(visitor);
  if (isNewVisitor) visitor = randomBytes(18).toString("base64url");

  // Throttle per address: a burst is still redirected, just not counted.
  const allowed = !signalOptOut && (await allowRequest("link-redirect", clientIp(request), 120, 60).catch(() => false));
  if (allowed) {
    // Recording is awaited so the redirect only leaves once the click is stored,
    // but a failure here must never stop the redirect.
    await recordLinkClick(
      link,
      VISITOR.test(visitor) ? visitor : null,
      null,
      {
        userAgent: request.headers.get("user-agent"),
        country: countryFor(request),
        referrer: request.headers.get("referer"),
        ownHost: request.nextUrl.hostname,
        ip: clientIp(request),
      },
      {
        source: request.nextUrl.searchParams.get("utm_source"),
        medium: request.nextUrl.searchParams.get("utm_medium"),
        campaign: request.nextUrl.searchParams.get("utm_campaign"),
      },
    ).catch(() => {});
  }

  const response = NextResponse.redirect(url, 302);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (isNewVisitor) {
    response.cookies.set(VISITOR_COOKIE, visitor, {
      httpOnly: false, // the page tracker reuses this id for attribution
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return response;
}
