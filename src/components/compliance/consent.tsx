import Link from "next/link";
import { Panel } from "@/components/ds";
import type { ComplianceSnapshot } from "./data";
import { ItemReviewForm } from "./controls";
import { StatusBadge, Unavailable } from "./ui";

const MECHANICS = [
  ["Analytics starts off", "No analytics cookie, local id or event exists until a visitor chooses “Allow analytics”."],
  ["GPC and DNT always win", "A stored grant cannot override a browser privacy signal; both are read client-side and in the link redirect."],
  ["Withdrawal works", "Privacy choices changes the decision and clears zv_vid, zv_visitor and zv_session."],
  ["Essential stays on", "Sign-in, booking, portals, payments and messages never depend on analytics consent."],
  ["Link measurement is disclosed", "The /l/{slug} redirect can record a first visit before the banner is answered; the Cookie Policy says so."],
];

export function ConsentSection({ data }: { data: ComplianceSnapshot }) {
  const items = data.effective.filter((item) => item.category === "consent");
  const acceptances = data.acceptances;

  return (
    <div className="cp-stack">
      <Panel
        title="How consent works"
        description="Read from the implemented consent module, not from a description of it."
        actions={<Link href="/privacy-choices">Open privacy choices</Link>}
      >
        <ul className="cp-facts">
          {MECHANICS.map(([title, detail]) => (
            <li key={title}>
              <b>{title}</b>
              <span>{detail}</span>
            </li>
          ))}
        </ul>
        <p className="cp-note">
          Source: <code>src/lib/consent.ts</code>, <code>src/components/legal-consent-banner.tsx</code>,{" "}
          <code>src/components/analytics-tracker.tsx</code>, <code>src/app/l/[slug]/route.ts</code>.
        </p>
      </Panel>

      <Panel
        title="Recorded acceptances"
        description="Rows in private.legal_acceptances, one per person, document and version. Existing rows are never rewritten."
        flush
      >
        {!acceptances.ok ? (
          <div className="cp-pad">
            <Unavailable title="Acceptances" error={acceptances.error} />
          </div>
        ) : acceptances.rows.length === 0 ? (
          <div className="cp-pad">
            <p className="cp-note">No acceptances recorded yet. New signups record the current Terms and Privacy versions.</p>
          </div>
        ) : (
          <div className="ds-table-wrap">
            <table className="ds-table">
              <thead>
                <tr>
                  <th scope="col">Document</th>
                  <th scope="col">Version</th>
                  <th scope="col">Acceptances</th>
                </tr>
              </thead>
              <tbody>
                {acceptances.rows.map((row) => (
                  <tr key={`${row.document_slug}-${row.version}`}>
                    <td>{row.document_slug}</td>
                    <td>{row.version}</td>
                    <td>{row.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Review state" description="Consent controls need a review date like any other control.">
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
