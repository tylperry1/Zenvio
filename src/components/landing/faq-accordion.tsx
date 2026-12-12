"use client";
import { useState } from "react";

const items = [
  {
    q: "What’s included in each plan?",
    a: "Starter, Professional and Team all include scheduling, client records, messaging, reminders, PDF templates and electronic signing. Team adds shared schedules, roles and member management. The cards above list each plan’s contacts, bookings, storage, marketing email and e-signature allowances.",
  },
  {
    q: "How do monthly allowances work?",
    a: "Each plan includes a monthly allowance of marketing emails, AI credits, e-signature envelopes and private storage. Team shares one pool across its included members. Annual plans are billed once a year, but allowances still reset every month — they are never delivered as a full year at once.",
  },
  {
    q: "Can I change plans or add team members?",
    a: "Yes. Owners can review plan and billing-period changes from Plan & billing. Team includes three users, and each additional member costs $5.00 a month, or $48.00 a year when the plan is billed annually. Clients and document recipients never need a paid seat.",
  },
  {
    q: "Can I explore Zenvio first?",
    a: "Yes. The interactive demo runs in your browser with sample data, so you can try the calendar, client records, booking pages and documents before creating an account. Demo bookings are not real appointments.",
  },
];

export function FaqAccordion() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="lp-faq-list">
      {items.map((item, index) => {
        const expanded = open === index;
        return (
          <div className={`lp-faq-item${expanded ? " is-open" : ""}`} key={item.q}>
            <h3>
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={`lp-faq-panel-${index}`}
                id={`lp-faq-button-${index}`}
                onClick={() => setOpen(expanded ? null : index)}
              >
                <span>{item.q}</span>
                <span className="lp-faq-icon" aria-hidden="true" />
              </button>
            </h3>
            <div className="lp-faq-panel" id={`lp-faq-panel-${index}`} role="region" aria-labelledby={`lp-faq-button-${index}`} data-open={expanded}>
              <div>
                <p>{item.a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
