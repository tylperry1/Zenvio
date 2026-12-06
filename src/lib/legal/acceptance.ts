import { getPool } from "@/lib/db";
import { ACCEPTED_AT_SIGNUP, LEGAL_DOCUMENTS } from "./documents";

export type Acceptance = { document: string; version: string; accepted_at: string; source: string };

/**
 * Records the versions a person accepted. Rows are append-only per version, so
 * a later policy update never rewrites an earlier acceptance.
 */
export async function recordLegalAcceptance(
  userId: string,
  source: "signup" | "settings" | "checkout",
  documents: { slug: string; version: string }[] = [
    { slug: "terms", version: ACCEPTED_AT_SIGNUP.terms },
    { slug: "privacy", version: ACCEPTED_AT_SIGNUP.privacy },
  ],
) {
  const pool = getPool();
  for (const doc of LEGAL_DOCUMENTS) {
    await pool.query(
      `insert into private.legal_documents(slug, version, effective_at)
       values($1,$2,to_date($3,'FMMonth DD, YYYY'))
       on conflict (slug) do update
         set version = excluded.version,
             effective_at = excluded.effective_at,
             updated_at = now()
         where private.legal_documents.version <> excluded.version`,
      [doc.slug, doc.version, doc.effective],
    );
  }
  if (!documents.length) return;
  await pool.query(
    `insert into private.legal_acceptances(user_id, document_slug, version, source)
     select $1, doc, ver, $2 from unnest($3::text[], $4::text[]) as t(doc, ver)
     on conflict (user_id, document_slug, version) do nothing`,
    [userId, source, documents.map((d) => d.slug), documents.map((d) => d.version)],
  );
}

export async function legalAcceptanceStatus(userId: string): Promise<Acceptance[]> {
  try {
    const { rows } = await getPool().query(
      `select document_slug as document, version, accepted_at, source
       from private.legal_acceptances where user_id=$1
       order by accepted_at desc limit 20`,
      [userId],
    );
    return rows;
  } catch {
    return [];
  }
}
