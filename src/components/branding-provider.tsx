"use client";

import { createContext, useContext, type ReactNode } from "react";
import { ORIGINAL_ASSETS, type BrandAssets } from "@/lib/branding/assets";
import { DEFAULT_VIEW, type BrandingView } from "@/lib/branding/view-types";

const BrandingContext = createContext<BrandingView>(DEFAULT_VIEW);

export function BrandingProvider({ value, children }: { value: BrandingView; children: ReactNode }) {
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

export function useBranding(): BrandingView {
  return useContext(BrandingContext);
}

/**
 * The single logo renderer. It always asks the provider for the active theme,
 * so a seasonal treatment appears in the header, footer, auth screens, booking
 * pages and admin chrome at the same time, and falls back to the original SVG
 * when no theme is active.
 */
export function BrandLogo({
  light = false,
  compact = false,
  className,
}: {
  light?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const branding = useBranding();
  const assets: BrandAssets = branding?.assets ?? ORIGINAL_ASSETS;
  const lightSrc = compact ? assets.symbol : assets.wordmark;
  const darkSrc = compact ? assets.symbolReversed : assets.wordmarkReversed;
  const width = compact ? 100 : 450;
  const height = compact ? 100 : 110;
  return (
    <span
      className={`logo brand-logo ${light ? "logo-light" : ""} ${compact ? "logo-compact" : ""} ${className ?? ""}`.trim()}
      data-brand={branding?.slug ?? "default"}
    >
      {/* Built-in themes bake their prop into the artwork so it scales with the
          mark. Only administrator-uploaded custom themes use this separate
          transparent sprite, which is drawn around the unscaled lockup. */}
      {assets.accent && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="brand-accent"
          src={compact ? assets.symbolAccent ?? assets.accent : assets.accent}
          alt=""
          aria-hidden="true"
          draggable={false}
          decoding="async"
        />
      )}
      {/* Seasonal or original artwork; the two <img>s let dark chrome pick the
          reversed lockup without reading a theme on the client. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="brand-logo-light"
        src={lightSrc}
        alt="Zenvio"
        width={width}
        height={height}
        decoding="async"
        fetchPriority={compact ? "auto" : "high"}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="brand-logo-dark"
        src={darkSrc}
        alt=""
        aria-hidden="true"
        width={width}
        height={height}
        decoding="async"
      />
    </span>
  );
}
