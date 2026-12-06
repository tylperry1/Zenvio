/**
 * Legal & Compliance operating records.
 *
 * This module stores regulatory sources and checks, legal documents, the
 * compliance checklist, the risk register, privacy requests, vendor reviews and
 * accessibility evidence. Monitoring fetches configured official sources and
 * records a content change for human review; it never lets a model declare what
 * the law is. No function here publishes a policy, signs an agreement or
 * notifies a regulator.
 */
import { createHash } from "node:crypto";
import { getPool } from "../db";
import type { DepartmentSlug } from "./registry";
import { HqPolicyError } from "./policy";
import { recordActivity, recordAudit } from "./records";

const iso = (value: unknown) =>
  value ? new Date(value as string | Date).toISOString() : null;

export type RegulatorySource = {
  id: string;
  key: string;
  name: string;
  authority: string;
  jurisdiction: string;
  sourceKind: string;
  url: string;
  cadenceHours: number;
  enabled: boolean;
  lastCheckedAt: string | null;
  lastStatus: string;
  lastError: string | null;
};

export type RegulatoryUpdate = {
  id: string;
  sourceId: string | null;
  sourceName: string | null;
  title: string;
  jurisdiction: string;
  developmentType: string;
  publicationDate: string | null;
  effectiveDate: string | null;
  transitionDate: string | null;
  summary: string;
  applicability: string;
  affectedFeatures: string[];
  riskLevel: string;
  recommendedAction: string;
  responsibleDepartment: string | null;
  reviewStatus: string;
  sourceUrl: string;
  evidenceExcerpt: string;
  verifiedAt: string | null;
  createdAt: string | null;
};

export type LegalDocument = {
  id: string;
  key: string;
  name: string;
  docType: string;
  jurisdiction: string;
  version: string;
  owner: string;
  lastReviewedAt: string | null;
  nextReviewAt: string | null;
  approvalStatus: string;
  publicationStatus: string;
  effectiveDate: string | null;
  evidence: string;
  notes: string;
  updatedAt: string | null;
};

export type ComplianceItem = {
  id: string;
  key: string;
  requirement: string;
  jurisdiction: string;
  evidenceNeeded: string;
  status: string;
  riskLevel: string;
  department: string | null;
  remediation: string;
  reviewDate: string | null;
  reviewedAt: string | null;
  evidence: string;
};

export type ComplianceRisk = {
  id: string;
  title: string;
  description: string;
  category: string;
  jurisdiction: string;
  affectedFeature: string;
  severity: string;
  likelihood: string;
  impact: string;
  evidence: string;
  mitigation: string;
  ownerDepartment: string | null;
  dueDate: string | null;
  status: string;
  escalated: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};

export type PrivacyRequest = {
  id: string;
  reference: string;
  requestType: string;
  jurisdiction: string;
  receivedAt: string | null;
  dueAt: string | null;
  status: string;
  notes: string;
  evidence: string;
};

export type Vendor = {
  id: string;
  name: string;
  service: string;
  dataAccessed: string;
  dataProcessed: string;
  jurisdictions: string;
  securityDocumentation: string;
  privacyDocumentation: string;
  agreementStatus: string;
  dpaStatus: string;
  reviewAt: string | null;
  riskRating: string;
  notes: string;
};

export type AccessibilityReview = {
  id: string;
  area: string;
  standard: string;
  findings: string;
  status: string;
  evidence: string;
  ownerDepartment: string | null;
  reviewedAt: string | null;
  nextReviewAt: string | null;
};

export type LegalSummary = {
  sources: number;
  sourcesEnabled: number;
  checked24h: number;
  failedSources: number;
  neverChecked: number;
  updatesNeedingReview: number;
  upcomingEffective: number;
  checklistReviewed: number;
  checklistTotal: number;
  openRisks: number;
  highRisks: number;
  escalatedRisks: number;
  privacyOpen: number;
  policiesReviewRequired: number;
  policiesMissing: number;
  vendorsMissingDocuments: number;
  accessibilityOpen: number;
};

