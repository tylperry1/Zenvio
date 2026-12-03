import { createHash } from "node:crypto";
import { themeBootScript } from "./theme";

// The pre-hydration theme boot is the only inline script Zenvio renders itself.
// It is allowed by hash so statically rendered pages can keep a stable policy,
// while Next-managed scripts on dynamic pages receive the per-request nonce.
const themeBootHash = createHash("sha256").update(themeBootScript).digest("base64");

const shared = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://api.producthunt.com",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src https://challenges.cloudflare.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
] as const;

/** Prerendered public pages: their flight payload is inlined at build time, so no nonce can exist. */
export function publicCsp() {
  return [
    ...shared,
    "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  ].join("; ");
}

/** Dynamically rendered authenticated consoles: Next stamps its scripts with this nonce. */
export function strictCsp(nonce: string) {
  if (!/^[A-Za-z0-9+/]{16,64}={0,2}$/.test(nonce))
    throw new Error("Invalid CSP nonce.");
  return [
    ...shared,
    `script-src 'self' 'nonce-${nonce}' 'sha256-${themeBootHash}' https://challenges.cloudflare.com`,
  ].join("; ");
}

export const themeBootScriptHash = themeBootHash;
