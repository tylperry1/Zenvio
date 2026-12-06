"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  CONSENT_EVENT,
  VISITOR_COOKIE,
  VISITOR_STORAGE_KEY,
  analyticsAllowed,
  readCookie,
  writeCookie,
} from "@/lib/consent";

/**
 * First-party page tracking.
 *
 * - Runs only after an explicit analytics consent; no cookie, no event and no
 *   identifier is created before that. GPC and DNT always override consent.
 * - Cookie/local identifier only; no fingerprinting, IP capture or cross-site
 *   signal. The same id is set by /l/{slug} so link clicks can be attributed.
 * - Never blocks navigation: beacons are fire-and-forget and the API always
 *   answers 204.
 * - Skips authenticated consoles and private flows.
 */

const SKIP = [/^\/admin(\/|$)/, /^\/app(\/|$)/, /^\/api(\/|$)/, /^\/sign-in/, /^\/reset-password/, /^\/maintenance/, /^\/l\//];

function randomId() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function visitorId() {
  const fromCookie = readCookie(VISITOR_COOKIE);
  if (/^[A-Za-z0-9_-]{8,64}$/.test(fromCookie)) return fromCookie;
  const stored = localStorage.getItem(VISITOR_STORAGE_KEY);
  const id = stored && /^[A-Za-z0-9_-]{8,64}$/.test(stored) ? stored : randomId();
  localStorage.setItem(VISITOR_STORAGE_KEY, id);
  writeCookie(VISITOR_COOKIE, id, 31536000);
  return id;
}

function sessionId() {
  const stored = sessionStorage.getItem("zv_session");
  if (stored && /^[A-Za-z0-9_-]{8,64}$/.test(stored)) return stored;
  const id = randomId();
  sessionStorage.setItem("zv_session", id);
  return id;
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
    fetch("/api/analytics/collect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events }),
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
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    const check = () => setAllowed(analyticsAllowed());
    check();
    window.addEventListener(CONSENT_EVENT, check);
    window.addEventListener("storage", check);
    return () => {
      window.removeEventListener(CONSENT_EVENT, check);
      window.removeEventListener("storage", check);
    };
  }, []);

  useEffect(() => {
    if (!allowed || !pathname || SKIP.some((pattern) => pattern.test(pathname))) return;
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
  }, [allowed, pathname, params]);

  useEffect(() => {
    if (!allowed) return;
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
  }, [allowed]);

  return null;
}

export function AnalyticsTracker() {
  return (
    <Suspense fallback={null}>
      <Tracker />
    </Suspense>
  );
}
