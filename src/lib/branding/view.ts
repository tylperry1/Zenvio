/**
 * The server's answer to "what does Zenvio look like right now?".
 *
 * The root layout resolves this once per request and passes it to the client
 * provider; every logo, favicon and manifest entry reads from this value, so a
 * page can never disagree with the manifest about the active theme.
 */
import { cache } from "react";
import { brandAssets } from "./assets";
import { resolveBranding } from "./engine";
import { loadBranding } from "./store";
import { DEFAULT_VIEW, type BrandingView } from "./view-types";

export { DEFAULT_VIEW };
export type { BrandingView };

export const getBrandingView = cache(async (): Promise<BrandingView> => {
  const { state } = await loadBranding();
  try {
    const resolution = resolveBranding(state, new Date());
    const theme = resolution.theme;
    return {
      slug: theme?.slug ?? null,
      label: theme?.label ?? "Default Zenvio",
      description: theme?.description ?? DEFAULT_VIEW.description,
      accent: theme?.accent ?? DEFAULT_VIEW.accent,
      mode: state.mode,
      reason: resolution.reason,
      timezone: state.timezone,
      assets: brandAssets(theme),
      version: theme?.version ?? 0,
      updatedAt: state.updatedAt,
    };
  } catch {
    return DEFAULT_VIEW;
  }
});
