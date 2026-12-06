import { getPool } from "@/lib/db";
import { COMPLIANCE_CATALOG, type CatalogItem } from "./catalog";
import type { ComplianceStatus } from "./tabs";

/**
 * Read-only snapshot for the Compliance Center. Every query is isolated: a
 * missing table (migration 110 not applied) or an unavailable database renders
 * as "not available" for that panel instead of failing the page or inventing a
 * status.
 */

export type Loaded<T> = { ok: true; rows: T } | { ok: false; error: string };

export type ItemRow = {
  id: string;
  category: CatalogItem["category"];
  title: string;
  status: ComplianceStatus;
  owner: string | null;
  last_reviewed_at: string | null;
  next_review_at: string | null;
  notes: string | null;
  updated_at: string;
};

export type EffectiveItem = CatalogItem & {
  status: ComplianceStatus;
  owner: string | null;
  lastReviewedAt: string | null;
  nextReviewAt: string | null;
  notes: string | null;
  stored: boolean;
};

export type EvidenceRow = {
  id: string;
  item_id: string | null;
  label: string;
  reference: string;
  created_at: string;
};

export type IncidentRow = {
  id: string;
  title: string;
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "investigating" | "contained" | "resolved";
  summary: string;
  notification_required: boolean;
  notified_at: string | null;
  started_at: string;
  resolved_at: string | null;
};

export type FindingRow = {
  id: string;
  area: string;
  wcag: string;
  severity: "low" | "medium" | "high" | "critical";
  description: string;
  status: "open" | "in_progress" | "fixed" | "wont_fix" | "not_applicable";
  evidence: string | null;
  detected_by: string;
  created_at: string;
  resolved_at: string | null;
};

export type RequestSummary = {
  counts: Record<string, number>;
  recent: {
    id: string;
    kind: string;
    status: string;
    jurisdiction: string | null;
    received_at: string;
  }[];
};

function message(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > 180 ? `${text.slice(0, 177)}…` : text;
}

type Pool = ReturnType<typeof getPool>;

/** Resolves the pool inside the guarded call, so an unconfigured database is a panel state, not a crash. */
async function load<T>(query: (pool: Pool) => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, rows: await query(getPool()) };
  } catch (error) {
    return { ok: false, error: message(error) };
  }
}

export async function loadCompliance() {
  const [items, evidence, incidents, findings, requests, acceptances, audit, consents] = await Promise.all([
    load(async (pool) => {
      const { rows } = await pool.query<ItemRow>(
        `select id, category, title, status, owner, last_reviewed_at, next_review_at, notes, updated_at
         from private.compliance_items order by category, title`,
      );
      return rows;
    }),
    load(async (pool) => {
      const { rows } = await pool.query<EvidenceRow>(
        `select id, item_id, label, reference, created_at from private.compliance_evidence
         order by created_at desc limit 200`,
      );
      return rows;
    }),
    load(async (pool) => {
      const { rows } = await pool.query<IncidentRow>(
        `select id, title, severity, status, summary, notification_required, notified_at, started_at, resolved_at
         from private.incidents order by started_at desc limit 100`,
      );
      return rows;
    }),
    load(async (pool) => {
      const { rows } = await pool.query<FindingRow>(
        `select id, area, wcag, severity, description, status, evidence, detected_by, created_at, resolved_at
         from private.accessibility_findings order by created_at desc limit 200`,
      );
      return rows;
    }),
    load<RequestSummary>(async (pool) => {
      const counts = (
        await pool.query<{ status: string; count: string }>(
          `select status, count(*)::text as count from private.privacy_requests group by status`,
        )
      ).rows;
      const recent = (
        await pool.query(
          `select id, kind, status, jurisdiction, received_at from private.privacy_requests
           order by received_at desc limit 10`,
        )
      ).rows;
      return {
        counts: Object.fromEntries(counts.map((row) => [row.status, Number(row.count)])),
        recent,
      };
    }),
    load(async (pool) => {
      const { rows } = await pool.query<{ document_slug: string; version: string; count: string }>(
        `select document_slug, version, count(*)::text as count from private.legal_acceptances
         group by document_slug, version order by document_slug, version`,
      );
      return rows.map((row) => ({ ...row, count: Number(row.count) }));
    }),
    load(async (pool) => {
      const { rows } = await pool.query<{ count: string }>(
        `select count(*)::text as count from private.admin_audit_log where created_at > now() - interval '7 days'`,
      );
      return Number(rows[0]?.count ?? 0);
    }),
    load(async (pool) => {
      const { rows } = await pool.query<{ scope: string; status: string; count: string }>(
        `select scope, status, count(*)::text as count from private.contact_consents group by scope, status`,
      );
      return rows.map((row) => ({ ...row, count: Number(row.count) }));
    }),
  ]);

  const storedItems = items.ok ? items.rows : [];
  const byId = new Map(storedItems.map((row) => [row.id, row]));
  const effective: EffectiveItem[] = COMPLIANCE_CATALOG.map((item) => {
    const stored = byId.get(item.id);
    return {
      ...item,
      status: stored?.status ?? item.defaultStatus ?? "not_assessed",
      owner: stored?.owner ?? null,
      lastReviewedAt: stored?.last_reviewed_at ?? null,
      nextReviewAt: stored?.next_review_at ?? null,
      notes: stored?.notes ?? null,
      stored: Boolean(stored),
    };
  });

  return { items, effective, evidence, incidents, findings, requests, acceptances, audit, consents };
}

export type ComplianceSnapshot = Awaited<ReturnType<typeof loadCompliance>>;

export function statusCounts(items: EffectiveItem[]) {
  const counts: Record<ComplianceStatus, number> = {
    not_assessed: 0,
    needs_attention: 0,
    in_progress: 0,
    ready_for_legal_review: 0,
    reviewed: 0,
  };
  for (const item of items) counts[item.status] += 1;
  return counts;
}
