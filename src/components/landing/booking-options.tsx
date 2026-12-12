"use client";
import { useState } from "react";
import { Icon } from "@/components/icons";

const options = [
  { name: "Consultation", meta: "30 min · Video · Intake form", count: "18 bookings", on: true },
  { name: "Project discussion", meta: "45 min · Office · Buffer 10", count: "9 bookings", on: true },
  { name: "Follow-up", meta: "20 min · Phone", count: "5 bookings", on: true },
];

/**
 * Booking configuration illustration with one real interaction: copying the
 * example link. The link is sample text, never a live business address.
 */
export function BookingOptions() {
  const [copied, setCopied] = useState(false);
  const example = "gozenvio.com/jamie";

  async function copy() {
    try {
      await navigator.clipboard.writeText(example);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="lp-window">
      <header className="lp-window-head">
        <div>
          <span className="lp-eyebrow">Event types</span>
          <h3>Published booking options</h3>
          <p>Jamie Davis · Independent consultant</p>
        </div>
        <span className="lp-live-pill">
          <i aria-hidden="true" /> Live
        </span>
      </header>

      <ul className="lp-option-list">
        {options.map((option) => (
          <li key={option.name}>
            <span className="lp-option-icon" aria-hidden="true">
              <Icon name="calendar" size={16} />
            </span>
            <div className="lp-option-copy">
              <strong>{option.name}</strong>
              <span>{option.meta}</span>
            </div>
            <span className="lp-option-count">{option.count}</span>
            <span className={`lp-switch${option.on ? " is-on" : ""}`} aria-hidden="true">
              <i />
            </span>
          </li>
        ))}
      </ul>

      <footer className="lp-window-foot">
        <span className="lp-link-field">
          <Icon name="link" size={13} />
          {example}
          <button type="button" className="lp-copy" onClick={copy}>
            {copied ? "Copied" : "Copy"}
          </button>
        </span>
        <span className="lp-caption">Example link · not a live booking page</span>
      </footer>
      <p className="lp-sr-status" role="status">
        {copied ? "Example booking link copied" : ""}
      </p>
    </div>
  );
}
