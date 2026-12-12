"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";

export type SectionTab = { id: string; label: string; href: string };

/**
 * Shared internal section navigation ("Clear & Connected").
 *
 * Desktop: compact tab strip on a single rule, wrapping only when a section truly has
 * many siblings. Mobile: one horizontally scrollable row (never a multi-row block) with
 * the active tab scrolled into view and a thin scrollbar as the overflow affordance.
 */
export function SectionTabs({
  items,
  current,
  label,
  className = "",
}: {
  items: readonly SectionTab[];
  current: string;
  label: string;
  className?: string;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !active) return;
    const listBox = list.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    // Only scroll the strip, never the page.
    if (box.left < listBox.left || box.right > listBox.right) {
      list.scrollLeft += box.left - listBox.left - 12;
    }
  }, [current]);

  return (
    <nav className={`ds-section-tabs ${className}`.trim()} aria-label={label}>
      <ul ref={listRef}>
        {items.map((item) => {
          const active = item.id === current;
          return (
            <li key={item.id}>
              <Link href={item.href} aria-current={active ? "page" : undefined}>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
