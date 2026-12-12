/**
 * Sidebar group preferences.
 *
 * The theme already keeps its choice in a readable cookie plus localStorage so
 * the server can paint the right state before hydration. The navigation groups
 * follow the same pattern: one cookie, read in the app layout, written when the
 * customer expands or collapses a group. No preference is ever guessed on the
 * client after paint, so a refresh never flickers.
 */

import type { CustomerNavGroupId } from "./customer-nav";

export const NAV_GROUPS_COOKIE = "zenvio_nav_groups";

const ONE_YEAR = 60 * 60 * 24 * 365;

const GROUP_IDS: CustomerNavGroupId[] = ["workspace", "business", "connected", "account"];

export type NavGroupState = Partial<Record<CustomerNavGroupId, boolean>>;

/** Parse a stored value. Bad input is ignored instead of breaking the shell. */
export function parseNavGroupState(raw: string | null | undefined): NavGroupState {
  if (!raw) return {};
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const state: NavGroupState = {};
  for (const id of GROUP_IDS) {
    const value = (parsed as Record<string, unknown>)[id];
    if (typeof value === "boolean") state[id] = value;
  }
  return state;
}

export function serializeNavGroupState(state: NavGroupState) {
  const ordered: NavGroupState = {};
  for (const id of GROUP_IDS) {
    if (typeof state[id] === "boolean") ordered[id] = state[id];
  }
  return JSON.stringify(ordered);
}

/** Remember the choice for the next visit. Called only from a click handler. */
export function saveNavGroupState(state: NavGroupState) {
  if (typeof document === "undefined") return;
  const value = encodeURIComponent(serializeNavGroupState(state));
  document.cookie = `${NAV_GROUPS_COOKIE}=${value}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
}
