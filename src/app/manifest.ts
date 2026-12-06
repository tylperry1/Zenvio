import type { MetadataRoute } from "next";
import { ASSET_REVISION, brandAssets } from "@/lib/branding/assets";
import { resolveBranding } from "@/lib/branding/engine";
import { loadBranding } from "@/lib/branding/store";

// The icon set depends on the active seasonal theme, so this route resolves it
// per request rather than freezing an icon at build time.
export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { state } = await loadBranding();
  let theme = null as ReturnType<typeof resolveBranding>["theme"];
  try {
    theme = resolveBranding(state, new Date()).theme;
  } catch {
    theme = null;
  }
  const assets = brandAssets(theme);
  const original = brandAssets(null);
  const version = theme ? `${theme.slug}-${theme.version}-${ASSET_REVISION}` : "default";
  const bust = (src: string) => `${src.split("?")[0]}?v=${encodeURIComponent(version)}`;

  const icons: MetadataRoute.Manifest["icons"] = [
    { src: bust(assets.icon192), sizes: "192x192", type: "image/png", purpose: "any" },
    { src: bust(assets.icon512), sizes: "512x512", type: "image/png", purpose: "any" },
    { src: bust(assets.maskable512), sizes: "512x512", type: "image/png", purpose: "maskable" },
  ];
  // The original icon stays listed alongside a theme so a missing asset or a
  // picky install can never leave the app without an icon.
  if (theme) {
    icons.push({ src: bust(original.icon512), sizes: "512x512", type: "image/png", purpose: "any" });
  }

  const shortcutIcon = bust(assets.icon192);

  return {
    id: "/app",
    name: "Zenvio",
    short_name: "Zenvio",
    description: "Good things, on the calendar.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#F7F9FF",
    theme_color: "#151B38",
    categories: ["business", "productivity"],
    icons,
    shortcuts: [
      { name: "Calendar", url: "/app/calendar", icons: [{ src: shortcutIcon, sizes: "192x192" }] },
      { name: "Inbox", url: "/app/inbox", icons: [{ src: shortcutIcon, sizes: "192x192" }] },
      { name: "Clients", url: "/app/clients", icons: [{ src: shortcutIcon, sizes: "192x192" }] },
    ],
  };
}
