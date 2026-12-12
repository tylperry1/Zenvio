"use client";
import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { ADDONS, PLAN_ALLOWANCES, PLANS } from "@/lib/pricing-catalog.mjs";
import { money } from "@/lib/billing-types";

type PlanId = "free" | "starter" | "professional" | "business";

const allowance = PLAN_ALLOWANCES as unknown as Record<
  PlanId,
  Record<string, number | null>
>;

function seats(plan: PlanId) {
  return PLANS.find((entry) => entry.id === plan)?.seats ?? 1;
}

/** Whole dollars print without cents, like the published plan cards. */
function price(cents: number) {
  return cents % 100 === 0 ? `$${cents / 100}` : money(cents);
}

function count(value: number | null) {
  if (value == null) return "Unlimited";
  return value.toLocaleString("en-US");
}

function storage(bytes: number | null) {
  if (bytes == null) return "Unlimited";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${Number((mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1))} GB`;
  return `${Number(mb.toFixed(0))} MB`;
}

const CARDS: { id: PlanId; name: string; blurb: string; lines: string[] }[] = [
  {
    id: "free",
    name: "Free",
    blurb: "Get organized and take bookings online.",
    lines: [
      `${seats("free")} user`,
      `${count(allowance.free.contacts)} contacts`,
      `${count(allowance.free.appointments)} bookings per month`,
      `${storage(allowance.free.storageBytes)} storage`,
    ],
  },
  {
    id: "starter",
    name: "Starter",
    blurb: "Booking, payments and marketing for solo operators.",
    lines: [
      `${count(allowance.starter.contacts)} contacts`,
      allowance.starter.appointments == null ? "Unlimited bookings" : `${count(allowance.starter.appointments)} bookings per month`,
      `${storage(allowance.starter.storageBytes)} storage`,
      `${count(allowance.starter.marketingEmails)} marketing emails`,
      `${count(allowance.starter.envelopes)} e-signature envelopes`,
    ],
  },
  {
    id: "professional",
    name: "Professional",
    blurb: "Automation and client tools for established businesses.",
    lines: [
      `${count(allowance.professional.contacts)} contacts`,
      `${count(allowance.professional.marketingEmails)} marketing emails`,
      `${count(allowance.professional.envelopes)} e-signature envelopes`,
      `${count(allowance.professional.aiCredits)} AI credits`,
    ],
  },
  {
    id: "business",
    name: "Team",
    blurb: "Shared schedules and reporting for growing teams.",
    lines: [
      `${seats("business")} included users`,
      `${count(allowance.business.contacts)} contacts`,
      `${count(allowance.business.marketingEmails)} marketing emails`,
      `${count(allowance.business.envelopes)} e-signature envelopes`,
    ],
  },
];

const COMPARE: { label: string; value: (plan: PlanId) => string }[] = [
  { label: "Contacts", value: (plan) => count(allowance[plan].contacts) },
  { label: "Storage", value: (plan) => storage(allowance[plan].storageBytes) },
  { label: "E-signature envelopes", value: (plan) => count(allowance[plan].envelopes) },
  { label: "AI credits", value: (plan) => count(allowance[plan].aiCredits) },
];

const ADDON_UNITS: Record<string, string> = {
  aiCredits: "AI credits",
  envelopes: "E-signatures",
  videoMinutes: "Video",
  storageBytes: "Storage",
  segments: "SMS",
  seats: "Team",
};

export function PricingPlans({
  joinHref,
  joinLabel = "Create account",
  signupOpen = false,
  annualDiscount = 20,
}: {
  joinHref: string;
  joinLabel?: string;
  /** When registration is closed, no card may deep-link signup. */
  signupOpen?: boolean;
  annualDiscount?: number;
}) {
  const [annual, setAnnual] = useState(false);
  const extra = PLANS.find((plan) => plan.id === "business");
  const ctaHref = signupOpen ? "/sign-up" : joinHref;

  return (
    <div className="lp-pricing">
      <div className="lp-billing">
        <div className="lp-billing-switch" role="group" aria-label="Billing period">
          <button type="button" aria-pressed={!annual} className={!annual ? "is-on" : ""} onClick={() => setAnnual(false)}>
            Monthly
          </button>
          <button type="button" aria-pressed={annual} className={annual ? "is-on" : ""} onClick={() => setAnnual(true)}>
            Annual
          </button>
        </div>
        <span className="lp-save">Save {annualDiscount}%</span>
        <p className="lp-billing-note">
          {annual
            ? "Annual plans are billed once a year at the total shown. Monthly allowances still reset each month."
            : "Billed monthly. Switch to annual to pay for a year at a lower total."}
        </p>
      </div>

      <div className="lp-plan-grid">
        {CARDS.map((card) => {
          const plan = PLANS.find((entry) => entry.id === card.id)!;
          const featured = card.id === "professional";
          const priceValue = (annual ? plan.annual : plan.monthly) || 0;
          return (
            <article key={card.id} id={`plan-${card.id}`} className={`lp-plan${featured ? " is-featured" : ""}`}>
              {featured && <span className="lp-plan-badge">Most popular</span>}
              <h3>{card.name}</h3>
              <p className="lp-plan-blurb">{card.blurb}</p>
              <p className="lp-plan-price">
                <strong>{price(priceValue)}</strong>
                <span>/{annual ? "year" : "month"}</span>
              </p>
              <p className="lp-plan-period">{annual ? "Billed annually" : "Billed monthly"}</p>
              <ul className="lp-plan-lines">
                {card.lines.map((line) => (
                  <li key={line}>
                    <Icon name="check" size={14} />
                    {line}
                  </li>
                ))}
              </ul>
              <Link href={ctaHref} className={`lp-plan-cta${featured ? " is-primary" : ""}`}>
                {signupOpen ? (card.id === "free" ? "Start free" : `Choose ${card.name}`) : joinLabel}
              </Link>
            </article>
          );
        })}
      </div>

      <p className="lp-team-note">
        Team includes {extra?.seats ?? 3} users. Additional members {money(500)}/month each ({money(4800)}/year when
        billed annually).
      </p>

      <div className="lp-compare">
        <h3>Compare plans</h3>
        <div className="lp-table-wrap" tabIndex={0} role="region" aria-label="Plan comparison table">
          <table>
            <thead>
              <tr>
                <th scope="col">Plan detail</th>
                {CARDS.map((card) => (
                  <th scope="col" key={card.id}>
                    {card.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Monthly price</th>
                {CARDS.map((card) => {
                  const plan = PLANS.find((entry) => entry.id === card.id)!;
                  return <td key={card.id}>{price(plan.monthly || 0)}</td>;
                })}
              </tr>
              <tr>
                <th scope="row">Annual total</th>
                {CARDS.map((card) => {
                  const plan = PLANS.find((entry) => entry.id === card.id)!;
                  return <td key={card.id}>{price(plan.annual || 0)}</td>;
                })}
              </tr>
              {COMPARE.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {CARDS.map((card) => (
                    <td key={card.id}>{row.value(card.id)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <details className="lp-addons" id="addons">
        <summary>
          Need more? See add-ons
          <Icon name="arrow" size={15} />
        </summary>
        <div className="lp-addons-body">
          <p>
            Add-ons top up a busy month. They are billed separately from your plan. Purchasing is not open yet, so
            these prices are shown for planning only.
          </p>
          <ul>
            {ADDONS.map((addon: { id: string; name: string; amount: number; recurring: boolean; unit: string }) => (
              <li key={addon.id}>
                <span>{ADDON_UNITS[addon.unit] || "Add-on"}</span>
                <strong>{addon.name}</strong>
                <em>
                  {money(addon.amount)}
                  {addon.recurring ? "/month" : " one-time"}
                </em>
              </li>
            ))}
          </ul>
          <Link href="/pricing" className="lp-inline-link">
            Full pricing details <Icon name="arrow" size={14} />
          </Link>
        </div>
      </details>
    </div>
  );
}
