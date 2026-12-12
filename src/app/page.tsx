import type { Metadata } from "next";
import { launchControls, publicRegistrationOpen } from "@/lib/launch-controls";
import { PublicSiteHeader } from "@/components/public-site-header";
import { PublicSiteFooter } from "@/components/public-site-footer";
import { PricingPlans } from "@/components/landing/pricing-plans";
import { FaqAccordion } from "@/components/landing/faq-accordion";
import { HeroCalendar } from "@/components/landing/hero-calendar";
import { BookingOptions } from "@/components/landing/booking-options";
import { QrShare } from "@/components/landing/qr-share";
import { appOrigin } from "@/lib/lifecycle";
import Link from "next/link";
import { Icon, Logo } from "@/components/icons";
import { PLANS } from "@/lib/pricing-catalog.mjs";
import QRCode from "qrcode";
import "./landing.css";

const strip = [
  ["calendar", "Scheduling", "Branded booking pages with your hours, buffers and intake questions."],
  ["users", "Client records", "History, notes and files on one record for every client."],
  ["message", "Inbox", "Messages, reminders and follow-ups beside the appointment."],
  ["file", "Documents", "Templates, envelopes and signatures with an audit trail."],
  ["card", "Payments", "Take payment for appointments and keep the receipt on the record."],
  ["nfc", "Smart cards", "A digital profile shared by link, QR code or NFC tap."],
] as const;

const smartFeatures = [
  ["qr", "QR codes that open your profile instantly."],
  ["nfc", "NFC tap to share in person."],
  ["contact", "Digital profile with services and links."],
  ["calendar", "Online booking built in."],
  ["share", "Easy sharing — anywhere, in seconds."],
] as const;

// Zenvio is open, so the account call to action is the real registration flow.
// If registration is ever paused, the fallback is the demo, never a waitlist.
function joinDestination(controls: Awaited<ReturnType<typeof launchControls>>) {
  if (publicRegistrationOpen(controls)) {
    return { href: "/sign-up", label: "Create account" };
  }
  return { href: "/demo", label: "Explore demo" };
}

export const metadata: Metadata = {
  title: "Zenvio — Good things, on the calendar.",
  description:
    "Zenvio connects scheduling, client records, messaging, e-signature and payments — so your business runs on one system instead of six.",
  alternates: { canonical: "https://gozenvio.com" },
  openGraph: {
    type: "website",
    url: "https://gozenvio.com",
    siteName: "Zenvio",
    title: "Zenvio — Good things, on the calendar.",
    description:
      "One workspace for scheduling, client records, messaging, e-signature and payments.",
    images: [{ url: "/brand/og-share.png", width: 1200, height: 630, alt: "Zenvio" }],
  },
};

export const dynamic = "force-dynamic";

