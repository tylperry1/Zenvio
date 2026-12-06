import Link from "next/link";
import { Kpi, Panel } from "@/components/ds";
import { privacyPolicy } from "@/lib/legal/documents";
import type { ComplianceSnapshot } from "./data";
import { ItemReviewForm } from "./controls";
import { StatusBadge, Unavailable } from "./ui";

export function PrivacySection({ data }: { data: ComplianceSnapshot }) {
  const sections = privacyPolicy.blocks.filter((block) => block.h);
  const requests = data.requests;
  const items = data.effective.filter((item) => item.category === "privacy");

  return (
    <div className="cp-stack">
      <Panel
        title="What the notice covers"
        description="Sections of the published Privacy Policy, with deep links. The document is the source of truth; this list helps a reviewer navigate it."
      >
        <ol className="cp-doc-index">
          {sections.map((block) => (
            <li key={block.id ?? block.h}>
              <a href={`/privacy#${block.id ?? ""}`}>{block.h}</a>
            </li>
          ))}
        </ol>
        <p className="cp-note">
          Roles, analytics identifiers, cookies, subprocessors, retention and rights are each covered by a dedicated
          section. Business-customer data is distinguished from Zenvio&apos;s own processing in “Our role”.
        </p>
      </Panel>

      <div className="cp-kpis">
        <Kpi label="Requests received" value={requests.ok ? (requests.rows.counts.received ?? 0) : "—"} detail="Awaiting verification" />
        <Kpi label="In progress" value={requests.ok ? (requests.rows.counts["in-progress"] ?? 0) : "—"} detail="Work has started" />
        <Kpi label="Completed" value={requests.ok ? (requests.rows.counts.completed ?? 0) : "—"} detail="Outcome recorded" />
        <Kpi label="Refused" value={requests.ok ? (requests.rows.counts.refused ?? 0) : "—"} detail="Reason recorded in the queue" />
      </div>
      {!requests.ok && <Unavailable title="Privacy requests" error={requests.error} />}

      <Panel
        title="Review this area"
        description="Coverage, rights process and retention each need a named owner and a date."
        actions={<Link href="/admin/privacy">Open the request queue</Link>}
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
