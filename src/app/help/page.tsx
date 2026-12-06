import Link from "next/link";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Icon } from "@/components/icons";
import { PublicSiteFooter } from "@/components/public-site-footer";
import { PublicSiteHeader } from "@/components/public-site-header";
import { HelpSearch } from "@/components/help/help-search";
import { MarkdownView } from "@/components/help/markdown-view";
import { formatUpdated, helpCategoryForPath } from "@/lib/help/context";
import { helpCatalog, type HelpArticle } from "@/lib/help/service";
import { popularSearches } from "@/lib/help/content.mjs";
import { publicPricingSurface } from "@/lib/public-pricing-surface";
import { formatUsdCents } from "@/lib/public-pricing-display";
import { themeSessionActive } from "@/lib/theme-session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Zenvio Help Center — answers, guides and support",
  description:
    "Search Zenvio guides for scheduling, booking pages, Smart Cards, billing, teams, integrations and troubleshooting. Contact support with a trackable ticket.",
  alternates: { canonical: "https://gozenvio.com/help" },
  openGraph: {
    title: "Zenvio Help Center",
    description: "Clear answers for your next step with Zenvio — searchable guides and real support.",
    url: "https://gozenvio.com/help",
    siteName: "Zenvio",
    type: "website",
  },
  twitter: { card: "summary", title: "Zenvio Help Center", description: "Searchable guides and real support." },
};

const articleHref = (article: HelpArticle) => `/help/${article.categorySlug}/${article.slug}`;

function ArticleRow({ article }: { article: HelpArticle }) {
  return (
    <li>
      <Link href={articleHref(article)}>
        <span className="zhc-list-text">
          <b>{article.title}</b>
          <small>{article.description}</small>
        </span>
        <span className="zhc-list-arrow" aria-hidden="true">
          <Icon name="chevron" size={15} />
        </span>
      </Link>
    </li>
  );
}

