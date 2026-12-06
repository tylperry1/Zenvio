/**
 * Asset URLs for a theme.
 *
 * The default theme keeps the original SVG artwork, byte for byte, so Zenvio
 * never drifts from its own logo. Built-in themes point at pre-generated PNGs
 * (same artwork, decorations composited around it). Custom themes are rendered
 * on demand from the original artwork plus an administrator's uploaded overlay.
 */
import type { SeasonalTheme } from "./engine";

export type BrandAssets = {
  wordmark: string;
  wordmarkReversed: string;
  symbol: string;
  symbolReversed: string;
  /** Optional decoration sprite for administrator-uploaded custom themes. */
  accent: string | null;
  symbolAccent: string | null;
  icon192: string;
  icon512: string;
  maskable512: string;
  apple180: string;
  favicon32: string;
};

/**
 * Bumped whenever the generated artwork changes. Without it the CDN and
 * browsers would keep serving the previous PNGs at the same URL after a theme
 * switch or a decorative redesign.
 */
export const ASSET_REVISION = "4";

/**
 * Cache key for surfaces whose URL is fixed (the tab icon and share card).
 * It carries the theme version, so the metadata URL changes and browser-tab
 * and social-preview caches pick up the new artwork when a theme is edited.
 */
export function themedVersion(version: number): string {
  return `v=${version}-${ASSET_REVISION}`;
}

export const ORIGINAL_ASSETS: BrandAssets = {
  wordmark: "/brand/zenvio-primary.svg",
  wordmarkReversed: "/brand/zenvio-reversed.svg",
  symbol: "/brand/zenvio-symbol.svg",
  symbolReversed: "/brand/zenvio-symbol-reversed.svg",
  accent: null,
  symbolAccent: null,
  icon192: "/brand/icon-192.png",
  icon512: "/brand/icon-512.png",
  maskable512: "/brand/seasonal/default-maskable-512.png",
  apple180: "/brand/apple-touch-icon.png",
  favicon32: "/brand/favicon-32.png",
};

/** Slugs that have pre-generated artwork; anything else must be a custom theme. */
export const BUILTIN_ICON_SLUGS = new Set([
  "christmas",
  "halloween",
  "valentines",
  "newyear",
  "independence",
  "spring",
  "autumn",
  "summer",
  "thanksgiving",
  "easter",
]);

export const SAFE_SLUG = /^[a-z][a-z0-9-]{1,40}$/;

export function brandAssets(theme: SeasonalTheme | null): BrandAssets {
  if (!theme) return ORIGINAL_ASSETS;
  const version = themedVersion(theme.version);
  if (theme.kind === "builtin" && BUILTIN_ICON_SLUGS.has(theme.slug)) {
    const base = `/brand/seasonal/${theme.slug}`;
    return {
      wordmark: `${base}-wordmark.png?${version}`,
      wordmarkReversed: `${base}-wordmark-reversed.png?${version}`,
      symbol: `${base}-symbol.png?${version}`,
      symbolReversed: `${base}-symbol-reversed.png?${version}`,
      // Built-in decorations are part of the artwork now, so there is no
      // separate sprite to draw around it. Custom uploads still use one.
      accent: null,
      symbolAccent: null,
      icon192: `${base}-192.png?${version}`,
      icon512: `${base}-512.png?${version}`,
      maskable512: `${base}-maskable-512.png?${version}`,
      apple180: `${base}-apple-180.png?${version}`,
      favicon32: `${base}-favicon-32.png?${version}`,
    };
  }
  if (!SAFE_SLUG.test(theme.slug)) return ORIGINAL_ASSETS;
  const base = `/api/branding/asset/${theme.slug}`;
  return {
    wordmark: `${base}/wordmark?${version}`,
    wordmarkReversed: `${base}/wordmark?reversed=1&${version}`,
    symbol: `${base}/symbol?${version}`,
    symbolReversed: `${base}/symbol?reversed=1&${version}`,
    accent: `${base}/accent?${version}`,
    symbolAccent: `${base}/symbol-accent?${version}`,
    icon192: `${base}/icon-192?${version}`,
    icon512: `${base}/icon-512?${version}`,
    maskable512: `${base}/icon-maskable-512?${version}`,
    apple180: `${base}/icon-180?${version}`,
    favicon32: `${base}/icon-32?${version}`,
  };
}
