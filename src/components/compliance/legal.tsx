import Link from "next/link";
import { Panel } from "@/components/ds";
import { LEGAL_DOCUMENTS } from "@/lib/legal/documents";
import type { ComplianceSnapshot } from "./data";
import { ItemReviewForm } from "./controls";
import { formatDate, SelfAssessedNotice, StatusBadge } from "./ui";

export function LegalSection({ data }: { data: ComplianceSnapshot }) {
  const documents = new Map(LEGAL_DOCUMENTS.map((doc) => [`legal:${doc.slug}`, doc]));
  const items = data.effective.filter((item) => item.category === "legal");

  return (
    <div className="cp-stack">
      <SelfAssessedNotice />
      <Panel
        title="Published documents"
        description="Read from the canonical modules that render the public pages, so this list cannot drift from what visitors see."
        flush
      >
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Document</th>
                <th scope="col">Version</th>
                <th scope="col">Effective</th>
                <th scope="col">Published</th>
              </tr>
            </thead>
            <tbody>
              {LEGAL_DOCUMENTS.map((doc) => (
                <tr key={doc.slug}>
                  <td>
                    <b>{doc.title}</b>
                    <p>{doc.summary}</p>
                  </td>
                  <td>{doc.version}</td>
                  <td>{doc.effective}</td>
                  <td>
                    <Link href={`/${doc.slug}`}>/{doc.slug}</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Review state"
        description="Record who reviewed each document, when, and what remains. A review does not make the document legal advice."
      >
        <div className="cp-review-list">
          {items.map((item) => {
            const doc = documents.get(item.id);
            return (
              <article key={item.id} className="cp-review">
                <header>
                  <div>
                    <b>{doc?.title ?? item.title}</b>
                    <small>
                      Version {doc?.version ?? "—"} · effective {doc?.effective ?? "—"} ·{" "}
                      {item.lastReviewedAt ? `last reviewed ${formatDate(item.lastReviewedAt)}` : "never reviewed"}
                    </small>
                  </div>
                  <StatusBadge status={item.status} />
                </header>
                {item.notes && <p className="cp-note">{item.notes}</p>}
                <ItemReviewForm item={item} />
              </article>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}
