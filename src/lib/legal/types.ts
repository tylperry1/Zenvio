/**
 * Shared shape for Zenvio legal documents.
 *
 * One module per document, rendered to the public legal pages and exported to
 * the review copies in docs/legal. Keeping a single source avoids the published
 * page and the review copy drifting apart.
 */

export type LegalBlock = {
  /** Section heading. Blocks without a heading continue the previous section. */
  h?: string;
  /** Anchor id; defaults to a slug of the heading. */
  id?: string;
  p?: string[];
  ul?: string[];
  table?: { head: string[]; rows: string[][] };
};

export type LegalDocument = {
  slug: string;
  title: string;
  version: string;
  /** Human-readable effective date, e.g. "December 20, 2026". */
  effective: string;
  summary: string;
  blocks: LegalBlock[];
};

/** Anchor used by the table of contents and deep links. */
export function blockId(block: LegalBlock): string {
  return (
    block.id ||
    (block.h || "section")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
  );
}
