import Link from "next/link";
import { platformSocialLinks } from "@/lib/platform-social";
import { Logo } from "./icons";
import { PlatformSocialLinks } from "./platform-social-links";

const landingColumns = [
  {
    title: "Features",
    links: [
      { href: "/#scheduling", label: "Scheduling" },
      { href: "/features", label: "Client records" },
      { href: "/#documents", label: "Documents" },
      { href: "/features", label: "Payments" },
      { href: "/#smart-cards", label: "Smart cards" },
    ],
  },
  {
    title: "Pricing",
    links: [
      { href: "/pricing", label: "Free" },
      { href: "/pricing", label: "Starter" },
      { href: "/pricing", label: "Professional" },
      { href: "/pricing", label: "Team" },
      { href: "/#addons", label: "Add-ons" },
    ],
  },
  {
    title: "Demo",
    links: [
      { href: "/demo", label: "Explore demo" },
      { href: "/demo?view=bookings", label: "Booking example" },
      { href: "/demo?view=settings", label: "Business profile" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
      { href: "/legal", label: "Security" },
      { href: "/accessibility", label: "Accessibility" },
    ],
  },
];

export async function PublicSiteFooter({ variant = "default" }: { variant?: "default" | "landing" }) {
  if (variant === "landing") {
    return (
      <footer className="zv-site-footer lp-footer">
        <div className="lp-footer-inner">
          <div className="lp-footer-brand">
            <Link href="/" aria-label="Zenvio home" className="zv-site-logo">
              <Logo />
              <Logo light />
            </Link>
            <p>Good things, on the calendar.</p>
          </div>
          <div className="lp-footer-columns">
            {landingColumns.map((column) => (
              <nav key={column.title} aria-labelledby={`lp-footer-${column.title}`}>
                <h2 id={`lp-footer-${column.title}`}>{column.title}</h2>
                <ul>
                  {column.links.map((link) => (
                    <li key={`${column.title}-${link.label}`}>
                      <Link href={link.href}>{link.label}</Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
        <div className="lp-footer-bottom">
          <span>© 2026 Zenvio. All rights reserved.</span>
          <div>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/cookies">Cookies</Link>
            <Link href="/accessibility">Accessibility</Link>
          </div>
        </div>
      </footer>
    );
  }
  const socialLinks = await platformSocialLinks();
  return (
    <footer className="zv-site-footer">
      <div className="zv-site-footer-inner">
        <div className="zv-site-footer-brand">
          <Link href="/" aria-label="Zenvio home" className="zv-site-logo">
            <Logo />
            <Logo light />
          </Link>
          <p>Good things, on the calendar.</p>
          <PlatformSocialLinks links={socialLinks} className="mk-social" />
        </div>
        <nav aria-label="Footer">
          <Link href="/features">Features</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/demo">Demo</Link>
          <Link href="/help">Help</Link>
          <Link href="/about">About</Link>
          <Link href="/contact">Contact</Link>
          <Link href="/sign-in">Sign in</Link>
          <Link href="/legal">Legal</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/cookies">Cookies</Link>
          <Link href="/subprocessors">Subprocessors</Link>
          <Link href="/privacy-choices">Privacy choices</Link>
          <Link href="/accessibility">Accessibility</Link>
        </nav>
        <span>© {new Date().getFullYear()} Zenvio</span>
      </div>
    </footer>
  );
}
