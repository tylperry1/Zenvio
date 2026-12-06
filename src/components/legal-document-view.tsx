import Link from "next/link";
import type { ReactNode } from "react";
import type { LegalDocument } from "@/lib/legal/types";
import { blockId } from "@/lib/legal/types";
import { Logo } from "./icons";

/** Turns `[label](href)` into a link and leaves the rest of the text as-is. */
function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const [, label, href] = match;
    parts.push(
      href.startsWith("/") ? (
        <Link key={`${href}-${match.index}`} href={href}>
          {label}
        </Link>
      ) : (
        <a
          key={`${href}-${match.index}`}
          href={href}
          rel={href.startsWith("http") ? "noopener noreferrer" : undefined}
          target={href.startsWith("http") ? "_blank" : undefined}
        >
          {label}
        </a>
      ),
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function LegalDocumentView({ doc }: { doc: LegalDocument }) {
  const sections = doc.blocks.filter((block) => block.h);
  return (
    <main className="legal-page">
      <Link href="/" aria-label="Zenvio home">
        <Logo />
      </Link>
      <p className="legal-kicker">
        <Link href="/legal">Legal center</Link>
      </p>
      <h1>{doc.title}</h1>
      <p className="legal-meta">
        Version {doc.version} · Effective {doc.effective}
      </p>
      <p className="legal-summary">{doc.summary}</p>
      {sections.length > 2 && (
        <nav className="legal-toc" aria-label="On this page">
          <p>On this page</p>
          <ol>
            {sections.map((block) => (
              <li key={blockId(block)}>
                <a href={`#${blockId(block)}`}>{block.h}</a>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {doc.blocks.map((block, index) => (
        <section key={blockId(block) + index}>
          {block.h && <h2 id={blockId(block)}>{block.h}</h2>}
          {block.p?.map((paragraph) => <p key={paragraph.slice(0, 40)}>{inline(paragraph)}</p>)}
          {block.ul && (
            <ul>
              {block.ul.map((item) => (
                <li key={item.slice(0, 60)}>{inline(item)}</li>
              ))}
            </ul>
          )}
          {block.table && (
            <table className="legal-table">
              <thead>
                <tr>
                  {block.table.head.map((cell) => (
                    <th key={cell} scope="col">
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.table.rows.map((row) => (
                  <tr key={row.join("|")}>
                    {row.map((cell) => (
                      <td key={cell}>{inline(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ))}
      <p className="legal-note">
        This document is version {doc.version}. Earlier versions are available on request. See the{" "}
        <Link href="/legal">legal center</Link> for the full set of policies and what changed.
      </p>
      <Link href="/">← Back to Zenvio</Link>
    </main>
  );
}
