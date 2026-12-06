import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { parseMarkdown } from "@/lib/help/markdown.mjs";

type Segment = { text: string; bold?: boolean; italic?: boolean; code?: boolean; href?: string | null };
type Block = {
  type: string;
  level?: number;
  text?: string;
  id?: string;
  segments?: Segment[];
  ordered?: boolean;
  items?: { text: string; segments: Segment[]; sub: string[] }[];
  tone?: "note" | "tip" | "warning";
  blocks?: Block[];
  head?: string[];
  rows?: string[][];
  src?: string;
  alt?: string;
  caption?: string;
  label?: string;
  language?: string;
};

function Segments({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((segment, index) => {
        let node: ReactNode = segment.text;
        if (segment.code) node = <code>{node}</code>;
        if (segment.italic) node = <em>{node}</em>;
        if (segment.bold) node = <strong>{node}</strong>;
        if (segment.href) {
          const external = /^https?:/i.test(segment.href) || segment.href.startsWith("mailto:");
          node = external ? (
            <a href={segment.href} rel="noopener noreferrer" target="_blank">
              {node}
            </a>
          ) : (
            <Link href={segment.href}>{node}</Link>
          );
        }
        return <Fragment key={index}>{node}</Fragment>;
      })}
    </>
  );
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        switch (block.type) {
          case "heading": {
            const Tag = block.level === 3 ? "h3" : "h2";
            return (
              <Tag key={index} id={block.id}>
                {block.text}
              </Tag>
            );
          }
          case "paragraph":
            return (
              <p key={index}>
                <Segments segments={block.segments || []} />
              </p>
            );
          case "list": {
            const Tag = block.ordered ? "ol" : "ul";
            return (
              <Tag key={index}>
                {(block.items || []).map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <Segments segments={item.segments} />
                    {item.sub.length > 0 && (
                      <ul>
                        {item.sub.map((sub, subIndex) => (
                          <li key={subIndex}>{sub}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </Tag>
            );
          }
          case "callout":
            return (
              <div key={index} className={`zhc-callout ${block.tone || "note"}`} role="note">
                <Blocks blocks={block.blocks || []} />
              </div>
            );
          case "table":
            return (
              <div key={index} className="zhc-table-wrap">
                <table>
                  <thead>
                    <tr>
                      {(block.head || []).map((cell, cellIndex) => (
                        <th key={cellIndex} scope="col">
                          <Segments segments={[{ text: cell }]} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(block.rows || []).map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex}>
                            <Segments segments={[{ text: cell }]} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "image":
            return (
              <figure key={index} className="zhc-figure">
                {/* Admin-supplied article images are served same-origin; alt text is required. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={block.src} alt={block.alt || ""} loading="lazy" decoding="async" />
                {block.caption ? <figcaption>{block.caption}</figcaption> : null}
              </figure>
            );
          case "video":
            return (
              <video key={index} controls preload="metadata" aria-label={block.label || "Product video"}>
                <source src={block.src} />
                Your browser does not support embedded video.
              </video>
            );
          case "code":
            return (
              <pre key={index}>
                <code>{block.text}</code>
              </pre>
            );
          case "divider":
            return <hr key={index} />;
          default:
            return null;
        }
      })}
    </>
  );
}

/** Renders article Markdown as plain React nodes — no HTML injection. */
export function MarkdownView({ markdown }: { markdown: string }) {
  const blocks = parseMarkdown(markdown) as Block[];
  return (
    <div className="zhc-prose">
      <Blocks blocks={blocks} />
    </div>
  );
}