export default async function HelpHome() {
  const [catalog, requestHeaders, signedIn] = await Promise.all([
    helpCatalog({ includeBody: false }),
    headers(),
    themeSessionActive(),
  ]);
  const articles = catalog.articles;
  const categories = catalog.categories.filter((category) => category.articleCount > 0);
  const published = articles.filter((article) => article.kind === "article");
  const featured = published.filter((article) => article.featured).slice(0, 5);
  const recent = [...published]
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, 5);
  const gettingStarted = articles.filter(
    (article) => article.categorySlug === "getting-started" && article.kind === "article",
  ).slice(0, 3);
  const announcements = articles.filter((article) => article.kind === "announcement").slice(0, 3);
  const faqs = articles.filter((article) => article.kind === "faq").slice(0, 6);

  let contextCategory = "";
  const referrer = requestHeaders.get("referer");
  if (referrer) {
    try {
      contextCategory = helpCategoryForPath(new URL(referrer).pathname);
    } catch {
      contextCategory = "";
    }
  }
  const contextCategoryRow = categories.find((category) => category.slug === contextCategory);
  const suggested = contextCategoryRow
    ? articles.filter((article) => article.categorySlug === contextCategoryRow.slug && article.kind === "article").slice(0, 3)
    : [];

  // Billing questions need the same live catalog checkout uses, never a copy that
  // can drift. A catalog read failure simply omits the block.
  type PlanOffer = { id: string; name: string; monthly: number; annual: number; seats: number | null };
  let offers: PlanOffer[] = [];
  let previewOnly = false;
  try {
    const surface = await publicPricingSurface();
    offers = surface.display.offers
      .filter((offer) => ["starter", "professional", "business"].includes(offer.id))
      .map((offer) => ({ id: offer.id, name: offer.name, monthly: offer.monthly, annual: offer.annual, seats: offer.seats }))
      .filter((offer): offer is PlanOffer => offer.monthly !== null && offer.annual !== null);
    previewOnly = surface.previewOnly;
  } catch {
    offers = [];
  }

  return (
    <>
      <a className="zhc-skip" href="#zhc-main">
        Skip to content
      </a>
      <PublicSiteHeader />
      <div className="zhc-shell">
    <main className="zhc-root" id="zhc-main" tabIndex={-1}>
      <section className="zhc-hero" aria-labelledby="zhc-h1">
        <p className="zhc-eyebrow">
          <Icon name="spark" size={14} /> Zenvio Help Center
        </p>
        <h1 id="zhc-h1">How can we help?</h1>
        <p className="zhc-hero-lead">
          Search guides for your schedule, booking pages, clients, billing and everything around them. If an answer is
          not here, open a support request and follow it to resolution.
        </p>
        <HelpSearch />
        <ul className="zhc-chips" aria-label="Popular searches">
          <li aria-hidden="true">Popular:</li>
          {popularSearches.map((term) => (
            <li key={term}>
              <Link className="zhc-chip" href={`/help/search?q=${encodeURIComponent(term)}`}>
                {term}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {suggested.length ? (
        <div className="zhc-context-note">
          <Icon name="file" size={15} />
          <span>
            Because you were just using <strong>{contextCategoryRow?.name}</strong>, these may help:
          </span>
          {suggested.map((article) => (
            <Link key={article.slug} href={articleHref(article)}>
              {article.title}
            </Link>
          ))}
        </div>
      ) : null}

      <section className="zhc-section" aria-labelledby="zhc-categories">
        <div className="zhc-section-head">
          <div>
            <h2 id="zhc-categories">Browse by category</h2>
            <p>Twelve shelves, each written against the shipped product.</p>
          </div>

        </div>
        <ul className="zhc-cats">
          {categories.map((category) => (
            <li key={category.slug}>
              <Link className="zhc-cat" href={`/help/${category.slug}`}>
                <span className="zhc-cat-icon" aria-hidden="true">
                  <Icon name={category.icon} size={21} />
                </span>
                <span>
                  <h3>{category.name}</h3>
                  <p>{category.description}</p>
                  <span className="zhc-cat-count">
                    {category.articleCount} {category.articleCount === 1 ? "article" : "articles"}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="zhc-split zhc-section">
        <section className="zhc-panel" aria-labelledby="zhc-popular">
          <h2 id="zhc-popular">Popular help articles</h2>
          <p>The questions we answer most.</p>
          <ul className="zhc-list">
            {featured.map((article) => (
              <ArticleRow key={article.slug} article={article} />
            ))}
          </ul>
        </section>
        <section className="zhc-panel" aria-labelledby="zhc-recent">
          <h2 id="zhc-recent">Recently updated</h2>
          <p>Fresh answers, kept in step with the product.</p>
          <ul className="zhc-list">
            {recent.map((article) => (
              <ArticleRow key={article.slug} article={article} />
            ))}
          </ul>
        </section>
      </div>

      {gettingStarted.length ? (
        <section className="zhc-section" aria-labelledby="zhc-getting-started">
          <div className="zhc-section-head">
            <div>
              <h2 id="zhc-getting-started">Getting started</h2>
              <p>From a new account to a booking link you can share.</p>
            </div>
            <Link className="zhc-section-link" href="/help/getting-started">
              More getting started
            </Link>
          </div>
          <ol className="zhc-steps">
            {gettingStarted.map((article, index) => (
              <li className="zhc-step" key={article.slug}>
                <span className="zhc-step-num" aria-hidden="true">
                  {index + 1}
                </span>
                <h3>{article.title}</h3>
                <p>{article.description}</p>
                <Link className="zhc-step-link" href={articleHref(article)}>
                  Read the guide
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {offers.length ? (
        <section className="zhc-section" aria-labelledby="zhc-plans">
          <div className="zhc-section-head">
            <div>
              <h2 id="zhc-plans">Plans at a glance</h2>
              <p>Read from the same live catalog as checkout. Billing articles explain the rest.</p>
            </div>
            <Link className="zhc-section-link" href="/pricing">
              Compare plans
            </Link>
          </div>
          <div className="zhc-plans">
            {offers.map((offer) => (
              <div className="zhc-plan" key={offer.id}>
                <h3>{offer.name}</h3>
                <p>
                  <strong>{formatUsdCents(offer.monthly)}</strong> per month
                </p>
                <p>
                  {formatUsdCents(offer.annual)} per year
                  {offer.seats ? ` · ${offer.seats} members included` : ""}
                </p>
              </div>
            ))}
          </div>
          {previewOnly ? (
            <p className="zhc-aside-hint">
              Plan details are shown for preview. Paid enrollment opens when the catalog is live; your billing page is
              always authoritative for your own account.
            </p>
          ) : null}
        </section>
      ) : null}

      {announcements.length ? (
        <section className="zhc-section" aria-labelledby="zhc-announcements">
          <div className="zhc-section-head">
            <div>
              <h2 id="zhc-announcements">Product announcements</h2>
              <p>What changed recently, and what it means for your workspace.</p>
            </div>
          </div>
          <div className="zhc-announce">
            {announcements.map((article) => (
              <Link className="zhc-announce-card" key={article.slug} href={articleHref(article)}>
                <time dateTime={article.updatedAt}>{formatUpdated(article.updatedAt)}</time>
                <h3>{article.title}</h3>
                <p>{article.description}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {faqs.length ? (
        <section className="zhc-section" aria-labelledby="zhc-faq">
          <div className="zhc-section-head">
            <div>
              <h2 id="zhc-faq">Frequently asked questions</h2>
              <p>Short answers to the questions that come up most.</p>
            </div>
          </div>
          <div className="zhc-faq">
            {faqs.map((article) => (
              <details key={article.slug}>
                <summary>{article.title}</summary>
                <MarkdownView markdown={article.body || article.description} />
              </details>
            ))}
          </div>
        </section>
      ) : null}

      <section className="zhc-contact" aria-labelledby="zhc-contact-title">
        <div>
          <h2 id="zhc-contact-title">Still need a person?</h2>
          <p>
            Send a support request with the page you were on attached, and we will reply in your workspace and by email.
            Every request gets a ticket number you can follow.
          </p>
        </div>
        <div className="zhc-contact-actions">
          <Link className="zhc-btn primary" href="/help/request">
            Contact support
          </Link>
          {signedIn ? (
            <Link className="zhc-btn" href="/app/support">
              Your requests
            </Link>
          ) : (
            <Link className="zhc-btn" href="/support">
              Chat with us
            </Link>
          )}
        </div>
      </section>
    </main>
      </div>
      <PublicSiteFooter />
    </>
  );
}