export type LegalSnapshot = {
  summary: LegalSummary;
  sources: RegulatorySource[];
  updates: RegulatoryUpdate[];
  documents: LegalDocument[];
  checklist: ComplianceItem[];
  risks: ComplianceRisk[];
  privacy: PrivacyRequest[];
  vendors: Vendor[];
  accessibility: AccessibilityReview[];
  checks: {
    id: string;
    sourceName: string;
    checkedAt: string | null;
    httpStatus: number | null;
    changed: boolean;
    note: string;
  }[];
  reports: { id: string; kind: string; title: string; generatedAt: string | null }[];
};

export async function legalSnapshot(): Promise<LegalSnapshot> {
  const pool = getPool();
  const [
    sources,
    updates,
    documents,
    checklist,
    risks,
    privacy,
    vendors,
    accessibility,
    checks,
    counts,
    reports,
  ] = await Promise.all([
    pool.query(
      `select id,key,name,authority,jurisdiction,source_kind,url,cadence_hours,enabled,
              last_checked_at,last_status,last_error
         from hq.regulatory_sources order by jurisdiction, name`,
    ),
    pool.query(
      `select u.*, s.name source_name from hq.regulatory_updates u
         left join hq.regulatory_sources s on s.id=u.source_id
        order by coalesce(u.effective_date, u.publication_date, u.created_at::date) desc,
                 u.created_at desc limit 80`,
    ),
    pool.query(`select * from hq.legal_documents order by name`),
    pool.query(`select * from hq.compliance_items order by key`),
    pool.query(
      `select * from hq.compliance_risks
        order by case severity when 'critical' then 1 when 'high' then 2 when 'medium' then 3 else 4 end,
                 created_at desc limit 100`,
    ),
    pool.query(`select * from hq.privacy_requests order by received_at desc limit 60`),
    pool.query(`select * from hq.vendors order by risk_rating desc, name`),
    pool.query(`select * from hq.accessibility_reviews order by area`),
    pool.query(
      `select c.id, s.name source_name, c.checked_at, c.http_status, c.changed, c.note
         from hq.regulatory_checks c join hq.regulatory_sources s on s.id=c.source_id
        order by c.checked_at desc limit 30`,
    ),
    pool.query(
      `select
        (select count(*)::int from hq.regulatory_sources) sources,
        (select count(*)::int from hq.regulatory_sources where enabled) sources_enabled,
        (select count(*)::int from hq.regulatory_sources where last_checked_at >= now() - interval '24 hours') checked_24h,
        (select count(*)::int from hq.regulatory_sources where last_status='failed') failed,
        (select count(*)::int from hq.regulatory_sources where last_checked_at is null) never_checked,
        (select count(*)::int from hq.regulatory_updates where review_status='needs_review') needing_review,
        (select count(*)::int from hq.regulatory_updates
          where effective_date between current_date and current_date + 90) upcoming,
        (select count(*)::int from hq.compliance_items where status='reviewed') reviewed,
        (select count(*)::int from hq.compliance_items) checklist_total,
        (select count(*)::int from hq.compliance_risks where status not in ('closed')) open_risks,
        (select count(*)::int from hq.compliance_risks where severity in ('high','critical') and status not in ('closed')) high_risks,
        (select count(*)::int from hq.compliance_risks where escalated and status not in ('closed')) escalated,
        (select count(*)::int from hq.privacy_requests where status not in ('completed','denied')) privacy_open,
        (select count(*)::int from hq.legal_documents where approval_status in ('review_required','draft')) review_required,
        (select count(*)::int from hq.legal_documents where approval_status='missing') missing,
        (select count(*)::int from hq.vendors
          where dpa_status in ('unknown','missing') or security_documentation='unverified') vendor_gaps,
        (select count(*)::int from hq.accessibility_reviews where status in ('not_started','in_progress','findings_open')) accessibility_open`,
    ),
    pool.query(
      `select id, kind, title, generated_at from hq.reports
        where kind in ('compliance_weekly','compliance_monthly','regulatory_change',
                       'effective_dates','policy_review','remediation_progress')
        order by generated_at desc limit 10`,
    ),
  ]);

  const count = counts.rows[0] || {};
  return {
    summary: {
      sources: Number(count.sources || 0),
      sourcesEnabled: Number(count.sources_enabled || 0),
      checked24h: Number(count.checked_24h || 0),
      failedSources: Number(count.failed || 0),
      neverChecked: Number(count.never_checked || 0),
      updatesNeedingReview: Number(count.needing_review || 0),
      upcomingEffective: Number(count.upcoming || 0),
      checklistReviewed: Number(count.reviewed || 0),
      checklistTotal: Number(count.checklist_total || 0),
      openRisks: Number(count.open_risks || 0),
      highRisks: Number(count.high_risks || 0),
      escalatedRisks: Number(count.escalated || 0),
      privacyOpen: Number(count.privacy_open || 0),
      policiesReviewRequired: Number(count.review_required || 0),
      policiesMissing: Number(count.missing || 0),
      vendorsMissingDocuments: Number(count.vendor_gaps || 0),
      accessibilityOpen: Number(count.accessibility_open || 0),
    },
    sources: sources.rows.map(mapSource),
    updates: updates.rows.map(mapUpdate),
    documents: documents.rows.map(mapDocument),
    checklist: checklist.rows.map(mapChecklist),
    risks: risks.rows.map(mapRisk),
    privacy: privacy.rows.map(mapPrivacy),
    vendors: vendors.rows.map(mapVendor),
    accessibility: accessibility.rows.map(mapAccessibility),
    checks: checks.rows.map((row: any) => ({
      id: row.id,
      sourceName: row.source_name,
      checkedAt: iso(row.checked_at),
      httpStatus: row.http_status === null ? null : Number(row.http_status),
      changed: Boolean(row.changed),
      note: row.note,
    })),
    reports: reports.rows.map((row: any) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      generatedAt: iso(row.generated_at),
    })),
  };
}

