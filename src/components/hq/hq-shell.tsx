"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon, Logo } from "../icons";

const navGroups = [
  {
    label: "Command",
    items: [
      { href: "/hq", label: "Command Center", icon: "home" },
      { href: "/hq/briefing", label: "CEO Briefing", icon: "file" },
      { href: "/hq/objectives", label: "Objectives", icon: "layers" },
    ],
  },
  {
    label: "Leadership",
    items: [
      { href: "/hq/office", label: "Virtual Office", icon: "grid" },
      { href: "/hq/departments", label: "Directors", icon: "users" },
      { href: "/hq/communications", label: "Communications", icon: "message" },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/hq/projects", label: "Projects", icon: "layers" },
      { href: "/hq/tasks", label: "Tasks & Execution", icon: "check" },
      { href: "/hq/sales", label: "Sales & Customers", icon: "users" },
      { href: "/hq/support", label: "Support Center", icon: "message" },
    ],
  },
  {
    label: "Company",
    items: [
      { href: "/hq/product", label: "Product & Technology", icon: "grid" },
      { href: "/hq/finance", label: "Finance Center", icon: "card" },
      { href: "/hq/legal", label: "Legal & Compliance", icon: "shield" },
      { href: "/hq/knowledge", label: "Company Knowledge", icon: "file" },
      { href: "/hq/performance", label: "Performance", icon: "spark" },
    ],
  },
  {
    label: "Governance",
    items: [
      { href: "/hq/decisions", label: "Decisions & Approvals", icon: "check" },
      { href: "/hq/risks", label: "Risk Register", icon: "shield" },
      { href: "/hq/audit", label: "Audit History", icon: "file" },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/hq/settings", label: "Settings", icon: "settings" },
      { href: "/hq/providers", label: "AI Providers & Usage", icon: "sparkles" },
      { href: "/hq/permissions", label: "Permissions", icon: "users" },
      { href: "/hq/health", label: "System Health", icon: "activity" },
    ],
  },
] as const;

export function HqShell({ ceoName }: { ceoName: string }) {
  const pathname = usePathname() || "/hq";
  const [open, setOpen] = useState(false);

  const active = (href: string) =>
    href === "/hq" ? pathname === "/hq" : pathname.startsWith(href);

  const links = navGroups.map((group) => (
    <div className="hq-nav-group" key={group.label}>
      <p className="hq-nav-group-label">{group.label}</p>
      {group.items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={`hq-nav-link ${active(item.href) ? "active" : ""}`}
          aria-current={active(item.href) ? "page" : undefined}
          onClick={() => setOpen(false)}
        >
          <Icon name={item.icon} size={17} />
          <span>{item.label}</span>
        </Link>
      ))}
    </div>
  ));

  return (
    <>
      <aside className={`hq-sidebar ${open ? "open" : ""}`}>
        <div className="hq-brand">
          <Link href="/hq" className="hq-brand-mark" aria-label="Zenvio HQ home">
            <Logo compact />
          </Link>
          <div>
            <b>Zenvio HQ</b>
            <span>Internal headquarters</span>
          </div>
        </div>
        <nav aria-label="HQ navigation">{links}</nav>
        <div className="hq-sidebar-foot">
          <p className="hq-signed-in">
            <span>Signed in as CEO</span>
            <b>{ceoName}</b>
          </p>
          <div className="hq-sidebar-links">
            <Link href="/admin">Admin console</Link>
            <Link href="/app">Zenvio app</Link>
          </div>
        </div>
      </aside>
      <header className="hq-mobile-bar">
        <div className="hq-brand">
          <Link href="/hq" className="hq-brand-mark" aria-label="Zenvio HQ home">
            <Logo compact />
          </Link>
          <div>
            <b>Zenvio HQ</b>
            <span>Internal headquarters</span>
          </div>
        </div>
        <button
          type="button"
          className="hq-menu-button"
          aria-expanded={open}
          aria-label={open ? "Close navigation" : "Open navigation"}
          onClick={() => setOpen((value) => !value)}
        >
          <Icon name={open ? "close" : "menu"} size={18} />
        </button>
      </header>
      {open && (
        <button
          type="button"
          className="hq-nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      )}
    </>
  );
}
