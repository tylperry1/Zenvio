"use client";

import { Suspense, useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * First-party page tracking.
 *
 * - Cookie/local identifier only; no fingerprinting, IP capture or cross-site
 *   signal. The same id is set by /l/{slug} so link clicks can be attributed.
 * - Honours Do Not Track and a local opt-out (`zenvio_analytics_optout=1`).
 * - Never blocks navigation: beacons are fire-and-forget and the API always
 *   answers 204.
 * - Skips authenticated consoles and private flows.
 */

const SKIP = [/^\/admin(\/|$)/, /^\/app(\/|$)/, /^\/api(\/|$)/, /^\/sign-in/, /^\/reset-password/, /^\/maintenance/, /^\/l\//];
const VISITOR_COOKIE = "zv_vid";
const OPTOUT_KEY = "zenvio_analytics_optout";

function randomId() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function readCookie(name: string) {
  const match = document.cookie.split("; ").find((part) => part.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : "";
}

function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax${
    location.protocol === "https:" ? "; secure" : ""
  }`;
}

function visitorId() {
  const fromCookie = readCookie(VISITOR_COOKIE);
  if (/^[A-Za-z0-9_-]{8,64}$/.test(fromCookie)) return fromCookie;
  const stored = localStorage.getItem("zv_visitor");
  const id = stored && /^[A-Za-z0-9_-]{8,64}$/.test(stored) ? stored : randomId();
  localStorage.setItem("zv_visitor", id);
  writeCookie(VISITOR_COOKIE, id);
  return id;
}

function sessionId() {
  const stored = sessionStorage.getItem("zv_session");
  if (stored && /^[A-Za-z0-9_-]{8,64}$/.test(stored)) return stored;
  const id = randomId();
  sessionStorage.setItem("zv_session", id);
  return id;
}

function optedOut() {
  if (navigator.doNotTrack === "1" || (window as unknown as { doNotTrack?: string }).doNotTrack === "1") return true;
  try {
    return localStorage.getItem(OPTOUT_KEY) === "1";
  } catch {
    return true;
  }
}

type Event = {
  eventId: string;
  name: string;
  occurredAt: string;
  visitorId: string;
  sessionId: string;
  path: string;
  referrer?: string;
  source?: string | null;
  medium?: string | null;
  campaign?: string | null;
  properties?: Record<string, string | number | boolean>;
};

function send(events: Event[]) {
  try {
    const payload = JSON.stringify({ events });
    // keepalive lets the request finish during navigation/unload.
    fetch("/api/analytics/collect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
      credentials: "same-origin",
    }).catch(() => {});
  } catch {
    /* analytics is never allowed to break the page */
  }
}

function Tracker() {
  const pathname = usePathname();
  const params = useSearchParams();

  useEffect(() => {
    if (!pathname || SKIP.some((pattern) => pattern.test(pathname)) || optedOut()) return;
    const visitor = visitorId();
    const session = sessionId();
    const now = new Date().toISOString();
    const events: Event[] = [
      {
        eventId: crypto.randomUUID(),
        name: "page_view",
        occurredAt: now,
        visitorId: visitor,
        sessionId: session,
        path: pathname,
        referrer: document.referrer || undefined,
        source: params.get("utm_source"),
        medium: params.get("utm_medium"),
        campaign: params.get("utm_campaign"),
        properties: { title: document.title.slice(0, 120) },
      },
    ];
    if (pathname === "/pricing") {
      events.push({
        eventId: crypto.randomUUID(),
        name: "pricing_view",
        occurredAt: now,
        visitorId: visitor,
        sessionId: session,
        path: pathname,
      });
    }
    send(events);
  }, [pathname, params]);

  useEffect(() => {
    if (optedOut()) return;
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as HTMLElement | null)?.closest("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href") || "";
      const isCta = anchor.hasAttribute("data-cta") || /\/(sign-up|pricing|demo|request)\b/.test(href);
      if (!isCta) return;
      send([
        {
          eventId: crypto.randomUUID(),
          name: "cta_click",
          occurredAt: new Date().toISOString(),
          visitorId: visitorId(),
          sessionId: sessionId(),
          path: location.pathname,
          properties: { label: (anchor.textContent || "link").trim().slice(0, 120), href: href.slice(0, 120) },
        },
      ]);
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);

  return null;
}

export function AnalyticsTracker() {
  return (
    <Suspense fallback={null}>
      <Tracker />
    </Suspense>
  );
}