function mapSource(row: any): RegulatorySource {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    authority: row.authority,
    jurisdiction: row.jurisdiction,
    sourceKind: row.source_kind,
    url: row.url,
    cadenceHours: Number(row.cadence_hours),
    enabled: Boolean(row.enabled),
    lastCheckedAt: iso(row.last_checked_at),
    lastStatus: row.last_status,
    lastError: row.last_error ?? null,
  };
}

function mapUpdate(row: any): RegulatoryUpdate {
  return {
    id: row.id,
    sourceId: row.source_id,
    sourceName: row.source_name ?? null,
    title: row.title,
    jurisdiction: row.jurisdiction,
    developmentType: row.development_type,
    publicationDate: row.publication_date ? String(row.publication_date).slice(0, 10) : null,
    effectiveDate: row.effective_date ? String(row.effective_date).slice(0, 10) : null,
    transitionDate: row.transition_date ? String(row.transition_date).slice(0, 10) : null,
    summary: row.summary,
    applicability: row.applicability,
    affectedFeatures: Array.isArray(row.affected_features) ? row.affected_features : [],
    riskLevel: row.risk_level,
    recommendedAction: row.recommended_action,
    responsibleDepartment: row.responsible_department ?? null,
    reviewStatus: row.review_status,
    sourceUrl: row.source_url,
    evidenceExcerpt: row.evidence_excerpt,
    verifiedAt: iso(row.verified_at),
    createdAt: iso(row.created_at),
  };
}

function mapDocument(row: any): LegalDocument {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    docType: row.doc_type,
    jurisdiction: row.jurisdiction,
    version: row.version,
    owner: row.owner,
    lastReviewedAt: row.last_reviewed_at ? String(row.last_reviewed_at).slice(0, 10) : null,
    nextReviewAt: row.next_review_at ? String(row.next_review_at).slice(0, 10) : null,
    approvalStatus: row.approval_status,
    publicationStatus: row.publication_status,
    effectiveDate: row.effective_date ? String(row.effective_date).slice(0, 10) : null,
    evidence: row.evidence,
    notes: row.notes,
    updatedAt: iso(row.updated_at),
  };
}

function mapChecklist(row: any): ComplianceItem {
  return {
    id: row.id,
    key: row.key,
    requirement: row.requirement,
    jurisdiction: row.jurisdiction,
    evidenceNeeded: row.evidence_needed,
    status: row.status,
    riskLevel: row.risk_level,
    department: row.department_slug ?? null,
    remediation: row.remediation,
    reviewDate: row.review_date ? String(row.review_date).slice(0, 10) : null,
    reviewedAt: iso(row.reviewed_at),
    evidence: row.evidence,
  };
}

