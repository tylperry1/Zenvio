import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { ServiceWorkerRegister } from "@/components/pwa";
import { PublicChat } from "@/components/public-chat";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});
import "./platform.css";
import "./refinements.css";
import "./documents.css";
import "./suite.css";
import "./shell.css";
import "./workspace-design.css";
import "./ui.css";
import "./experience.css";
import "./subscriptions.css";
import "./design-system.css";
import "./workspace-polish.css";
import "./growth-suite.css";
import "./rebrand.css";
import "./profile-studio.css";
import "./public-site.css";
import "./legal.css";
import "./branding.css";
import { BrandingProvider } from "@/components/branding-provider";
import { themedVersion } from "@/lib/branding/assets";
import { getBrandingView } from "@/lib/branding/view";
import { buildId } from "@/lib/build-version";

const BASE_METADATA: Metadata = {
  title: {
    default: "Zenvio — Good things, on the calendar.",
    template: "%s | Zenvio",
  },
  description:
    "Less back-and-forth. More possibility. Share a booking link, manage your availability, and keep appointments and client relationships together.",
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || "https://gozenvio.com",
  ),
  applicationName: "Zenvio",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: [
      {
        url: "/brand/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Zenvio", statusBarStyle: "default" },
  openGraph: {
    type: "website",
    siteName: "Zenvio",
    title: "Zenvio — Good things, on the calendar.",
    description:
      "Less back-and-forth. More possibility. A calmer way to schedule and keep client relationships together.",
    images: [
      {
        url: "/brand/og-share.png",
        width: 1200,
        height: 630,
        alt: "Zenvio — Good things, on the calendar.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Zenvio — Good things, on the calendar.",
    description: "Less back-and-forth. More possibility.",
    images: ["/brand/og-share.png"],
  },
};
// Responsive viewport only: width and initial scale, no zoom restrictions.
// Pinch-to-zoom and text resizing must keep working on every device.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#151B38",
};

// Favicons follow the active seasonal theme, with the original icons as the
// permanent fallback. This is resolved on the server, so a themed favicon is in
// the HTML before any client JavaScript runs.
export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBrandingView();
  if (!branding.slug) return BASE_METADATA;
  // The tab icon and share card keep fixed paths, so the active theme version
  // travels in the query string: editing a theme changes the metadata URL and
  // stale browser-tab and social-preview caches fetch the new artwork.
  const version = themedVersion(branding.version);
  const tabIcon = `/icon.svg?${version}`;
  const shareImage = `/brand/og-share.png?${version}`;
  return {
    ...BASE_METADATA,
    icons: {
      icon: [
        { url: branding.assets.favicon32, sizes: "32x32", type: "image/png" },
        { url: tabIcon, type: "image/svg+xml" },
      ],
      apple: [{ url: branding.assets.apple180, sizes: "180x180", type: "image/png" }],
    },
    openGraph: {
      ...BASE_METADATA.openGraph,
      images: [
        {
          url: shareImage,
          width: 1200,
          height: 630,
          alt: "Zenvio — Good things, on the calendar.",
        },
      ],
    },
    twitter: { ...BASE_METADATA.twitter, images: [shareImage] },
  };
}
import "./mobile.css";
import {LaunchBanner} from "@/components/launch-banner";
import { PublicThemeSync } from "@/components/public-theme-sync";
import { AnalyticsTracker } from "@/components/analytics-tracker";
import { LegalConsentBanner } from "@/components/legal-consent-banner";
import { ThemeBootScript } from "@/components/theme-boot";
import { ThemeProvider } from "@/components/theme-control";
import { VisualViewportVars } from "@/components/visual-viewport";
import { themeSessionActive } from "@/lib/theme-session";
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [controls, signedIn, branding] = await Promise.all([
    (await import("@/lib/launch-controls")).launchControls(),
    themeSessionActive(),
    getBrandingView(),
  ]);
  const body = (
    <>
      {controls.bannerEnabled&&controls.banner&&<LaunchBanner text={controls.banner} date={controls.launchDate}/>}
      {children}
      <ServiceWorkerRegister />
      <AnalyticsTracker />
      <LegalConsentBanner />
      <PublicChat signedIn={signedIn} />
    </>
  );
  return (
    <html
      lang="en"
      className={inter.variable}
      data-brand={branding.slug ?? "default"}
      data-build={buildId()}
      style={{ "--brand-accent": branding.accent } as React.CSSProperties}
      suppressHydrationWarning
    >
      <body data-smart-cards={String(controls.features.smartCards)} data-growth={String(controls.features.growth)} data-assistant={String(controls.features.assistant)} suppressHydrationWarning>
        {/* Boot on every route so public pages honor stored/system theme on first paint. */}
        <ThemeBootScript />
        <BrandingProvider value={branding}>
          <VisualViewportVars />
          {signedIn ? (
            <ThemeProvider>{body}</ThemeProvider>
          ) : (
            <>
              <PublicThemeSync />
              {body}
            </>
          )}
        </BrandingProvider>
      </body>
    </html>
  );
}

