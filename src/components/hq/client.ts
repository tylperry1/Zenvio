"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export class HqRequestError extends Error {}

function messageFrom(data: unknown, fallback: string) {
  if (data && typeof data === "object" && "error" in data) {
    const value = (data as { error?: unknown }).error;
    if (typeof value === "string" && value) return value;
  }
  return fallback;
}

export async function hqGet<T>(
  view: string,
  params: Record<string, string | undefined> = {},
): Promise<T> {
  const search = new URLSearchParams({ view });
  for (const [key, value] of Object.entries(params))
    if (value !== undefined && value !== "") search.set(key, value);
  const response = await fetch(`/api/hq?${search.toString()}`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new HqRequestError(
      messageFrom(data, "HQ could not load this view. Try again."),
    );
  return data as T;
}

export async function hqPost<T = Record<string, unknown>>(
  payload: Record<string, unknown>,
): Promise<T> {
  const response = await fetch("/api/hq", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new HqRequestError(
      messageFrom(data, "That action could not be completed."),
    );
  return data as T;
}

export type HqQuery<T> = {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
};

/**
 * Fetches a server-authorized HQ view and quietly refreshes it while the tab is
 * visible. The first paint owns the skeleton; refreshes do not flash.
 */
export function useHqData<T>(
  view: string,
  params: Record<string, string | undefined> = {},
  pollMs = 20000,
): HqQuery<T> {
  const key = JSON.stringify(params);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // A monotonic token, not a boolean: a slow response for a previous view must
  // never overwrite the view the CEO is looking at now.
  const requestId = useRef(0);
  const loadedOnce = useRef(false);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    if (!loadedOnce.current) setLoading(true);
    try {
      const next = await hqGet<T>(view, JSON.parse(key) as Record<string, string>);
      if (id !== requestId.current) return;
      setData(next);
      setError(null);
      loadedOnce.current = true;
    } catch (cause) {
      if (id !== requestId.current) return;
      setError(
        cause instanceof Error
          ? cause.message
          : "HQ could not load this view. Try again.",
      );
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [view, key]);

  useEffect(() => {
    loadedOnce.current = false;
    void reload();
    return () => {
      requestId.current += 1;
    };
  }, [reload]);

  useEffect(() => {
    if (!pollMs) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [pollMs, reload]);

  return { data, error, loading, reload };
}