function mapRisk(row: any): ComplianceRisk {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    jurisdiction: row.jurisdiction,
    affectedFeature: row.affected_feature,
    severity: row.severity,
    likelihood: row.likelihood,
    impact: row.impact,
    evidence: row.evidence,
    mitigation: row.mitigation,
    ownerDepartment: row.owner_department ?? null,
    dueDate: row.due_date ? String(row.due_date).slice(0, 10) : null,
    status: row.status,
    escalated: Boolean(row.escalated),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapPrivacy(row: any): PrivacyRequest {
  return {
    id: row.id,
    reference: row.reference,
    requestType: row.request_type,
    jurisdiction: row.jurisdiction,
    receivedAt: row.received_at ? String(row.received_at).slice(0, 10) : null,
    dueAt: row.due_at ? String(row.due_at).slice(0, 10) : null,
    status: row.status,
    notes: row.notes,
    evidence: row.evidence,
  };
}

function mapVendor(row: any): Vendor {
  return {
    id: row.id,
    name: row.name,
    service: row.service,
    dataAccessed: row.data_accessed,
    dataProcessed: row.data_processed,
    jurisdictions: row.jurisdictions,
    securityDocumentation: row.security_documentation,
    privacyDocumentation: row.privacy_documentation,
    agreementStatus: row.agreement_status,
    dpaStatus: row.dpa_status,
    reviewAt: row.review_at ? String(row.review_at).slice(0, 10) : null,
    riskRating: row.risk_rating,
    notes: row.notes,
  };
}

function mapAccessibility(row: any): AccessibilityReview {
  return {
    id: row.id,
    area: row.area,
    standard: row.standard,
    findings: row.findings,
    status: row.status,
    evidence: row.evidence,
    ownerDepartment: row.owner_department ?? null,
    reviewedAt: iso(row.reviewed_at),
    nextReviewAt: row.next_review_at ? String(row.next_review_at).slice(0, 10) : null,
  };
}

/* --------------------------------------------------------------- mutations */

export async function updateComplianceItem(input: {
  id: string;
  status: string;
  evidence: string;
  remediation?: string;
  reviewDate?: string | null;
  actor: string;
}) {
  if (
    (input.status === "reviewed" || input.status === "ready_for_legal_review") &&
    !input.evidence.trim()
  )
    throw new HqPolicyError(
      "A compliance item cannot move to review without recorded evidence.",
      400,
      "evidence_required",
    );
  const { rows } = await getPool().query(
    `update hq.compliance_items
        set status=$2, evidence=$3, remediation=coalesce($4, remediation),
            review_date=coalesce($5::date, review_date),
            reviewed_at=case when $2='reviewed' then now() else reviewed_at end,
            updated_at=now()
      where id=$1 returning key`,
    [
      input.id,
      input.status,
      input.evidence.slice(0, 4000),
      input.remediation?.slice(0, 2000) ?? null,
      input.reviewDate || null,
    ],
  );
  if (!rows.length) throw new HqPolicyError("That compliance item does not exist.", 404);
  await recordAudit(input.actor, "hq.compliance.item", rows[0].key, {
    status: input.status,
    evidence: Boolean(input.evidence.trim()),
  });
  await recordActivity({
    kind: "compliance",
    actorRole: "ceo",
    summary: `Compliance item ${rows[0].key} moved to ${input.status.replaceAll("_", " ")}.`,
  });
  return { ok: true as const };
}

export async function createComplianceRisk(input: {
  title: string;
  description: string;
  category: string;
  jurisdiction: string;
  affectedFeature: string;
  severity: string;
  likelihood: string;
  impact: string;
  evidence: string;
  mitigation: string;
  ownerDepartment: DepartmentSlug | null;
  dueDate: string | null;
  actor: string;
}) {
  const escalated = ["high", "critical"].includes(input.severity);
  const { rows } = await getPool().query(
    `insert into hq.compliance_risks
      (title,description,category,jurisdiction,affected_feature,severity,likelihood,impact,
       evidence,mitigation,owner_department,due_date,escalated)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
    [
      input.title,
      input.description,
      input.category,
      input.jurisdiction,
      input.affectedFeature,
      input.severity,
      input.likelihood,
      input.impact,
      input.evidence,
      input.mitigation,
      input.ownerDepartment,
      input.dueDate,
      escalated,
    ],
  );
  await recordAudit(input.actor, "hq.compliance.risk.create", rows[0].id, {
    severity: input.severity,
    escalated,
  });
  await recordActivity({
    kind: "compliance_risk",
    actorRole: "ceo",
    summary: `Compliance risk recorded: ${input.title}.`,
    metadata: { severity: input.severity, escalated },
  });
  return { id: rows[0].id as string, escalated };
}

export async function updateComplianceRisk(input: {
  id: string;
  status: string;
  mitigation?: string;
  escalated?: boolean;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `update hq.compliance_risks
        set status=$2, mitigation=coalesce($3, mitigation),
            escalated=coalesce($4, escalated), updated_at=now()
      where id=$1 returning title`,
    [input.id, input.status, input.mitigation?.slice(0, 4000) ?? null, input.escalated ?? null],
  );
  if (!rows.length) throw new HqPolicyError("That risk does not exist.", 404);
  await recordAudit(input.actor, "hq.compliance.risk.update", input.id, {
    status: input.status,
    escalated: input.escalated ?? null,
  });
  return { ok: true as const };
}

export async function updateLegalDocument(input: {
  id: string;
  nextReviewAt?: string | null;
  notes?: string;
  evidence?: string;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `update hq.legal_documents
        set next_review_at=coalesce($2::date, next_review_at),
            notes=coalesce($3, notes), evidence=coalesce($4, evidence), updated_at=now()
      where id=$1 returning key`,
    [input.id, input.nextReviewAt || null, input.notes?.slice(0, 4000) ?? null, input.evidence?.slice(0, 4000) ?? null],
  );
  if (!rows.length) throw new HqPolicyError("That document does not exist.", 404);
  await recordAudit(input.actor, "hq.legal.document.update", rows[0].key, {});
  return { ok: true as const };
}

/**
 * Publishing is an external action. HQ records the request; the CEO decision is
 * captured by the approval queue, and publication remains outside HQ.
 */
export async function requestLegalPublication(input: {
  documentId: string;
  note: string;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `select id,key,name,version,publication_status from hq.legal_documents where id=$1`,
    [input.documentId],
  );
  const document = rows[0];
  if (!document) throw new HqPolicyError("That document does not exist.", 404);
  const { rows: approvals } = await getPool().query(
    `insert into hq.approvals
      (kind,title,summary,payload,benefit,risks,cost_implication,dependencies,
       recommended_decision,deadline)
     values ('legal_policy',$1,$2,$3,$4,$5,$6,$7,$8,now() + interval '14 days')
     returning id`,
    [
      `Publish ${document.name}`,
      input.note,
      JSON.stringify({ documentId: document.id, documentKey: document.key, version: document.version }),
      "Publishes an approved policy version for customers and visitors.",
      "Publishing an unreviewed policy can create legal exposure. Qualified legal review is required.",
      "No spend requested. HQ has a $0 budget.",
      "CEO approval and qualified legal review.",
      "Approve only after counsel review. HQ does not publish the document itself.",
    ],
  );
  await recordAudit(input.actor, "hq.legal.publication.request", document.key, {
    approvalId: approvals[0].id,
  });
  await recordActivity({
    kind: "legal_approval",
    actorRole: "ceo",
    summary: `Publication approval requested for ${document.name}.`,
    metadata: { approvalId: approvals[0].id },
  });
  return { approvalId: approvals[0].id as string };
}

export async function reviewRegulatoryUpdate(input: {
  id: string;
  reviewStatus: "in_review" | "reviewed" | "dismissed";
  developmentType?: string;
  effectiveDate?: string | null;
  transitionDate?: string | null;
  riskLevel?: string;
  applicability?: string;
  recommendedAction?: string;
  responsibleDepartment?: DepartmentSlug | null;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `update hq.regulatory_updates
        set review_status=$2, applicability=coalesce($3, applicability),
            recommended_action=coalesce($4, recommended_action),
            responsible_department=coalesce($5, responsible_department),
            development_type=coalesce($6, development_type),
            effective_date=coalesce($7::date, effective_date),
            transition_date=coalesce($8::date, transition_date),
            risk_level=coalesce($9, risk_level),
            verified_at=case when $2='reviewed' then now() else verified_at end
      where id=$1 returning title`,
    [
      input.id,
      input.reviewStatus,
      input.applicability?.slice(0, 4000) ?? null,
      input.recommendedAction?.slice(0, 4000) ?? null,
      input.responsibleDepartment ?? null,
      input.developmentType ?? null,
      input.effectiveDate || null,
      input.transitionDate || null,
      input.riskLevel ?? null,
    ],
  );
  if (!rows.length) throw new HqPolicyError("That regulatory record does not exist.", 404);
  await recordAudit(input.actor, "hq.legal.update.review", input.id, {
    reviewStatus: input.reviewStatus,
  });
  return { ok: true as const };
}

export async function addPrivacyRequest(input: {
  reference: string;
  requestType: string;
  jurisdiction: string;
  dueAt: string | null;
  notes: string;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `insert into hq.privacy_requests(reference,request_type,jurisdiction,due_at,notes)
     values ($1,$2,$3,$4,$5) returning id`,
    [input.reference, input.requestType, input.jurisdiction, input.dueAt, input.notes],
  );
  await recordAudit(input.actor, "hq.privacy.request", input.reference, {
    type: input.requestType,
  });
  await recordActivity({
    kind: "privacy_request",
    actorRole: "ceo",
    summary: `Privacy ${input.requestType} request ${input.reference} recorded.`,
  });
  return { id: rows[0].id as string };
}

export async function updatePrivacyRequest(input: {
  id: string;
  status: string;
  notes?: string;
  evidence?: string;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `update hq.privacy_requests
        set status=$2, notes=coalesce($3,notes), evidence=coalesce($4,evidence), updated_at=now()
      where id=$1 returning reference`,
    [input.id, input.status, input.notes?.slice(0, 4000) ?? null, input.evidence?.slice(0, 4000) ?? null],
  );
  if (!rows.length) throw new HqPolicyError("That privacy request does not exist.", 404);
  await recordAudit(input.actor, "hq.privacy.update", rows[0].reference, {
    status: input.status,
  });
  return { ok: true as const };
}

export async function updateVendor(input: {
  id: string;
  dpaStatus: string;
  securityDocumentation: string;
  privacyDocumentation: string;
  agreementStatus: string;
  reviewAt: string | null;
  notes: string;
  actor: string;
}) {
  const { rows } = await getPool().query(
    `update hq.vendors
        set dpa_status=$2, security_documentation=$3, privacy_documentation=$4,
            agreement_status=$5, review_at=$6, notes=$7, updated_at=now()
      where id=$1 returning name`,
    [
      input.id,
      input.dpaStatus,
      input.securityDocumentation,
      input.privacyDocumentation,
      input.agreementStatus,
      input.reviewAt,
      input.notes.slice(0, 4000),
    ],
  );
  if (!rows.length) throw new HqPolicyError("That vendor does not exist.", 404);
  await recordAudit(input.actor, "hq.vendor.update", rows[0].name, {
    dpaStatus: input.dpaStatus,
  });
  return { ok: true as const };
}

export async function updateAccessibilityReview(input: {
  id: string;
  status: string;
  findings?: string;
  evidence?: string;
  nextReviewAt?: string | null;
  actor: string;
}) {
  if (input.status === "verified" && !input.evidence?.trim())
    throw new HqPolicyError(
      "An accessibility review cannot be verified without recorded evidence.",
      400,
      "evidence_required",
    );
  const { rows } = await getPool().query(
    `update hq.accessibility_reviews
        set status=$2, findings=coalesce($3,findings), evidence=coalesce($4,evidence),
            next_review_at=coalesce($5::date,next_review_at),
            reviewed_at=case when $2 in ('remediated','verified') then now() else reviewed_at end
      where id=$1 returning area`,
    [
      input.id,
      input.status,
      input.findings?.slice(0, 8000) ?? null,
      input.evidence?.slice(0, 8000) ?? null,
      input.nextReviewAt || null,
    ],
  );
  if (!rows.length) throw new HqPolicyError("That accessibility review does not exist.", 404);
  await recordAudit(input.actor, "hq.accessibility.update", rows[0].area, {
    status: input.status,
  });
  return { ok: true as const };
}

/* --------------------------------------------------------------- monitoring */

function textEvidence(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
}

/**
 * Check due authoritative sources and record what actually happened. A content
 * change creates a review item; it is never characterised as a legal requirement
 * by this code.
 */
export async function runRegulatoryMonitor(options?: { limit?: number; actor?: string }) {
  const limit = Math.min(5, Math.max(1, options?.limit ?? 2));
  const { rows: sources } = await getPool().query(
    `select id,key,name,url from hq.regulatory_sources
      where enabled
        and (last_checked_at is null
             or last_checked_at < now() - (cadence_hours || ' hours')::interval)
      order by last_checked_at nulls first limit $1`,
    [limit],
  );
  let checked = 0;
  let changed = 0;
  let failed = 0;
  for (const source of sources) {
    checked += 1;
    try {
      const response = await fetch(source.url, {
        headers: {
          "User-Agent": "ZenvioHQ-ComplianceMonitor/1.0 (+https://gozenvio.com)",
          Accept: "text/html,application/json;q=0.9,*/*;q=0.5",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(15000),
        cache: "no-store",
      });
      const body = (await response.text()).slice(0, 400000);
      const hash = createHash("sha256").update(body).digest("hex");
      const previous = await getPool().query(
        `select content_hash from hq.regulatory_checks
          where source_id=$1 and content_hash is not null
          order by checked_at desc limit 1`,
        [source.id],
      );
      const prior = previous.rows[0]?.content_hash as string | undefined;
      // Failed responses never become a baseline: a later success must not be
      // misreported as a change against a 404 or blocked page.
      const didChange = Boolean(response.ok && prior && prior !== hash);
      await getPool().query(
        `insert into hq.regulatory_checks(source_id,http_status,content_hash,changed,note,evidence)
         values ($1,$2,$3,$4,$5,$6)`,
        [
          source.id,
          response.status,
          response.ok ? hash : null,
          didChange,
          response.ok
            ? prior
              ? didChange
                ? "Content changed since the previous check."
                : "No content change since the previous check."
              : "Initial baseline captured."
            : `Source returned HTTP ${response.status}.`,
          textEvidence(body),
        ],
      );
      await getPool().query(
        `update hq.regulatory_sources
            set last_checked_at=now(), last_status=$2, last_error=null where id=$1`,
        [
          source.id,
          response.ok ? (didChange ? "changed" : prior ? "unchanged" : "ok") : "failed",
        ],
      );
      if (didChange) {
        changed += 1;
        await getPool().query(
          `insert into hq.regulatory_updates
            (source_id,title,jurisdiction,development_type,summary,applicability,
             risk_level,recommended_action,responsible_department,review_status,
             source_url,evidence_excerpt,content_hash)
           select $1, $2 || ' — source content changed', jurisdiction, 'source_change',
                  'The monitored page changed since the previous check. No legal characterisation has been made; review the official source before relying on it.',
                  'Not assessed. Human review required.', 'medium',
                  'Review the source change and record applicability, effective date and required action.',
                  'legal', 'needs_review', $3, $4, $5
             from hq.regulatory_sources where id=$1
           on conflict (source_id,content_hash) do nothing`,
          [source.id, source.name, source.url, textEvidence(body), hash],
        );
      }
      if (!response.ok) failed += 1;
    } catch (error) {
      failed += 1;
      const message =
        error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 240) : "fetch failed";
      await getPool().query(
        `insert into hq.regulatory_checks(source_id,http_status,changed,note)
         values ($1,null,false,$2)`,
        [source.id, `Source could not be verified. ${message}`],
      );
      await getPool().query(
        `update hq.regulatory_sources
            set last_checked_at=now(), last_status='failed', last_error=$2 where id=$1`,
        [source.id, message],
      );
    }
  }
  if (checked)
    await recordActivity({
      kind: "regulatory_monitor",
      actorRole: "system",
      summary: `Regulatory monitor checked ${checked} source${checked === 1 ? "" : "s"}; ${changed} change${changed === 1 ? "" : "s"}; ${failed} failed.`,
      metadata: { checked, changed, failed },
    });
  return { checked, changed, failed, actor: options?.actor || "scheduled worker" };
}

export async function complianceToolSummary() {
  const snapshot = await legalSnapshot();
  return snapshot;
}
