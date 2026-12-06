import Link from "next/link";
import type { Metadata } from "next";
import { after } from "next/server";
import { headers } from "next/headers";
import { HelpSearch } from "@/components/help/help-search";
import { PublicSiteFooter } from "@/components/public-site-footer";
import { PublicSiteHeader } from "@/components/public-site-header";
import { formatUpdated } from "@/lib/help/context";
import { helpCatalog, recordSearch } from "@/lib/help/service";
import { rankArticles, highlightSegments, suggestArticles } from "@/lib/help/search.mjs";
import { popularSearches } from "@/lib/help/content.mjs";

export const dynamic = "force-dynamic";

type Result = {
  slug: string;
  title: string;
  description: string;
  category: string;
  categorySlug: string;
  excerpt: string;
  updatedAt: string;
};

function Marked({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {highlightSegments(text, terms).map((segment, index) => (
        <span key={index} className={segment.match ? "zhc-mark" : undefined}>
          {segment.text}
        </span>
      ))}
    </>
  );
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.slice(0, 80) : "";
  return {
    title: q ? `Help search: ${q}` : "Search the Zenvio Help Center",
    description: "Search Zenvio help articles by title, content, category, keyword and common synonyms.",
    // Search result pages are useful to readers but duplicate content for crawlers.
    robots: { index: false, follow: true },
    alternates: { canonical: "https://gozenvio.com/help" },
  };
}

export default async function HelpSearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string }>;
}) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.slice(0, 120).trim() : "";
  const category = typeof params.category === "string" ? params.category.slice(0, 80) : "";
  const catalog = await helpCatalog({ includeBody: true });
  const categoryRow = catalog.categories.find((entry) => entry.slug === category);

  const ranked = query
    ? (rankArticles(catalog.articles, query, { limit: 20, categorySlug: category }) as {
        results: Result[];
        terms: string[];
        total: number;
        fuzzy: boolean;
      })
    : { results: [], terms: [], total: 0, fuzzy: false };

  if (query.length >= 2) {
    const userAgent = (await headers()).get("user-agent") || "";
    if (!/bot|crawl|spider|preview/i.test(userAgent)) {
      after(() => recordSearch({ query, results: ranked.total, categorySlug: category }).catch(() => null));
    }
  }

  // A handful of alternatives when nothing matched: nearest category articles.
  const suggestions = !ranked.results.length
    ? suggestArticles(
        catalog.articles.filter((article) => article.kind === "article" && (!category || article.categorySlug === category)),
        "",
        { limit: 4 },
      )
    : [];

  return (
    <>
      <a className="zhc-skip" href="#zhc-main">
        Skip to content
      </a>
      <PublicSiteHeader />
      <div className="zhc-shell">
    <main className="zhc-root" id="zhc-main" tabIndex={-1}>
      <header className="zhc-page-head">
        <p className="zhc-eyebrow" style={{ color: "var(--zhc-brand)" }}>
          Help Center search
        </p>
        <h1>{query ? `Results for “${query}”` : "Search the Help Center"}</h1>
        <p>
          {query
            ? `${ranked.total} ${ranked.total === 1 ? "article matches" : "articles match"}${
                categoryRow ? ` in ${categoryRow.name}` : ""
              }.${ranked.fuzzy ? " Close spellings were included." : ""}`
            : "Search titles, article content, categories and common synonyms. Every result is a published article."}
        </p>
        <HelpSearch defaultValue={query} category={category} variant="inline" autoFocus={!query} />
        {categoryRow ? (
          <p className="zhc-aside-hint">
            Filtered to <strong>{categoryRow.name}</strong>. <Link href={`/help/search?q=${encodeURIComponent(query)}`}>Search all categories</Link>.
          </p>
        ) : null}
      </header>

      {ranked.results.length ? (
        <ul className="zhc-results">
          {ranked.results.map((result: Result) => (
            <li className="zhc-result" key={result.slug}>
              <Link href={`/help/${result.categorySlug}/${result.slug}`}>
                <h2>
                  <Marked text={result.title} terms={ranked.terms} />
                </h2>
                <p>
                  <Marked text={result.excerpt || result.description} terms={ranked.terms} />
                </p>
                <div className="zhc-result-meta">
                  <span>{result.category}</span>
                  <span>Updated {formatUpdated(result.updatedAt)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : query ? (
        <section className="zhc-empty" aria-labelledby="zhc-no-results">
          <h2 id="zhc-no-results">No article matches that search</h2>
          <p>
            Try a shorter phrase, a different word for the same thing (“cancel” instead of “call off”), or browse a
            category. If the answer is not here, tell us — a real person will reply with a ticket you can follow.
          </p>
          <div className="zhc-empty-actions">
            <Link className="zhc-btn primary" href={`/help/request?subject=${encodeURIComponent(`Question: ${query}`.slice(0, 150))}`}>
              Contact support
            </Link>
            <Link className="zhc-btn" href="/help">
              Browse categories
            </Link>
          </div>
          {suggestions.length ? (
            <div style={{ marginTop: 26, textAlign: "left" }}>
              <h2 style={{ fontSize: 16 }}>A few articles people often want</h2>
              <ul className="zhc-list">
                {suggestions.map((item: { slug: string; title: string; category?: string; description?: string }) => (
                  <li key={item.slug}>
                    <Link
                      href={
                        catalog.articles.find((article) => article.slug === item.slug)
                          ? `/help/${catalog.articles.find((article) => article.slug === item.slug)?.categorySlug}/${item.slug}`
                          : "/help"
                      }
                    >
                      <span className="zhc-list-text">
                        <b>{item.title}</b>
                        <small>{item.description}</small>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="zhc-aside-hint" style={{ marginTop: 24 }}>
            Popular searches:{" "}
            {popularSearches.slice(0, 4).map((term, index) => (
              <span key={term}>
                {index ? " · " : ""}
                <Link href={`/help/search?q=${encodeURIComponent(term)}`}>{term}</Link>
              </span>
            ))}
          </p>
        </section>
      ) : (
        <section className="zhc-empty">
          <h2>Start with a word or a problem</h2>
          <p>“Time zone”, “refund”, “reschedule”, “booking link not working” — plain language works.</p>
          <div className="zhc-empty-actions">
            <Link className="zhc-btn" href="/help">
              Browse all categories
            </Link>
          </div>
        </section>
      )}
    </main>
      </div>
      <PublicSiteFooter />
    </>
  );
}
