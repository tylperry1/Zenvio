import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Icon } from "@/components/icons";
import { HelpSearch } from "@/components/help/help-search";
import { PublicSiteFooter } from "@/components/public-site-footer";
import { PublicSiteHeader } from "@/components/public-site-header";
import { helpCatalog } from "@/lib/help/service";
import { formatUpdated } from "@/lib/help/context";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const { category } = await params;
  const catalog = await helpCatalog({ includeBody: false });
  const row = catalog.categories.find((entry) => entry.slug === category);
  if (!row) return { title: "Help Center" };
  return {
    title: `${row.name} — Zenvio Help Center`,
    description: row.description,
    alternates: { canonical: `https://gozenvio.com/help/${row.slug}` },
    openGraph: {
      title: `${row.name} — Zenvio Help Center`,
      description: row.description,
      url: `https://gozenvio.com/help/${row.slug}`,
      siteName: "Zenvio",
      type: "website",
    },
  };
}

export default async function HelpCategoryPage({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params;
  const catalog = await helpCatalog({ includeBody: false });
  const row = catalog.categories.find((entry) => entry.slug === category);
  if (!row) notFound();

  const articles = catalog.articles.filter((article) => article.categorySlug === row.slug && article.kind === "article");
  const faqs = catalog.articles.filter((article) => article.categorySlug === row.slug && article.kind === "faq");
  const announcements = catalog.articles.filter(
    (article) => article.categorySlug === row.slug && article.kind === "announcement",
  );
  const others = catalog.categories.filter((entry) => entry.slug !== row.slug && entry.articleCount > 0);
  const countLabel = [
    `${articles.length} ${articles.length === 1 ? "guide" : "guides"}`,
    faqs.length ? `${faqs.length} ${faqs.length === 1 ? "answer" : "answers"}` : "",
    announcements.length ? `${announcements.length} ${announcements.length === 1 ? "update" : "updates"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <a className="zhc-skip" href="#zhc-main">
        Skip to content
      </a>
      <PublicSiteHeader />
      <div className="zhc-shell">
    <main className="zhc-root" id="zhc-main" tabIndex={-1}>
      <nav className="zhc-breadcrumb" aria-label="Breadcrumb">
        <Link href="/help">Help Center</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{row.name}</span>
      </nav>

      <header className="zhc-page-head">
        <p className="zhc-eyebrow" style={{ color: "var(--zhc-brand)" }}>
          <Icon name={row.icon} size={14} /> {countLabel}
        </p>
        <h1>{row.name}</h1>
        <p>{row.description}</p>
        <HelpSearch category={row.slug} variant="inline" placeholder={`Search ${row.name.toLowerCase()}…`} />
      </header>

      {articles.length ? (
        <section className="zhc-section" aria-label={`${row.name} articles`}>
          <ul className="zhc-results">
            {articles.map((article) => (
              <li className="zhc-result" key={article.slug}>
                <Link href={`/help/${row.slug}/${article.slug}`}>
                  <h2>{article.title}</h2>
                  <p>{article.description}</p>
                  <div className="zhc-result-meta">
                    <span>Guide</span>
                    <span>Updated {formatUpdated(article.updatedAt)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <div className="zhc-empty">
          <h2>No guides in this category yet</h2>
          <p>Search across every category, or contact support and we will help directly.</p>
          <div className="zhc-empty-actions">
            <Link className="zhc-btn primary" href="/help/request">
              Contact support
            </Link>
          </div>
        </div>
      )}

      {faqs.length ? (
        <section className="zhc-section" aria-labelledby="zhc-cat-faq">
          <div className="zhc-section-head">
            <div>
              <h2 id="zhc-cat-faq">Questions in this category</h2>
            </div>
          </div>
          <div className="zhc-faq">
            {faqs.map((faq) => (
              <details key={faq.slug}>
                <summary>{faq.title}</summary>
                <p>
                  {faq.description}{" "}
                  <Link href={`/help/${row.slug}/${faq.slug}`}>Read the full answer</Link>.
                </p>
              </details>
            ))}
          </div>
        </section>
      ) : null}

      {announcements.length ? (
        <section className="zhc-section" aria-labelledby="zhc-cat-news">
          <div className="zhc-section-head">
            <div>
              <h2 id="zhc-cat-news">Announcements</h2>
            </div>
          </div>
          <div className="zhc-announce">
            {announcements.map((article) => (
              <Link className="zhc-announce-card" key={article.slug} href={`/help/${row.slug}/${article.slug}`}>
                <time dateTime={article.updatedAt}>{formatUpdated(article.updatedAt)}</time>
                <h3>{article.title}</h3>
                <p>{article.description}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {others.length ? (
        <section className="zhc-section" aria-labelledby="zhc-more-categories">
          <div className="zhc-section-head">
            <div>
              <h2 id="zhc-more-categories">Other categories</h2>
            </div>
            <Link className="zhc-section-link" href="/help">
              All categories
            </Link>
          </div>
          <ul className="zhc-cats">
            {others.slice(0, 6).map((entry) => (
              <li key={entry.slug}>
                <Link className="zhc-cat" href={`/help/${entry.slug}`}>
                  <span className="zhc-cat-icon" aria-hidden="true">
                    <Icon name={entry.icon} size={20} />
                  </span>
                  <span>
                    <h3>{entry.name}</h3>
                    <p>{entry.description}</p>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
      </div>
      <PublicSiteFooter />
    </>
  );
}
