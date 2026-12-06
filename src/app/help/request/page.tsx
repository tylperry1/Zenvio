import Link from "next/link";
import type { Metadata } from "next";
import { HelpRequestForm } from "@/components/help/help-request-form";
import { PublicSiteFooter } from "@/components/public-site-footer";
import { PublicSiteHeader } from "@/components/public-site-header";
import { safeSourcePath, helpCategoryForPath } from "@/lib/help/context";
import { themeSessionActive } from "@/lib/theme-session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Contact Zenvio support",
  description: "Send a support request to the Zenvio team and follow it in your workspace.",
  robots: { index: false, follow: true },
  alternates: { canonical: "https://gozenvio.com/help/request" },
};

/** Map a Help Center category to the ticket category staff triage with. */
const TICKET_CATEGORY: Record<string, string> = {
  "billing-subscriptions": "billing",
  "scheduling-availability": "bookings",
  "booking-pages": "bookings",
  "contacts-crm": "account",
  "smart-cards": "account",
  "teams-collaboration": "account",
  "notifications-messaging": "technical",
  "privacy-security": "account",
  "account-profile": "account",
  integrations: "technical",
  troubleshooting: "technical",
  "getting-started": "other",
};

export default async function HelpRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; subject?: string; category?: string }>;
}) {
  const params = await searchParams;
  const signedIn = await themeSessionActive();
  const page = safeSourcePath(params.page);
  const requestedCategory = typeof params.category === "string" ? params.category.slice(0, 80) : "";
  const category = requestedCategory || TICKET_CATEGORY[helpCategoryForPath(page)] || "";
  const subject = typeof params.subject === "string" ? params.subject.slice(0, 150) : "";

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
        <span aria-current="page">Contact support</span>
      </nav>

      <header className="zhc-page-head">
        <p className="zhc-eyebrow" style={{ color: "var(--zhc-brand)" }}>
          Support request
        </p>
        <h1>Tell us what you need</h1>
        <p>
          Every request gets a ticket number, a status and a conversation you can follow. We reply in your support inbox
          and by email — no need to chase us in a second channel.
        </p>
      </header>

      <div className="zhc-form-layout">
        <HelpRequestForm
          signedIn={signedIn}
          defaultPage={page}
          defaultCategory={category}
          defaultSubject={subject}
        />
        <aside className="zhc-form-aside" aria-label="Before you send">
          <h2>Send us the useful details</h2>
          <ul>
            <li>What you expected to happen.</li>
            <li>What happened instead, including the exact message.</li>
            <li>The page or feature you were using.</li>
            <li>When it started and whether it repeats.</li>
          </ul>
          <h2 style={{ marginTop: 18 }}>Leave these out</h2>
          <ul>
            <li>Passwords or one-time codes.</li>
            <li>Full card or bank numbers.</li>
            <li>Document signing or appointment management links.</li>
            <li>Another person&apos;s private information.</li>
          </ul>
          <p>
            Looking for a quick answer instead? Search the Help Center, or{" "}
            <Link href="/support">chat with us without an account</Link>.
          </p>
        </aside>
      </div>
    </main>
      </div>
      <PublicSiteFooter />
    </>
  );
}
