"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { SectionTabs } from "./section-tabs";

/** Page-level Growth tabs (sidebar submenu removed). */
const links = [
  ["Overview", "/app/growth/overview"],
  ["Campaigns", "/app/marketing"],
  ["Reviews", "/app/marketing?tab=reviews"],
  ["Leads & Contacts", "/app/clients"],
  ["Automations", "/app/automation"],
  ["Analytics", "/app/marketing?tab=sources"],
  ["Digital Identity", "/app/identity"],
  ["Offers & Classes", "/app/growth"],
] as const;

export function GrowthNavigation() {
  const path = usePathname();
  const params = useSearchParams();
  const active = links.find(([name, href]) => {
    const [pathname, query] = href.split("?");
    const tab = new URLSearchParams(query).get("tab");
    const section = new URLSearchParams(query).get("section");
    return pathname === "/app/identity"
      ? path === "/app/identity" || path.startsWith("/app/identity/")
      : path === pathname &&
          (pathname === "/app/business-profile"
            ? (params.get("section") || "overview") === (section || "overview")
            : pathname !== "/app/marketing" ||
              (params.get("tab") || "share") === (tab || "share") ||
              (name === "Campaigns" && !params.get("tab")));
  });
  return (
    <SectionTabs
      className="growth-navigation"
      label="Growth sections"
      current={active?.[1] ?? links[0][1]}
      items={links.map(([label, href]) => ({ id: href, label, href }))}
    />
  );
}
