import { getPool } from "@/lib/db";
import { recordServerEvent } from "./ingest";

/**
 * Helpers for instrumenting existing business workflows.
 *
 * Every call is best-effort: the underlying recorder swallows its own errors, so
 * a slow or missing analytics table can never fail a registration, booking or
 * redirect.
 */

export function recordBusinessEvent(
  name: string,
  input: { businessId?: string | null; userId?: string | null; properties?: Record<string, string | number | boolean> },
) {
  return recordServerEvent({ name, businessId: input.businessId ?? null, userId: input.userId ?? null, properties: input.properties });
}

/** For workflows that only know the public booking slug, not the profile id. */
export async function recordEventForSlug(
  name: string,
  slug: string | null | undefined,
  properties?: Record<string, string | number | boolean>,
) {
  if (!slug) return;
  try {
    const owner = (await getPool().query<{ id: string }>("select id from public.profiles where slug=$1", [slug])).rows[0];
    if (!owner) return;
    await recordServerEvent({ name, businessId: owner.id, userId: owner.id, properties });
  } catch {
    /* analytics is secondary to the workflow */
  }
}
