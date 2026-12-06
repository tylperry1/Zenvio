import type { NextRequest } from "next/server";

/** First-party visitor cookie shared by the redirect route and the page tracker. */
export const VISITOR_COOKIE = "zv_vid";
export const VISITOR_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Coarse country from the hosting CDN, when it provides one. Never derived from
 * an IP lookup we perform ourselves, and null when the CDN does not say.
 */
export function countryFor(request: NextRequest): string | null {
  const raw = request.headers.get("x-vercel-ip-country") || request.headers.get("cf-ipcountry") || "";
  const code = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" ? code : null;
}

export const NO_STORE = { "Cache-Control": "no-store" } as const;
