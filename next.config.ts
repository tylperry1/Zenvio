import type { NextConfig } from "next";
const config: NextConfig = {
  poweredByHeader: false,
  outputFileTracingRoot: process.cwd(),
  // Wallet passes, the tab icon and the share card render the active seasonal
  // artwork with sharp, so the traced public artwork must include the
  // pre-generated seasonal family as well.
  outputFileTracingIncludes: {
    "/api/smart-profiles/wallet/*": ["./public/brand/*.png", "./public/brand/seasonal/*.png"],
    "/api/branding/tab-icon": ["./public/brand/*.png", "./public/brand/seasonal/*.png"],
    "/api/branding/favicon": ["./public/brand/*.png", "./public/brand/seasonal/*.png"],
    "/api/branding/apple-touch-icon": ["./public/brand/*.png", "./public/brand/seasonal/*.png"],
    "/brand/og-share.png": ["./public/brand/*.png", "./public/brand/seasonal/*.png"],
  },
  // The tab icon resolves the active theme, so it is a route rather than a
  // static metadata file. The public URL stays /icon.svg for metadata, bookmarks
  // and cached links; a route folder named icon.svg is rejected as a metadata
  // icon by the build, so the route lives under /api and is rewritten here.
  async rewrites() {
    return {
      // beforeFiles so the themed routes win over the committed files of the
      // same name: the stable URLs in the head must follow the active theme on
      // prerendered pages too, not just on dynamic ones.
      beforeFiles: [
        { source: "/icon.svg", destination: "/api/branding/tab-icon" },
        { source: "/brand/favicon-32.png", destination: "/api/branding/favicon" },
        { source: "/brand/apple-touch-icon.png", destination: "/api/branding/apple-touch-icon" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  // Hard redirect (not RSC redirect()) so admin/loading.tsx cannot stream a
  // 200 on /admin/gelato before the destination settles — browser CI asserts this.
  async redirects() {
    return [
      {
        source: "/admin/gelato",
        destination: "/admin/suppliers?view=integrations",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://api.producthunt.com; font-src 'self'; connect-src 'self'; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
          },
        ],
      },
      {
        // The manifest points at themed icons, so it must never be reused from a
        // cache after the active theme changes.
        source: "/manifest.webmanifest",
        headers: [{ key: "Cache-Control", value: "no-store, max-age=0, must-revalidate" }],
      },
      {
        // The service worker must always be revalidated so fixes ship immediately.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      {
        source: "/:path(app|admin|api|portal|sign|cancel|reschedule|reset-password|sign-in|sign-up|team|request|book|demo|marketplace|support)/:rest*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};
export default config;

