import Link from "next/link";
import { Logo } from "@/components/icons";

export const metadata = {
  title: "Accessibility",
  description: "How Zenvio approaches accessibility, what we have tested, what we know is still incomplete, and how to tell us about a barrier.",
};

/**
 * Accessibility statement. Deliberately does not claim WCAG conformance: the
 * audit records what was actually tested, and the gaps below are the ones we
 * can substantiate from the repository and the automated scan.
 */
export default function Page() {
  return (
    <main className="legal-page">
      <Link href="/" aria-label="Zenvio home">
        <Logo />
      </Link>
      <p className="legal-kicker">
        <Link href="/legal">Legal center</Link>
      </p>
      <h1>Accessibility</h1>
      <p className="legal-meta">Statement version 1.0 · Last reviewed December 6, 2026</p>
      <p className="legal-summary">
        Zenvio is used by working businesses and by the people who book with them. We want the product to work with a
        keyboard, a screen reader, a magnifier and a phone, not only a mouse on a large screen.
      </p>

      <h2 id="target">Our target</h2>
      <p>
        We are working toward <b>WCAG 2.2 Level AA</b> as an engineering target across the marketing site, sign-up and
        sign-in, booking pages, Smart Cards, the workspace and the Master Admin console. That is a target, not a
        certification: this statement does not claim conformance, and we do not use an accessibility overlay to stand in
        for fixing the underlying markup.
      </p>

      <h2 id="measures">What we do</h2>
      <ul>
        <li>Semantic HTML with one main landmark and a logical heading order on public and legal pages.</li>
        <li>Visible focus styles and keyboard-operable controls, including the analytics consent notice and its buttons.</li>
        <li>Form fields with associated labels and inline error text that is announced with <code>role=&quot;alert&quot;</code>.</li>
        <li>Dialogs built on the shared modal component with labelled titles and focus handling.</li>
        <li>Reduced-motion support for animated surfaces, and layouts that reflow at browser zoom.</li>
        <li>Charts and reports that pair colour with text labels so a value is not conveyed by colour alone.</li>
        <li>Automated accessibility scanning of public pages in the release check, plus manual keyboard checks on changed surfaces.</li>
      </ul>

      <h2 id="known">Known limitations</h2>
      <p>
        These are the gaps we can substantiate today. They are tracked in the Compliance Center with an owner and a
        status; they are not presented as resolved.
      </p>
      <ul>
        <li>
          The Master Admin console and the analytics dashboards have had less manual screen-reader testing than the public
          site, because those surfaces need an authenticated session and production-shaped data.
        </li>
        <li>
          Some data tables scroll horizontally on narrow screens. The content remains reachable, but reading order with a
          screen reader on a phone is not ideal.
        </li>
        <li>
          The interactive demo stores sample data locally and is a demonstration, not a full product surface; parts of it
          are less complete than the workspace.
        </li>
        <li>
          Installed-app (PWA) icon variations are decorative only and never replace the Zenvio mark, but platform icon
          caching means an installed app may show an earlier icon for a day or until it is re-added.
        </li>
      </ul>

      <h2 id="feedback">Tell us about a barrier</h2>
      <p>
        If something is hard to use with assistive technology, email{" "}
        <a href="mailto:hello@gozenvio.com?subject=Accessibility%20feedback">hello@gozenvio.com</a> with the page, what you
        were trying to do, and the browser or assistive technology you use. We record accessibility reports, reply with
        what we can fix and when, and do not require you to have an account to report a problem.
      </p>
      <p>
        Business customers can also use the <Link href="/privacy-request">privacy request form</Link> for anything that
        involves personal information rather than a usability barrier.
      </p>

      <h2 id="status">Status and review</h2>
      <p>
        This statement is reviewed with each accessibility audit. Findings, severities, fixes and evidence live in the
        Compliance Center, restricted to the platform owner. We publish changes here rather than quietly editing the
        claim.
      </p>
      <Link href="/">← Back to Zenvio</Link>
    </main>
  );
}
