"use client";
import { usePathname } from "next/navigation";
import { SectionTabs } from "./section-tabs";

/** Digital Identity Management Center — one place for profiles, cards, NFC, QR, contacts, analytics. */
const links = [
  ["My Profiles", "/app/identity"],
  ["Smart Cards", "/app/identity/cards"],
  ["NFC Studio", "/app/identity/nfc"],
  ["QR Codes", "/app/identity/qr"],
  ["Contact Exchange", "/app/identity/contacts"],
  ["Analytics", "/app/identity/analytics"],
  ["Design & Branding", "/app/identity/design"],
] as const;

export function DigitalIdentityNavigation() {
  const path = usePathname();
  const activeHref =
    links.find(([, href]) =>
      href === "/app/identity"
        ? path === "/app/identity" || path === "/app/identity/"
        : path === href || path.startsWith(`${href}/`),
    )?.[1] ?? "/app/identity";
  return (
    <SectionTabs
      className="di-navigation"
      label="Digital Identity sections"
      current={activeHref}
      items={links.map(([label, href]) => ({ id: href, label, href }))}
    />
  );
}
