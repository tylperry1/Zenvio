"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";
import { highlightSegments } from "@/lib/help/search.mjs";

type Suggestion = {
  slug: string;
  title: string;
  category?: string;
  categorySlug?: string;
  description?: string;
  excerpt?: string;
};

/**
 * Accessible combobox search. Suggestions come from /api/help/search, which
 * only ever ranks published articles. Submitting still works without JS because
 * the form is a plain GET to the search page.
 */
export function HelpSearch({
  defaultValue = "",
  placeholder = "Search for an answer — booking, billing, calendar…",
  category = "",
  autoFocus = false,
  variant = "hero",
}: {
  defaultValue?: string;
  placeholder?: string;
  category?: string;
  autoFocus?: boolean;
  variant?: "hero" | "inline";
}) {
  const router = useRouter();
  const listId = useId();
  const [value, setValue] = useState(defaultValue);
  // Suggestions are a typing aid. On a prefilled results page the popup would
  // cover the very results the reader came for, so it stays closed until typing.
  const [typed, setTyped] = useState(false);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [terms, setTerms] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!typed) return;
    const query = value.trim();
    if (query.length < 2) {
      setItems([]);
      setOpen(false);
      setSearched(false);
      setTerms([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const params = new URLSearchParams({ q: query, limit: "6", suggest: "1" });
        if (category) params.set("category", category);
        const response = await fetch(`/api/help/search?${params}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setItems([]);
          setSearched(true);
          setTerms([]);
          return;
        }
        setItems(Array.isArray(data.results) ? data.results : []);
        setTerms(Array.isArray(data.terms) ? data.terms : []);
        setSearched(true);
        setOpen(true);
        setActive(-1);
      } catch {
        /* aborted or offline: the submit button still works */
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }, 220);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [value, category, typed]);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (box.current && !box.current.contains(event.target as Node)) {
        setOpen(false);
        setActive(-1);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  function go(slug: string, categorySlug?: string) {
    const target = categorySlug ? `/help/${categorySlug}/${slug}` : `/help/search?q=${encodeURIComponent(value)}`;
    setOpen(false);
    router.push(target);
  }

  function submit() {
    const query = value.trim();
    if (!query) return;
    setOpen(false);
    router.push(`/help/search?q=${encodeURIComponent(query)}${category ? `&category=${encodeURIComponent(category)}` : ""}`);
  }

  return (
    <div className={`zhc-search ${variant === "inline" ? "zhc-search-inline" : ""}`} ref={box}>
      <form
        className="zhc-search-form"
        role="search"
        action="/help/search"
        method="get"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor={`${listId}-input`} className="zhc-sr-only">
          Search the Zenvio Help Center
        </label>
        <input
          id={`${listId}-input`}
          className="zhc-search-input"
          name="q"
          type="search"
          autoComplete="off"
          autoFocus={autoFocus}
          maxLength={120}
          placeholder={placeholder}
          value={value}
          role="combobox"
          aria-expanded={open && (items.length > 0 || searched)}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-opt-${active}` : undefined}
          aria-describedby={`${listId}-status`}
          onChange={(event) => {
            setTyped(true);
            setValue(event.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (typed && (items.length || searched)) setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              setActive((current) => Math.min(current + 1, items.length - 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((current) => Math.max(current - 1, -1));
            } else if (event.key === "Enter" && active >= 0 && items[active]) {
              event.preventDefault();
              go(items[active].slug, items[active].categorySlug);
            } else if (event.key === "Escape") {
              setOpen(false);
              setActive(-1);
            }
          }}
        />
        {category ? <input type="hidden" name="category" value={category} /> : null}
        <button className="zhc-search-submit" type="submit">
          <Icon name="search" size={16} />
          Search
        </button>
        <p id={`${listId}-status`} className="zhc-sr-only" aria-live="polite">
          {busy ? "Searching…" : searched ? `${items.length} suggestions available` : ""}
        </p>
      </form>

      {open && (searched || items.length > 0) ? (
        <ul className="zhc-search-pop" id={listId} role="listbox" aria-label="Article suggestions">
          {busy && !items.length ? <li className="zhc-search-status">Searching…</li> : null}
          {items.map((item, index) => (
            <li key={`${item.slug}-${index}`} role="presentation">
              <button
                type="button"
                id={`${listId}-opt-${index}`}
                role="option"
                aria-selected={index === active}
                className="zhc-search-opt"
                onMouseEnter={() => setActive(index)}
                onClick={() => go(item.slug, item.categorySlug)}
              >
                <b>
                  {highlightSegments(item.title, terms).map((segment, segmentIndex) => (
                    <span key={segmentIndex} className={segment.match ? "zhc-mark" : undefined}>
                      {segment.text}
                    </span>
                  ))}
                </b>
                {item.category ? <span className="zhc-search-cat">{item.category}</span> : null}
                {item.excerpt || item.description ? (
                  <small>
                    {highlightSegments(item.excerpt || item.description || "", terms).map((segment, segmentIndex) => (
                      <span key={segmentIndex} className={segment.match ? "zhc-mark" : undefined}>
                        {segment.text}
                      </span>
                    ))}
                  </small>
                ) : null}
              </button>
            </li>
          ))}
          {searched && !busy && !items.length ? (
            <li className="zhc-search-empty">
              No article matches “{value.trim()}”.{" "}
              <a href={`/help/search?q=${encodeURIComponent(value.trim())}`}>See results and contact options</a>.
            </li>
          ) : null}
          {items.length ? (
            <li role="presentation">
              <button type="button" className="zhc-search-opt" onClick={submit}>
                <b>See all results for “{value.trim()}”</b>
                <span className="zhc-search-cat">All</span>
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
