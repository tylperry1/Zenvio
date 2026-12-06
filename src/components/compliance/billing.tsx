import { Badge, Panel } from "@/components/ds";
import { EXTRA_SEAT, PLANS } from "@/lib/pricing-catalog.mjs";
import { legalDocument } from "@/lib/legal/documents";
import { launchControls } from "@/lib/launch-controls";
import type { ComplianceSnapshot } from "./data";
import { ItemReviewForm } from "./controls";
import { StatusBadge } from "./ui";

const money = (cents: number | null) => (cents == null ? "—" : `$${(cents / 100).toFixed(2)}`);

export async function BillingSection({ data }: { data: ComplianceSnapshot }) {
  const terms = legalDocument("terms");
  const termsRows =
    terms?.blocks.find((block) => block.table?.head[0] === "Plan")?.table?.rows ?? [];
  const seatRow = termsRows.find((row) => row[0].startsWith("Additional"));
  const rows = [
    ...PLANS.filter((plan) => plan.paid && plan.monthly != null).map((plan) => {
      const termsRow = termsRows.find((row) => row[0] === plan.name);
      return {
        name: plan.name,
        monthly: plan.monthly as number,
        annual: plan.annual as number,
        termsMonthly: termsRow?.[1] ?? null,
        termsAnnual: termsRow?.[2] ?? null,
      };
    }),
    {
      name: "Additional Team seat",
      monthly: EXTRA_SEAT.monthly,
      annual: EXTRA_SEAT.annual,
      termsMonthly: seatRow?.[1] ?? null,
      termsAnnual: seatRow?.[2] ?? null,
    },
  ];

  const controls = await launchControls().catch(() => null);
  const items = data.effective.filter((item) => item.category === "billing");

  return (
    <div className="cp-stack">
      <Panel
        title="Prices: catalog and Terms"
        description="The catalog is the only price table in the application. The Terms table is compared to it here on every load."
        flush
      >
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Plan</th>
                <th scope="col">Catalog monthly</th>
                <th scope="col">Terms monthly</th>
                <th scope="col">Catalog annual</th>
                <th scope="col">Terms annual</th>
                <th scope="col">Match</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const match =
                  row.termsMonthly === money(row.monthly) && row.termsAnnual === money(row.annual);
                return (
                  <tr key={row.name}>
                    <td>{row.name}</td>
                    <td>{money(row.monthly)}</td>
                    <td>{row.termsMonthly ?? "—"}</td>
                    <td>{money(row.annual)}</td>
                    <td>{row.termsAnnual ?? "—"}</td>
                    <td>
                      <Badge tone={match ? "success" : "danger"}>{match ? "Match" : "Mismatch"}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Checkout state" description="Read from the live launch controls. Nothing here can enable or change checkout.">
        <ul className="cp-facts">
          <li>
            <b>Paid checkout</b>
            <span>
              {controls ? (controls.checkoutEnabled ? "Reported as enabled" : "Disabled") : "Unavailable"} — this console
              never flips the flag.
            </span>
          </li>
          <li>
            <b>Public signup</b>
            <span>{controls ? (controls.signupEnabled ? "Enabled" : "Disabled") : "Unavailable"}</span>
          </li>
          <li>
            <b>Stripe</b>
            <span>No product, price, webhook or billing flag is modified by the Compliance Center.</span>
          </li>
        </ul>
      </Panel>

      <Panel
        title="Review state"
        description="Confirm the Terms still match billing behavior, including renewal, cancellation and refunds."
      >
        <div className="cp-review-list">
          {items.map((item) => (
            <article key={item.id} className="cp-review">
              <header>
                <div>
                  <b>{item.title}</b>
                  <p>{item.detail}</p>
                  {item.fact && <small>{item.fact}</small>}
                </div>
                <StatusBadge status={item.status} />
              </header>
              <ItemReviewForm item={item} />
            </article>
          ))}
        </div>
      </Panel>
    </div>
  );
}
