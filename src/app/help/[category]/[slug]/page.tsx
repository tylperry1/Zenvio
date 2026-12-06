import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { headers } from "next/headers";
import { Icon } from "@/components/icons";
import { PublicSiteFooter } from "@/components/public-site-footer";
import { PublicSiteHeader } from "@/components/public-site-header";
import { ArticleFeedback } from "@/components/help/article-feedback";
import { CopyLink } from "@/components/help/copy-link";
import { MarkdownView } from "@/components/help/markdown-view";
import { formatUpdated } from "@/lib/help/context";
import { helpArticle, helpCatalog, recordArticleView, relatedArticles } from "@/lib/help/service";
import { tableOfContents } from "@/lib/help/search.mjs";
import { readingMinutes } from "@/lib/help/markdown.mjs";

export const dynamic = "force-dynamic";

const KIND_LABEL: Record<string, string> = {
  article: "Guide",
  faq: "Answer",
  announcement: "Announcement",
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string; slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const found = await helpArticle(slug);
  if (!found) return { title: "Article not found — Zenvio Help Center", robots: { index: false, follow: false } };
  const { article, category } = found;
  const url = `https://gozenvio.com/help/${category?.slug || article.categorySlug}/${article.slug}`;
  return {
    title: `${article.title} — Zenvio Help Center`,
    description: article.description,
    alternates: { canonical: url },
    openGraph: {
      title: article.title,
      description: article.description,
      url,
      siteName: "Zenvio",
      type: "article",
      modifiedTime: article.updatedAt,
    },
    twitter: { card: "summary", title: article.title, description: article.description },
    robots: { index: true, follow: true },
  };
}

export default async function HelpArticlePage({
  params,
}: {
  params: Promise<{ category: string; slug: string }>;
}) {
  const { category, slug } = await params;
  const found = await helpArticle(slug);
  if (!found) notFound();
  const { article } = found;
  // Keep one canonical URL per article.
  if (article.categorySlug && article.categorySlug !== category) {
    redirect(`/help/${article.categorySlug}/${article.slug}`);
  }

  const catalog = await helpCatalog({ includeBody: false });
  const categoryRow = catalog.categories.find((entry) => entry.slug === article.categorySlug) || null;
  const related = relatedArticles(article, catalog);
  const toc = tableOfContents(article.body || "") as { level: number; text: string; id: string }[];
  const minutes = readingMinutes(article.body || "");

  const requestHref = `/help/request?page=${encodeURIComponent(
    `/help/${article.categorySlug}/${article.slug}`,
  )}&subject=${encodeURIComponent(`Question about “${article.title}”`.slice(0, 150))}`;

  if (!article.id.startsWith("seed-")) {
    const userAgent = (await headers()).get("user-agent") || "";
    after(() => recordArticleView(article.id, { source: "help_center", userAgent }).catch(() => null));
  }

  const schema = {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: article.title,
    description: article.description,
    dateModified: article.updatedAt,
    inLanguage: "en",
    isPartOf: { "@type": "WebSite", name: "Zenvio Help Center", url: "https://gozenvio.com/help" },
    publisher: { "@type": "Organization", name: "Zenvio", url: "https://gozenvio.com" },
    mainEntityOfPage: `https://gozenvio.com/help/${article.categorySlug}/${article.slug}`,
  };

  return (
    <>
      <a className="zhc-skip" href="#zhc-main">
        Skip to content
      </a>
      <PublicSiteHeader />
      <div className="zhc-shell">
    <main className="zhc-root" id="zhc-main" tabIndex={-1}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
      />
      <nav className="zhc-breadcrumb" aria-label="Breadcrumb">
        <Link href="/help">Help Center</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/help/${article.categorySlug}`}>{categoryRow?.name || article.categoryName}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{article.title}</span>
      </nav>

      <div className="zhc-article-layout">
        <article className="zhc-article">
          <h1>{article.title}</h1>
          <p className="zhc-lede">{article.description}</p>
          <div className="zhc-article-meta">
            <span>
              <strong>{KIND_LABEL[article.kind] || "Guide"}</strong> · {article.categoryName}
            </span>
            <span>Updated {formatUpdated(article.updatedAt)}</span>
            <span>{minutes} min read</span>
            <CopyLink />
          </div>

          {toc.length > 1 ? (
            <details className="zhc-toc-mobile">
              <summary>On this page</summary>
              <ol>
                {toc.map((item) => (
                  <li key={item.id} className={`level-${item.level}`}>
                    <a href={`#${item.id}`}>{item.text}</a>
                  </li>
                ))}
              </ol>
            </details>
          ) : null}

          <MarkdownView markdown={article.body || article.description} />

          <ArticleFeedback
            slug={article.slug}
            helpfulCount={article.helpfulCount}
            unhelpfulCount={article.unhelpfulCount}
          />

          {related.length ? (
            <section className="zhc-related" aria-labelledby="zhc-related-title">
              <h2 id="zhc-related-title">Related articles</h2>
              <ul>
                {related.map((entry) => (
                  <li key={entry.slug}>
                    <Link href={`/help/${entry.categorySlug}/${entry.slug}`}>
                      <b>{entry.title}</b>
                      <small>{entry.categoryName}</small>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="zhc-contact" style={{ marginTop: 38 }}>
            <div>
              <h2>Still stuck?</h2>
              <p>
                Open a support request and we will reply in your workspace and by email. Mentioning this article helps us
                answer faster.
              </p>
            </div>
            <div className="zhc-contact-actions">
              <Link className="zhc-btn primary" href={requestHref}>
                Contact support
              </Link>
              <Link className="zhc-btn" href="/help">
                Back to the Help Center
              </Link>
            </div>
          </div>
        </article>

        <aside className="zhc-rail" aria-label="Article navigation">
          {toc.length > 1 ? (
            <nav className="zhc-rail-card toc" aria-labelledby="zhc-toc-title">
              <h2 id="zhc-toc-title">On this page</h2>
              <ol>
                {toc.map((item) => (
                  <li key={item.id} className={`level-${item.level}`}>
                    <a href={`#${item.id}`}>{item.text}</a>
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}
          <div className="zhc-rail-card zhc-rail-help">
            <h2>Help Center</h2>
            <p>Search all {catalog.articles.length} published articles, or browse the category this belongs to.</p>
            <p>
              <Link href={`/help/${article.categorySlug}`}>More in {categoryRow?.name || article.categoryName}</Link>
            </p>
            <p style={{ marginBottom: 0 }}>
              <Link href={requestHref}>Ask us directly</Link>
            </p>
          </div>
          <div className="zhc-rail-card">
            <h2>Article details</h2>
            <p style={{ margin: 0, fontSize: 13, color: "var(--zhc-muted)", lineHeight: 1.6 }}>
              <Icon name="file" size={13} /> {article.categoryName}
              <br />
              <Icon name="clock" size={13} /> Updated {formatUpdated(article.updatedAt)}
              <br />
              <Icon name="eye" size={13} /> Feedback counts are live from readers.
            </p>
          </div>
        </aside>
      </div>
    </main>
      </div>
      <PublicSiteFooter />
    </>
  );
}
