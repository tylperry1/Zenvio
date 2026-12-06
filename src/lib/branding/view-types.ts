/**
 * Client-safe branding view types.
 *
 * Kept separate from `view.ts` so the client provider never imports the
 * database module through the server resolver.
 */
import { brandAssets, type BrandAssets } from "./assets";
import type { BrandMode, Resolution } from "./engine";

export type BrandingView = {
  slug: string | null;
  label: string;
  description: string;
  accent: string;
  mode: BrandMode;
  reason: Resolution["reason"];
  timezone: string;
  assets: BrandAssets;
  version: number;
  updatedAt: string | null;
};

export const DEFAULT_VIEW: BrandingView = {
  slug: null,
  label: "Default Zenvio",
  description: "The original Zenvio logo.",
  accent: "#365cff",
  mode: "off",
  reason: "default",
  timezone: "America/New_York",
  assets: brandAssets(null),
  version: 0,
  updatedAt: null,
};