export default async function Home() {
  const qrTarget = `${appOrigin()}/demo`;
  const [controls, qr] = await Promise.all([
    launchControls(),
    QRCode.toString(qrTarget, {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: "H",
      color: { dark: "#0F1226", light: "#FFFFFF" },
    }),
  ]);
  const join = joinDestination(controls);
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Zenvio",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web browser",
    description:
      "Scheduling, client records, messaging, e-signature and payments in one workspace.",
    url: "https://gozenvio.com",
    publisher: { "@type": "Organization", name: "Zenvio", url: "https://gozenvio.com" },
    offers: PLANS.filter((plan) => !("custom" in plan && plan.custom)).map((plan) => ({
      "@type": "Offer",
      name: plan.name,
      price: ((plan.monthly ?? 0) / 100).toFixed(2),
      priceCurrency: "USD",
    })),
  };

  return (
    <div className="zv-landing">
      <a className="lp-skip" href="#main-content">
        Skip to content
      </a>

      <div className="lp-announce">
        <p>
          Zenvio is open for new workspaces.{" "}
          <Link href="/sign-in">Member sign in</Link>
        </p>
      </div>

      <PublicSiteHeader />

      <main id="main-content">
        {/* Hero */}
        <section className="lp-hero">
          <div className="lp-container lp-hero-grid">
            <div className="lp-hero-copy">
              <p className="lp-eyebrow">
                <span className="lp-dot" aria-hidden="true" />
                Client operations platform
              </p>
              <h1>
                One workspace.
                <br />
                Every client, booking,
                <br />
                and signature.
              </h1>
              <p className="lp-hero-lede">
                Zenvio connects scheduling, client records, messaging, e-signature, and payments — so your
                business runs on one system instead of six.
              </p>
              <div className="lp-hero-actions">
                <Link href={join.href} className="lp-button">
                  {join.label} <Icon name="arrow" size={16} />
                </Link>
                <Link href="/demo" className="lp-text-link">
                  Explore the demo <Icon name="arrow" size={15} />
                </Link>
              </div>
              <p className="lp-hero-note">
                <span>Interactive demo</span>
                <span aria-hidden="true">•</span>
                <span>Sample workspace</span>
                <span aria-hidden="true">•</span>
                <span>No install</span>
              </p>
              <a
                className="lp-product-hunt"
                href="https://www.producthunt.com/products/zenvio?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-zenvio"
                target="_blank"
                rel="noopener noreferrer"
              >
                <img
                  alt="Zenvio on Product Hunt"
                  width={200}
                  height={43}
                  decoding="async"
                  loading="lazy"
                  src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1319023&theme=light&t=1794875424271"
                />
              </a>
            </div>
            <div className="lp-hero-visual-wrap">
              <HeroCalendar />
            </div>
          </div>
        </section>

        {/* Feature strip */}
        <section className="lp-strip-section" id="features" aria-label="What Zenvio includes">
          <div className="lp-container">
            <ul className="lp-strip">
              {strip.map(([icon, title, copy]) => (
                <li key={title}>
                  <span className="lp-strip-icon" aria-hidden="true">
                    <Icon name={icon} size={18} />
                  </span>
                  <strong>{title}</strong>
                  <span>{copy}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 01 Scheduling */}
        <section className="lp-section" id="scheduling">
          <div className="lp-container lp-feature">
            <div className="lp-feature-copy">
              <p className="lp-eyebrow">
                <span>01</span> — Scheduling
              </p>
              <h2>A simpler way to run and grow your business.</h2>
              <p>
                Publish the times you actually have, and let clients book them. Every booking lands on the
                calendar and on the client record at the same moment.
              </p>
              <ul className="lp-checklist">
                <li>
                  <Icon name="check" size={16} />
                  Branded booking pages that feel fully yours.
                </li>
                <li>
                  <Icon name="check" size={16} />
                  Client information in one record — history, notes and files together.
                </li>
                <li>
                  <Icon name="check" size={16} />
                  Reminders that run on their own, before and after each booking.
                </li>
              </ul>
              <Link href="/demo" className="lp-inline-link">
                See scheduling in action <Icon name="arrow" size={15} />
              </Link>
            </div>
            <div className="lp-feature-visual">
              <BookingOptions />
            </div>
          </div>
        </section>

        {/* 02 Documents */}
        <section className="lp-section lp-section-tint" id="documents">
          <div className="lp-container lp-feature lp-feature-reverse">
            <div className="lp-feature-visual">
              <article className="lp-doc-card" aria-label="Sample envelope status, not a legal record">
                <header>
                  <span className="lp-doc-icon" aria-hidden="true">
                    <Icon name="file" size={17} />
                  </span>
                  <div>
                    <strong>Project agreement.pdf</strong>
                    <span>4 pages · 2 participants</span>
                  </div>
                  <span className="lp-status is-waiting">Awaiting signature</span>
                </header>
                <ul className="lp-doc-people">
                  <li className="is-done">
                    <span className="lp-avatar" aria-hidden="true">
                      AM
                    </span>
                    <div>
                      <strong>Alex Morgan</strong>
                      <span>Signed · 14:19</span>
                    </div>
                    <Icon name="check" size={15} />
                  </li>
                  <li>
                    <span className="lp-avatar" aria-hidden="true">
                      JD
                    </span>
                    <div>
                      <strong>Jamie Davis</strong>
                      <span>Waiting</span>
                    </div>
                    <Icon name="clock" size={15} />
                  </li>
                </ul>
                <footer>
                  <p className="lp-eyebrow">Audit trail</p>
                  <ol>
                    <li>
                      <time>14:02</time> Envelope sent
                    </li>
                    <li>
                      <time>14:19</time> Alex Morgan signed
                    </li>
                  </ol>
                </footer>
                <p className="lp-caption">Sample document · not a signed agreement</p>
              </article>
            </div>
            <div className="lp-feature-copy">
              <p className="lp-eyebrow">
                <span>02</span> — Documents
              </p>
              <h2>Agreements signed without leaving the workspace.</h2>
              <p>
                Turn a finished conversation into signed paperwork. Send from a template, route the
                recipients, and keep the finished file on the client record.
              </p>
              <ul className="lp-checklist">
                <li>
                  <Icon name="check" size={16} />
                  Reusable templates for proposals, contracts and forms.
                </li>
                <li>
                  <Icon name="check" size={16} />
                  Sequential or parallel envelope options.
                </li>
                <li>
                  <Icon name="check" size={16} />
                  Secure links + audit trail.
                </li>
              </ul>
              <Link href="/demo" className="lp-inline-link">
                See documents in the demo <Icon name="arrow" size={15} />
              </Link>
            </div>
          </div>
        </section>

        {/* 03 Smart cards */}
        <section className="lp-smart" id="smart-cards">
          <div className="lp-container lp-smart-grid">
            <div className="lp-smart-copy">
              <p className="lp-eyebrow lp-eyebrow-light">
                <span>03</span> — Smart cards
              </p>
              <h2>One profile. Every connection.</h2>
              <p>
                Share your business with a tap or a scan. Your digital profile opens the same live record
                your clients already book from.
              </p>
              <ul className="lp-mini-features">
                {smartFeatures.map(([icon, copy]) => (
                  <li key={copy}>
                    <span aria-hidden="true">
                      <Icon name={icon} size={16} />
                    </span>
                    {copy}
                  </li>
                ))}
              </ul>
              <Link href="/features" className="lp-text-link lp-text-link-light">
                Explore smart cards <Icon name="arrow" size={15} />
              </Link>
            </div>

            <div className="lp-smart-stage">
              <article className="lp-profile-card" aria-label="Sample digital business profile">
                <div className="lp-profile-bar">
                  <Logo compact light />
                  <span>zenvio.me/jamie</span>
                </div>
                <div className="lp-profile-body">
                  <span className="lp-profile-avatar" aria-hidden="true">
                    JD
                  </span>
                  <strong>Jamie Davis</strong>
                  <span className="lp-profile-role">Independent consultant</span>
                  <p>Clear project planning and calm delivery for small teams.</p>
                  <span className="lp-profile-cta">
                    Book a consultation <Icon name="arrow" size={14} />
                  </span>
                  <div className="lp-profile-links" aria-hidden="true">
                    <span>
                      <Icon name="message" size={13} /> Message
                    </span>
                    <span>
                      <Icon name="link" size={13} /> Website
                    </span>
                    <span>
                      <Icon name="mail" size={13} /> Email
                    </span>
                  </div>
                </div>
                <p className="lp-caption">Sample profile · not a live page</p>
              </article>

              <article className="lp-qr-card" aria-label="Sample QR code linking to the Zenvio demo">
                <p className="lp-eyebrow">Scan to open</p>
                <div
                  className="lp-qr"
                  role="img"
                  aria-label={`QR code linking to the Zenvio demo at ${qrTarget}`}
                  dangerouslySetInnerHTML={{ __html: qr }}
                />
                <strong>Share your profile</strong>
                <span className="lp-caption">Opens the public Zenvio demo</span>
                <QrShare svg={qr} url={qrTarget} />
              </article>
            </div>
          </div>
        </section>

        {/* 04 Pricing */}
        <section className="lp-section lp-pricing-section" id="pricing">
          <div className="lp-container">
            <div className="lp-center-head">
              <p className="lp-eyebrow">
                <span>04</span> — Pricing
              </p>
              <h2>One operating system for your business.</h2>
              <p>
                Monthly or annual billing. Every paid plan includes scheduling, client records, messaging,
                e-signature and payments.
              </p>
            </div>
            <PricingPlans
              joinHref={join.href}
              joinLabel={join.label}
              signupOpen={publicRegistrationOpen(controls)}
            />
          </div>
        </section>

        {/* FAQ */}
        <section className="lp-section lp-faq" id="faq">
          <div className="lp-container lp-faq-grid">
            <div className="lp-faq-intro">
              <p className="lp-eyebrow">
                <span>05</span> — FAQ
              </p>
              <h2>Questions, answered.</h2>
              <p>Everything you need to know before getting started.</p>
              <Link href="/pricing" className="lp-inline-link">
                See full pricing <Icon name="arrow" size={15} />
              </Link>
            </div>
            <FaqAccordion />
          </div>
        </section>

        {/* Final CTA */}
        <section className="lp-section lp-cta-section">
          <div className="lp-container">
            <div className="lp-cta">
              <p className="lp-eyebrow lp-eyebrow-light">Get started</p>
              <h2>Start building a more connected business with Zenvio.</h2>
              <p>One workspace for the work that keeps your business moving.</p>
              <div className="lp-cta-actions">
                <Link href="/demo" className="lp-button is-ghost">
                  Explore demo
                </Link>
                <Link href={join.href} className="lp-button">
                  {join.label === "Create account" ? "Create account" : join.label}
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-legal" aria-label="Disclosures">
          <div className="lp-container">
          <p>
            Zenvio is software that helps businesses schedule, communicate and get agreements signed. It isn’t a
            party to the services, estimates, agreements or payments between a business and its clients, and it
            doesn’t provide legal, tax, licensing or financial advice. Businesses are responsible for their own
            licensing, pricing, contract terms and messaging consent. Payments are processed by Stripe under
            Stripe’s terms; processing fees are separate. Zenvio Assistant uses AI that can make mistakes; review
            every preview before you approve it. Product images and booking examples are illustrations using
            sample data. Plans, prices, allowances and offers are subject to the{" "}
            <Link href="/terms">Terms</Link>. Smart Cards support programmable NFC destinations; physical
            products and encoding are managed separately.
          </p>
          </div>
        </section>
      </main>

      <PublicSiteFooter variant="landing" />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
    </div>
  );
}
