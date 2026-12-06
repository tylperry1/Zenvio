import { helpCategories } from "./content.mjs";

/**
 * Builds the public shelves from the articles that are actually published.
 *
 * A category record carries its own audience, and a legacy record can lag
 * behind: the articles behind it are published to customers while the category
 * still reads `internal`. Trusting that flag hid every shelf on the Help Center
 * home and made all twelve category URLs return 404, so the shelves and their
 * counts are derived from the public articles instead. A shelf that has no
 * public article never appears, which is what keeps internal-only categories
 * off the site.
 *
 * `bundled` supplies the editorial copy (name, description, icon, order) for a
 * shelf whose category row was not returned at all.
 */
export function mergeCategories(rows, articles, bundled = helpCategories) {
  const fallbackBySlug = new Map(bundled.map((category) => [category.slug, category]));
  const bySlug = new Map();

  for (const row of rows || []) {
    if (!row || !row.slug) continue;
    bySlug.set(row.slug, {
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description || "",
      icon: row.icon || "file",
      sortOrder: Number(row.sort_order ?? row.sortOrder) || 0,
      articleCount: 0,
    });
  }

  for (const article of articles || []) {
    if (!article || !article.categorySlug) continue;
    let category = bySlug.get(article.categorySlug);
    if (!category) {
      const bundledCategory = fallbackBySlug.get(article.categorySlug);
      category = {
        id: `article-${article.categorySlug}`,
        slug: article.categorySlug,
        name: article.categoryName || bundledCategory?.name || "Help Center",
        description: bundledCategory?.description || "",
        icon: article.categoryIcon || bundledCategory?.icon || "file",
        sortOrder: Number(bundledCategory?.sortOrder) || 1000,
        articleCount: 0,
      };
      bySlug.set(article.categorySlug, category);
    }
    category.articleCount += 1;
  }

  return [...bySlug.values()].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
}
