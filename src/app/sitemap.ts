import type { MetadataRoute } from "next";
import { helpCatalog } from "@/lib/help/service";

// Only public marketing pages and published Help Center articles. Never
// enumerate accounts, tickets, documents, support requests or bearer URLs.
const BASE = "https://gozenvio.com";

// The catalog is database-backed, so the sitemap is regenerated instead of
// freezing the seed content at build time. Admin publishing is what decides
// which articles search engines may index.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (process.env.VERCEL_ENV === "preview") return [];
  const catalog = await helpCatalog({ includeBody: false });
  const pages = [
    "",
    "/features",
    "/pricing",
    "/about",
    "/early-access",
    "/contact",
    "/help",
    "/privacy",
    "/terms",
  ].map((path) => ({ url: `${BASE}${path}` }));

  // One canonical URL per category and article: /help/<category>/<slug>.
  const categories = [...new Set(catalog.articles.map((entry) => entry.categorySlug))].filter(Boolean).sort();
  const helpCategories = categories.map((slug) => ({ url: `${BASE}/help/${slug}` }));
  const articles = catalog.articles
    .filter((entry) => entry.slug && entry.categorySlug)
    .map((entry) => {
      const updated = new Date(entry.updatedAt);
      return {
        url: `${BASE}/help/${entry.categorySlug}/${entry.slug}`,
        ...(Number.isNaN(updated.getTime()) ? {} : { lastModified: updated }),
      };
    });

  return [...pages, ...helpCategories, ...articles];
}
