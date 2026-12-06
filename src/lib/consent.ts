/**
 * Analytics consent, shared by the tracker, the consent notice and the privacy
 * choices page. One key, one meaning: everything non-essential checks this.
 */

export const ANALYTICS_CONSENT_KEY = "zenvio_analytics_consent";
/** Legacy opt-out flag kept for people who used it before the consent notice. */
export const ANALYTICS_OPTOUT_KEY = "zenvio_analytics_optout";
export const VISITOR_COOKIE = "zv_vid";
export const VISITOR_STORAGE_KEY = "zv_visitor";
export const CONSENT_EVENT = "zenvio:analytics-consent";

export type AnalyticsChoice = "granted" | "denied" | null;

export function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie.split("; ").find((part) => part.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : "";
}

export function writeCookie(name: string, value: string, maxAgeSeconds: number) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeSeconds}; samesite=lax${
    location.protocol === "https:" ? "; secure" : ""
  }`;
}

export function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; max-age=0; samesite=lax${
    location.protocol === "https:" ? "; secure" : ""
  }`;
}

export function globalPrivacyControl(): boolean {
  return typeof navigator !== "undefined" && (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

export function doNotTrack(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.doNotTrack === "1" || (window as unknown as { doNotTrack?: string }).doNotTrack === "1";
}

/** A signal that overrides a stored acceptance. */
export function optedOutBySignal(): boolean {
  return globalPrivacyControl() || doNotTrack();
}

export function readAnalyticsChoice(): AnalyticsChoice {
  try {
    const stored = localStorage.getItem(ANALYTICS_CONSENT_KEY);
    if (stored === "granted" || stored === "denied") return stored;
    if (localStorage.getItem(ANALYTICS_OPTOUT_KEY) === "1") return "denied";
    return null;
  } catch {
    return null;
  }
}

/** True only when analytics may run: explicit consent, no GPC and no DNT. */
export function analyticsAllowed(): boolean {
  return readAnalyticsChoice() === "granted" && !optedOutBySignal();
}

export function storeAnalyticsChoice(choice: "granted" | "denied") {
  try {
    localStorage.setItem(ANALYTICS_CONSENT_KEY, choice);
    if (choice === "denied") localStorage.setItem(ANALYTICS_OPTOUT_KEY, "1");
    else localStorage.removeItem(ANALYTICS_OPTOUT_KEY);
  } catch {
    /* private mode: the choice simply does not persist */
  }
  if (choice === "denied") clearAnalyticsIds();
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: choice }));
}

export function clearAnalyticsIds() {
  clearCookie(VISITOR_COOKIE);
  try {
    localStorage.removeItem(VISITOR_STORAGE_KEY);
    sessionStorage.removeItem("zv_session");
  } catch {
    /* ignore */
  }
}
