"use client";
import Link from "next/link";
import { useState } from "react";
import { hqPost } from "./client";
import type {
  AccessibilityReview,
  ComplianceItem,
  ComplianceRisk,
  LegalDocument,
  LegalSnapshot,
  PrivacyRequest,
  RegulatorySource,
  RegulatoryUpdate,
  Vendor,
} from "@/lib/hq/legal";
import type { LegalPayload } from "./types";
import {
  HqBadge,
  HqEmpty,
  HqFlash,
  HqHeading,
  HqPanel,
  HqStatus,
  HqTime,
  useAction,
} from "./ui";

const severities = ["low", "medium", "high", "critical"] as const;
const riskTone = (value: string) =>
  value === "critical" ? "danger" : value === "high" ? "warning" : value === "medium" ? "info" : "neutral";
const departmentOptions = [
  "marketing",
  "operations",
  "technology",
  "finance",
  "legal",
] as const;

export function LegalView({
  data,
  reload,
}: {
  data: LegalPayload;
  reload: () => Promise<void>;
}) {
  const { legal } = data;
  const action = useAction();
  const s = legal.summary;

  return (
    <>
      <HqHeading
        eyebrow="Legal & Compliance"
        title="Compliance operations"
        description="Regulatory sources, policies, privacy work and the risk register. Records cite their source; a model never declares what the law is."
        actions={
          <>
            <HqStatus
              status="idle"
              label={`${s.checked24h} sources checked in 24h`}
              tone={s.failedSources ? "warning" : "success"}
            />
            <button
              type="button"
              className="hq-button"
              disabled={action.pending === "monitor"}
              onClick={() =>
                action.run(
                  "monitor",
                  async () => {
                    const result = await hqPost<{ result: { checked: number; changed: number; failed: number } }>({
                      action: "monitor",
                      limit: 2,
                    });
                    await reload();
                    action.setNotice(
                      `Checked ${result.result.checked} source(s): ${result.result.changed} changed, ${result.result.failed} failed.`,
                    );
                  },
                  undefined,
                )
              }
            >
              {action.pending === "monitor" ? "Checking sources…" : "Check sources now"}
            </button>
          </>
        }
      />

      {s.highRisks > 0 && (
        <div className="hq-banner warning" role="alert">
          <div>
            <b>{s.highRisks} high or critical compliance risk{s.highRisks === 1 ? "" : "s"} open.</b>
            <p>
              High-risk items are escalated to the CEO. Qualified legal counsel is required
              for material determinations; HQ records risk, it does not resolve it.
            </p>
          </div>
          <Link className="hq-link" href="#risk-register">Review risks</Link>
        </div>
      )}

      <div className="hq-kpis">
        {[
          ["Sources", `${s.checked24h}/${s.sources}`, `${s.neverChecked} never checked · ${s.failedSources} failed`],
          ["Awaiting review", s.updatesNeedingReview, `${s.upcomingEffective} effective dates in 90 days`],
          ["Open risks", s.openRisks, `${s.highRisks} high/critical · ${s.escalatedRisks} escalated`],
          ["Checklist", `${s.checklistReviewed}/${s.checklistTotal}`, `${s.policiesReviewRequired} policies need review · ${s.policiesMissing} missing`],
          ["Privacy", s.privacyOpen, "Open requests"],
          ["Accessibility", s.accessibilityOpen, "Reviews not verified"],
        ].map(([label, value, detail]) => (
          <article className="hq-kpi" key={String(label)}>
            <div className="hq-kpi-top"><span>{label}</span></div>
            <strong>{value}</strong>
            <p>{detail}</p>
          </article>
        ))}
      </div>

      <div className="hq-chip-row">
        {[
          ["#regulatory", "Regulatory monitor"],
          ["#risk-register", "Risk register"],
          ["#compliance-reports", "Reports"],
        ].map(([href, label]) => (
          <a key={href} className="hq-example" href={href}>{label}</a>
        ))}
      </div>
      <HqFlash error={action.error} notice={action.notice} />

      <RegulatorySection legal={legal} reload={reload} />
      <SourcesSection sources={legal.sources} reload={reload} />
      <PolicySection documents={legal.documents} reload={reload} />
      <ChecklistSection items={legal.checklist} reload={reload} />
      <RiskRegister risks={legal.risks} reload={reload} />
      <PrivacySection requests={legal.privacy} reload={reload} />
      <VendorSection vendors={legal.vendors} reload={reload} />
      <AccessibilitySection reviews={legal.accessibility} reload={reload} />
      <ComplianceReports legal={legal} reload={reload} />
    </>
  );
}

function SectionHead({ id, title, description }: { id: string; title: string; description: string }) {
  return (
    <div id={id} style={{ scrollMarginTop: 20 }}>
      <h2 style={{ margin: "0 0 4px", fontSize: 16 }}>{title}</h2>
      <p className="hq-muted" style={{ margin: 0 }}>{description}</p>
    </div>
  );
}

function RegulatorySection({
  legal,
  reload,
}: {
  legal: LegalSnapshot;
  reload: () => Promise<void>;
}) {
  return (
    <HqPanel flush>
      <div className="hq-panel-body">
        <SectionHead
          id="regulatory"
          title="Regulatory monitor"
          description="A content change is not a legal determination. Every change is stored with its source and needs human review."
        />
      </div>
      {legal.updates.length ? (
        <div className="hq-table-wrap">
          <table className="hq-table">
            <thead>
              <tr>
                <th>Development</th>
                <th>Type</th>
                <th>Dates</th>
                <th>Risk</th>
                <th>Review</th>
              </tr>
            </thead>
            <tbody>
              {legal.updates.map((update) => (
                <UpdateRow key={update.id} update={update} reload={reload} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="hq-panel-body">
          <HqEmpty icon="shield" title="No regulatory records">
            Run the monitor to capture a baseline from the configured official sources.
          </HqEmpty>
        </div>
      )}
    </HqPanel>
  );
}

function UpdateRow({ update, reload }: { update: RegulatoryUpdate; reload: () => Promise<void> }) {
  const action = useAction();
  const [status, setStatus] = useState(update.reviewStatus);
  const [developmentType, setDevelopmentType] = useState(update.developmentType);
  const [riskLevel, setRiskLevel] = useState(update.riskLevel);
  const [effectiveDate, setEffectiveDate] = useState(update.effectiveDate || "");
  const [transitionDate, setTransitionDate] = useState(update.transitionDate || "");
  const [applicability, setApplicability] = useState(update.applicability);
  const [next, setNext] = useState(update.recommendedAction);

  return (
    <tr>
      <td className="hq-cell-wrap">
        <b>{update.title}</b>
        {update.sourceName ? <span className="hq-cell-note">{update.sourceName}</span> : null}
        <span className="hq-cell-note">{update.summary}</span>
        {update.sourceUrl ? (
          <a className="hq-link" href={update.sourceUrl} target="_blank" rel="noreferrer noopener">
            Official source
          </a>
        ) : null}
        {update.evidenceExcerpt ? (
          <details className="hq-report" style={{ marginTop: 6 }}>
            <summary><span>Saved evidence</span></summary>
            <p className="hq-cell-note" style={{ padding: "0 12px 10px" }}>{update.evidenceExcerpt}</p>
          </details>
        ) : null}
      </td>
      <td>
        <HqBadge tone={update.developmentType === "source_change" ? "neutral" : "info"}>
          {update.developmentType.replaceAll("_", " ")}
        </HqBadge>
        <span className="hq-cell-note">{update.jurisdiction}</span>
      </td>
      <td>
        <span className="hq-cell-note">Published {update.publicationDate || "not recorded"}</span>
        <span className="hq-cell-note">Effective {update.effectiveDate || "not recorded"}</span>
        <span className="hq-cell-note">Verified <HqTime value={update.verifiedAt} /></span>
      </td>
      <td><HqBadge tone={riskTone(update.riskLevel)}>{update.riskLevel}</HqBadge></td>
      <td>
        <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label={`Review status for ${update.title}`}>
          <option value="needs_review">Needs review</option>
          <option value="in_review">In review</option>
          <option value="reviewed">Reviewed</option>
          <option value="dismissed">Dismissed</option>
        </select>
        <select
          value={developmentType}
          onChange={(event) => setDevelopmentType(event.target.value)}
          aria-label={`Development type for ${update.title}`}
          style={{ marginTop: 5, width: "100%" }}
        >
          {[
            "source_change",
            "enacted",
            "proposed",
            "final_rule",
            "guidance",
            "enforcement",
            "court",
            "industry",
          ].map((value) => (
            <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
          ))}
        </select>
        <select
          value={riskLevel}
          onChange={(event) => setRiskLevel(event.target.value)}
          aria-label={`Risk level for ${update.title}`}
          style={{ marginTop: 5, width: "100%" }}
        >
          {["low", "medium", "high", "critical"].map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
        <label className="hq-cell-note" style={{ display: "block", marginTop: 5 }}>
          Effective date
          <input
            type="date"
            value={effectiveDate}
            onChange={(event) => setEffectiveDate(event.target.value)}
            aria-label={`Effective date for ${update.title}`}
            style={{ width: "100%" }}
          />
        </label>
        <label className="hq-cell-note" style={{ display: "block", marginTop: 5 }}>
          Transition / enforcement date
          <input
            type="date"
            value={transitionDate}
            onChange={(event) => setTransitionDate(event.target.value)}
            aria-label={`Transition date for ${update.title}`}
            style={{ width: "100%" }}
          />
        </label>
        <input
          value={applicability}
          onChange={(event) => setApplicability(event.target.value)}
          placeholder="Applicability to Zenvio"
          aria-label={`Applicability for ${update.title}`}
          style={{ marginTop: 5, width: "100%" }}
        />
        <input
          value={next}
          onChange={(event) => setNext(event.target.value)}
          placeholder="Recommended action"
          aria-label={`Recommended action for ${update.title}`}
          style={{ marginTop: 5, width: "100%" }}
        />
        <button
          type="button"
          className="hq-button sm"
          style={{ marginTop: 5 }}
          disabled={action.pending === update.id}
          onClick={() =>
            action.run(
              update.id,
              async () => {
                await hqPost({
                  action: "regulatory-review",
                  id: update.id,
                  reviewStatus: status,
                  developmentType,
                  riskLevel,
                  effectiveDate: effectiveDate || null,
                  transitionDate: transitionDate || null,
                  applicability,
                  recommendedAction: next,
                });
                await reload();
              },
              "Regulatory record updated.",
            )
          }
        >
          Save review
        </button>
        <HqFlash error={action.error} notice={action.notice} />
      </td>
    </tr>
  );
}

function SourcesSection({
  sources,
  reload,
}: {
  sources: RegulatorySource[];
  reload: () => Promise<void>;
}) {
  return (
    <HqPanel
      title="Monitored sources"
      description="Official sources with a cadence. A failed fetch is recorded as failed; monitoring coverage is never claimed as complete."
      flush
    >
      <div className="hq-table-wrap">
        <table className="hq-table">
          <thead>
            <tr>
              <th>Source</th>
              <th>Jurisdiction</th>
              <th>Cadence</th>
              <th>Last check</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((source) => (
              <tr key={source.id}>
                <td>
                  <a className="hq-link" href={source.url} target="_blank" rel="noreferrer noopener">
                    {source.name}
                  </a>
                  <span className="hq-cell-note">{source.authority}</span>
                </td>
                <td>{source.jurisdiction}</td>
                <td>{source.cadenceHours}h</td>
                <td><HqTime value={source.lastCheckedAt} /></td>
                <td>
                  <HqBadge
                    tone={
                      source.lastStatus === "failed"
                        ? "danger"
                        : source.lastStatus === "changed"
                          ? "warning"
                          : source.lastStatus === "never"
                            ? "neutral"
                            : "success"
                    }
                  >
                    {source.lastStatus}
                  </HqBadge>
                  {source.lastError ? <span className="hq-cell-danger">{source.lastError}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="hq-panel-body">
        <button type="button" className="hq-button sm" onClick={() => void reload()}>
          Refresh register
        </button>
        <p className="hq-muted">
          Monitoring covers only these configured sources. It is not a complete legal
          surveillance system and can miss state, local or industry requirements.
        </p>
      </div>
    </HqPanel>
  );
}

function PolicySection({
  documents,
  reload,
}: {
  documents: LegalDocument[];
  reload: () => Promise<void>;
}) {
  return (
    <HqPanel
      title="Policy library"
      description="Version, review and publication status are separate. HQ cannot publish or activate a policy."
      flush
    >
      <div className="hq-table-wrap">
        <table className="hq-table">
          <thead>
            <tr>
              <th>Document</th>
              <th>Version</th>
              <th>Approval</th>
              <th>Publication</th>
              <th>Review</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {documents.map((document) => (
              <DocumentRow key={document.id} document={document} reload={reload} />
            ))}
          </tbody>
        </table>
      </div>
    </HqPanel>
  );
}

function DocumentRow({
  document,
  reload,
}: {
  document: LegalDocument;
  reload: () => Promise<void>;
}) {
  const action = useAction();
  const [nextReview, setNextReview] = useState(document.nextReviewAt || "");
  const [note, setNote] = useState("");

  return (
    <tr>
      <td>
        <b>{document.name}</b>
        <span className="hq-cell-note">{document.jurisdiction} · {document.docType}</span>
        {document.evidence ? <span className="hq-cell-note">Evidence: {document.evidence}</span> : null}
        {document.notes ? <span className="hq-cell-note">{document.notes}</span> : null}
      </td>
      <td>{document.version}</td>
      <td>
        <HqBadge tone={document.approvalStatus === "approved" ? "success" : document.approvalStatus === "missing" ? "danger" : "warning"}>
          {document.approvalStatus.replaceAll("_", " ")}
        </HqBadge>
      </td>
      <td>
        <HqBadge tone={document.publicationStatus === "published" ? "info" : "neutral"}>
          {document.publicationStatus.replaceAll("_", " ")}
        </HqBadge>
      </td>
      <td>
        <input
          type="date"
          value={nextReview}
          onChange={(event) => setNextReview(event.target.value)}
          aria-label={`Next review for ${document.name}`}
        />
        <span className="hq-cell-note">Last reviewed {document.lastReviewedAt || "never"}</span>
        <button
          type="button"
          className="hq-button sm"
          style={{ marginTop: 5 }}
          onClick={() =>
            action.run(
              `review-${document.id}`,
              async () => {
                await hqPost({
                  action: "legal-doc-update",
                  id: document.id,
                  nextReviewAt: nextReview || null,
                });
                await reload();
              },
              "Review date updated.",
            )
          }
        >
          Save date
        </button>
      </td>
      <td>
        <details className="hq-report">
          <summary><span>Request publication</span></summary>
          <div style={{ padding: "10px 12px" }}>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              placeholder="Why this version is ready. State that counsel has reviewed it."
              aria-label={`Publication note for ${document.name}`}
            />
            <button
              type="button"
              className="hq-button sm"
              disabled={action.pending === `publish-${document.id}`}
              onClick={() =>
                action.run(
                  `publish-${document.id}`,
                  async () => {
                    await hqPost({ action: "legal-publish", id: document.id, note });
                    setNote("");
                    await reload();
                  },
                  "Publication approval requested. HQ will not publish the document.",
                )
              }
            >
              Send to approvals
            </button>
          </div>
        </details>
        <HqFlash error={action.error} notice={action.notice} />
      </td>
    </tr>
  );
}

function ChecklistSection({
  items,
  reload,
}: {
  items: ComplianceItem[];
  reload: () => Promise<void>;
}) {
  const reviewed = items.filter((item) => item.status === "reviewed").length;
  return (
    <HqPanel
      title="Compliance checklist"
      description={`${reviewed} of ${items.length} reviewed. Evidence is required before an item can reach legal review.`}
      flush
    >
      <div className="hq-table-wrap">
        <table className="hq-table">
          <thead>
            <tr>
              <th>Requirement</th>
              <th>Risk</th>
              <th>Owner</th>
              <th>Status & evidence</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <ChecklistRow key={item.id} item={item} reload={reload} />
            ))}
          </tbody>
        </table>
      </div>
    </HqPanel>
  );
}

function ChecklistRow({ item, reload }: { item: ComplianceItem; reload: () => Promise<void> }) {
  const action = useAction();
  const [status, setStatus] = useState(item.status);
  const [evidence, setEvidence] = useState(item.evidence);
  const statuses = [
    "not_reviewed",
    "in_progress",
    "needs_attention",
    "evidence_required",
    "ready_for_legal_review",
    "reviewed",
    "not_applicable",
  ];

  return (
    <tr>
      <td className="hq-cell-wrap">
        <b>{item.requirement}</b>
        <span className="hq-cell-note">{item.jurisdiction}</span>
        <span className="hq-cell-note">Evidence needed: {item.evidenceNeeded}</span>
      </td>
      <td><HqBadge tone={riskTone(item.riskLevel)}>{item.riskLevel}</HqBadge></td>
      <td>{item.department || "—"}</td>
      <td>
        <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label={`Status for ${item.requirement}`}>
          {statuses.map((value) => (
            <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
          ))}
        </select>
        <textarea
          value={evidence}
          onChange={(event) => setEvidence(event.target.value)}
          rows={2}
          placeholder="Evidence reference or finding (required for review)"
          aria-label={`Evidence for ${item.requirement}`}
          style={{ marginTop: 5, width: "100%" }}
        />
        <button
          type="button"
          className="hq-button sm"
          style={{ marginTop: 5 }}
          disabled={action.pending === item.id}
          onClick={() =>
            action.run(
              item.id,
              async () => {
                await hqPost({ action: "compliance-item", id: item.id, status, evidence });
                await reload();
              },
              "Checklist item updated.",
            )
          }
        >
          Save
        </button>
        <HqFlash error={action.error} notice={action.notice} />
      </td>
    </tr>
  );
}

export function RiskRegister({
  risks,
  reload,
}: {
  risks: ComplianceRisk[];
  reload: () => Promise<void>;
}) {
  return (
    <div id="risk-register" style={{ scrollMarginTop: 20 }}>
      <HqPanel
        title="Compliance risk register"
        description="High and critical risks are escalated automatically. Closing a risk is a CEO decision."
        flush
      >
        {risks.length ? (
          <div className="hq-table-wrap">
            <table className="hq-table">
              <thead>
                <tr>
                  <th>Risk</th>
                  <th>Severity</th>
                  <th>Owner / due</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {risks.map((risk) => (
                  <RiskRow key={risk.id} risk={risk} reload={reload} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="hq-panel-body">
            <HqEmpty icon="shield" title="No risks recorded" />
          </div>
        )}
      </HqPanel>
      <NewRisk reload={reload} />
    </div>
  );
}

function RiskRow({ risk, reload }: { risk: ComplianceRisk; reload: () => Promise<void> }) {
  const action = useAction();
  const [status, setStatus] = useState(risk.status);
  const [mitigation, setMitigation] = useState(risk.mitigation);

  return (
    <tr>
      <td className="hq-cell-wrap">
        <b>{risk.title}</b>
        <span className="hq-cell-note">{risk.description}</span>
        {risk.evidence ? <span className="hq-cell-note">Evidence: {risk.evidence}</span> : null}
        {risk.escalated ? <span className="hq-cell-danger">Escalated to CEO</span> : null}
      </td>
      <td>
        <HqBadge tone={riskTone(risk.severity)}>{risk.severity}</HqBadge>
        <span className="hq-cell-note">Likelihood: {risk.likelihood}</span>
      </td>
      <td>
        {risk.ownerDepartment || "unassigned"}
        <span className="hq-cell-note">Due {risk.dueDate || "not set"}</span>
      </td>
      <td>
        <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label={`Status for ${risk.title}`}>
          {["open", "mitigating", "accepted", "closed"].map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
        <textarea
          value={mitigation}
          onChange={(event) => setMitigation(event.target.value)}
          rows={2}
          placeholder="Mitigation"
          aria-label={`Mitigation for ${risk.title}`}
          style={{ marginTop: 5, width: "100%" }}
        />
        <button
          type="button"
          className="hq-button sm"
          style={{ marginTop: 5 }}
          disabled={action.pending === risk.id}
          onClick={() =>
            action.run(
              risk.id,
              async () => {
                await hqPost({ action: "risk-update", id: risk.id, status, mitigation });
                await reload();
              },
              "Risk updated.",
            )
          }
        >
          Save
        </button>
        <HqFlash error={action.error} notice={action.notice} />
      </td>
    </tr>
  );
}

function NewRisk({ reload }: { reload: () => Promise<void> }) {
  const action = useAction();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState("medium");
  const [likelihood, setLikelihood] = useState("possible");
  const [owner, setOwner] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [evidence, setEvidence] = useState("");

  return (
    <details className="hq-report">
      <summary><span>Record a new risk</span><small>Escalates high and critical</small></summary>
      <form
        className="hq-form"
        style={{ padding: "12px 14px" }}
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(
            "risk",
            async () => {
              await hqPost({
                action: "risk-add",
                title,
                description,
                severity,
                likelihood,
                ownerDepartment: owner || null,
                dueDate: dueDate || null,
                evidence,
                category: "compliance",
                jurisdiction: "United States",
              });
              setTitle("");
              setDescription("");
              setEvidence("");
              setDueDate("");
              await reload();
            },
            "Risk recorded.",
          );
        }}
      >
        <div className="hq-form-grid">
          <label className="hq-field">
            <span>Risk</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} required />
          </label>
          <label className="hq-field">
            <span>Severity</span>
            <select value={severity} onChange={(event) => setSeverity(event.target.value)}>
              {severities.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="hq-field">
            <span>Likelihood</span>
            <select value={likelihood} onChange={(event) => setLikelihood(event.target.value)}>
              {["unlikely", "possible", "likely"].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="hq-field">
            <span>Owner</span>
            <select value={owner} onChange={(event) => setOwner(event.target.value)}>
              <option value="">Unassigned</option>
              {departmentOptions.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="hq-field">
            <span>Due date</span>
            <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          </label>
        </div>
        <label className="hq-field">
          <span>Description and evidence</span>
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={2} />
        </label>
        <label className="hq-field">
          <span>Evidence reference</span>
          <input value={evidence} onChange={(event) => setEvidence(event.target.value)} />
        </label>
        <HqFlash error={action.error} notice={action.notice} />
        <div className="hq-form-actions">
          <button className="hq-button primary" type="submit" disabled={action.pending === "risk"}>
            Record risk
          </button>
        </div>
      </form>
    </details>
  );
}

function PrivacySection({
  requests,
  reload,
}: {
  requests: PrivacyRequest[];
  reload: () => Promise<void>;
}) {
  return (
    <HqPanel
      title="Privacy center"
      description="Reference-only tracking. No customer identity is stored here; fulfilment happens in the protected operational system."
      flush
    >
      <div className="hq-table-wrap">
        <table className="hq-table">
          <thead>
            <tr>
              <th>Reference</th>
              <th>Type</th>
              <th>Received / due</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {requests.length ? requests.map((request) => (
              <PrivacyRow key={request.id} request={request} reload={reload} />
            )) : (
              <tr><td colSpan={4}>No privacy requests recorded.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="hq-panel-body">
        <NewPrivacy reload={reload} />
        <p className="hq-muted">
          Request intake is not connected to a customer form. Do not weaken identity
          verification to meet a deadline.
        </p>
      </div>
    </HqPanel>
  );
}

function PrivacyRow({ request, reload }: { request: PrivacyRequest; reload: () => Promise<void> }) {
  const action = useAction();
  const [status, setStatus] = useState(request.status);
  return (
    <tr>
      <td><b>{request.reference}</b></td>
      <td>{request.requestType}</td>
      <td>{request.receivedAt || "—"}<span className="hq-cell-note">Due {request.dueAt || "not set"}</span></td>
      <td>
        <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label={`Status for ${request.reference}`}>
          {["received", "verifying", "in_progress", "completed", "denied"].map((value) => (
            <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
          ))}
        </select>
        <button
          type="button"
          className="hq-button sm"
          style={{ marginLeft: 6 }}
          onClick={() =>
            action.run(
              request.id,
              async () => {
                await hqPost({ action: "privacy-update", id: request.id, status });
                await reload();
              },
              "Privacy request updated.",
            )
          }
        >
          Save
        </button>
        <HqFlash error={action.error} notice={action.notice} />
      </td>
    </tr>
  );
}

function NewPrivacy({ reload }: { reload: () => Promise<void> }) {
  const action = useAction();
  const [reference, setReference] = useState("");
  const [requestType, setRequestType] = useState("access");
  const [dueAt, setDueAt] = useState("");
  return (
    <details className="hq-report">
      <summary><span>Record a privacy request</span><small>Reference only</small></summary>
      <form
        className="hq-form"
        style={{ padding: "12px 14px" }}
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(
            "privacy",
            async () => {
              await hqPost({
                action: "privacy-add",
                reference,
                requestType,
                dueAt: dueAt || null,
              });
              setReference("");
              setDueAt("");
              await reload();
            },
            "Privacy request recorded.",
          );
        }}
      >
        <div className="hq-form-grid">
          <label className="hq-field">
            <span>Internal reference</span>
            <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="PRIV-2026-001" required />
          </label>
          <label className="hq-field">
            <span>Type</span>
            <select value={requestType} onChange={(event) => setRequestType(event.target.value)}>
              {["access", "deletion", "correction", "consent", "incident"].map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="hq-field">
            <span>Due date</span>
            <input type="date" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
          </label>
        </div>
        <HqFlash error={action.error} notice={action.notice} />
        <div className="hq-form-actions">
          <button className="hq-button sm" type="submit" disabled={action.pending === "privacy"}>
            Record request
          </button>
        </div>
      </form>
    </details>
  );
}

function VendorSection({
  vendors,
  reload,
}: {
  vendors: Vendor[];
  reload: () => Promise<void>;
}) {
  return (
    <HqPanel
      title="Vendor compliance"
      description="Processor inventory. 'Unverified' means no document has been checked — it is not a clean bill of health."
      flush
    >
      <div className="hq-table-wrap">
        <table className="hq-table">
          <thead>
            <tr>
              <th>Vendor</th>
              <th>Data</th>
              <th>Agreement</th>
              <th>DPA</th>
              <th>Risk / review</th>
            </tr>
          </thead>
          <tbody>
            {vendors.map((vendor) => (
              <VendorRow key={vendor.id} vendor={vendor} reload={reload} />
            ))}
          </tbody>
        </table>
      </div>
    </HqPanel>
  );
}

function VendorRow({ vendor, reload }: { vendor: Vendor; reload: () => Promise<void> }) {
  const action = useAction();
  const [dpaStatus, setDpaStatus] = useState(vendor.dpaStatus);
  const [agreementStatus, setAgreementStatus] = useState(vendor.agreementStatus);
  const [reviewAt, setReviewAt] = useState(vendor.reviewAt || "");

  return (
    <tr>
      <td><b>{vendor.name}</b><span className="hq-cell-note">{vendor.service}</span></td>
      <td className="hq-cell-wrap">
        <span className="hq-cell-note">Access: {vendor.dataAccessed || "—"}</span>
        <span className="hq-cell-note">Processed: {vendor.dataProcessed || "—"}</span>
      </td>
      <td>
        <select value={agreementStatus} onChange={(event) => setAgreementStatus(event.target.value)} aria-label={`Agreement for ${vendor.name}`}>
          {["signed", "pending", "missing", "unknown"].map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
      </td>
      <td>
        <select value={dpaStatus} onChange={(event) => setDpaStatus(event.target.value)} aria-label={`DPA for ${vendor.name}`}>
          {["signed", "pending", "missing", "not_required", "unknown"].map((value) => (
            <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
          ))}
        </select>
      </td>
      <td>
        <HqBadge tone={riskTone(vendor.riskRating)}>{vendor.riskRating}</HqBadge>
        <input
          type="date"
          value={reviewAt}
          onChange={(event) => setReviewAt(event.target.value)}
          aria-label={`Review date for ${vendor.name}`}
          style={{ marginTop: 5 }}
        />
        <button
          type="button"
          className="hq-button sm"
          style={{ marginTop: 5 }}
          disabled={action.pending === vendor.id}
          onClick={() =>
            action.run(
              vendor.id,
              async () => {
                await hqPost({
                  action: "vendor-update",
                  id: vendor.id,
                  dpaStatus,
                  agreementStatus,
                  securityDocumentation: vendor.securityDocumentation,
                  privacyDocumentation: vendor.privacyDocumentation,
                  reviewAt: reviewAt || null,
                  notes: vendor.notes,
                });
                await reload();
              },
              "Vendor updated.",
            )
          }
        >
          Save
        </button>
        <HqFlash error={action.error} notice={action.notice} />
      </td>
    </tr>
  );
}

function AccessibilitySection({
  reviews,
  reload,
}: {
  reviews: AccessibilityReview[];
  reload: () => Promise<void>;
}) {
  return (
    <HqPanel
      title="Accessibility reviews"
      description="Target WCAG 2.2 AA. Automated scans do not establish conformance; evidence from manual review is required."
      flush
    >
      <div className="hq-table-wrap">
        <table className="hq-table">
          <thead>
            <tr>
              <th>Area</th>
              <th>Status</th>
              <th>Findings / evidence</th>
            </tr>
          </thead>
          <tbody>
            {reviews.map((review) => (
              <AccessibilityRow key={review.id} review={review} reload={reload} />
            ))}
          </tbody>
        </table>
      </div>
    </HqPanel>
  );
}

function AccessibilityRow({ review, reload }: { review: AccessibilityReview; reload: () => Promise<void> }) {
  const action = useAction();
  const [status, setStatus] = useState(review.status);
  const [findings, setFindings] = useState(review.findings);
  const [evidence, setEvidence] = useState(review.evidence);

  return (
    <tr>
      <td><b>{review.area}</b><span className="hq-cell-note">{review.standard}</span></td>
      <td>
        <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label={`Status for ${review.area}`}>
          {["not_started", "in_progress", "findings_open", "remediated", "verified"].map((value) => (
            <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
          ))}
        </select>
        <span className="hq-cell-note">Reviewed <HqTime value={review.reviewedAt} /></span>
      </td>
      <td>
        <textarea
          value={findings}
          onChange={(event) => setFindings(event.target.value)}
          rows={2}
          placeholder="Findings"
          aria-label={`Findings for ${review.area}`}
          style={{ width: "100%" }}
        />
        <textarea
          value={evidence}
          onChange={(event) => setEvidence(event.target.value)}
          rows={2}
          placeholder="Evidence (required to verify)"
          aria-label={`Evidence for ${review.area}`}
          style={{ marginTop: 5, width: "100%" }}
        />
        <button
          type="button"
          className="hq-button sm"
          style={{ marginTop: 5 }}
          disabled={action.pending === review.id}
          onClick={() =>
            action.run(
              review.id,
              async () => {
                await hqPost({
                  action: "accessibility-update",
                  id: review.id,
                  status,
                  findings,
                  evidence,
                });
                await reload();
              },
              "Accessibility review updated.",
            )
          }
        >
          Save
        </button>
        <HqFlash error={action.error} notice={action.notice} />
      </td>
    </tr>
  );
}

function ComplianceReports({
  legal,
  reload,
}: {
  legal: LegalSnapshot;
  reload: () => Promise<void>;
}) {
  const action = useAction();
  const kinds = [
    ["compliance_weekly", "Weekly compliance"],
    ["compliance_monthly", "Monthly risk"],
    ["regulatory_change", "Regulatory change"],
    ["effective_dates", "Effective dates"],
    ["policy_review", "Policy review"],
    ["remediation_progress", "Remediation progress"],
  ] as const;

  return (
    <HqPanel
      title="Compliance reports"
      description="Generated from stored records and linked sources. Not a legal opinion."
      actions={<Link className="hq-link" href="/hq/briefing">All briefings</Link>}
    >
      <div id="compliance-reports" className="hq-chip-row">
        {kinds.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            className="hq-button sm"
            disabled={action.pending === kind}
            onClick={() =>
              action.run(
                kind,
                async () => {
                  await hqPost({ action: "report", kind });
                  await reload();
                },
                "Compliance report generated.",
              )
            }
          >
            {action.pending === kind ? "Generating…" : label}
          </button>
        ))}
      </div>
      <HqFlash error={action.error} notice={action.notice} />
      {legal.reports.length ? (
        <ul className="hq-list">
          {legal.reports.map((report) => (
            <li className="hq-list-row" key={report.id}>
              <div>
                <b>{report.title}</b>
                <p className="hq-list-meta">{report.kind.replaceAll("_", " ")}</p>
              </div>
              <HqTime value={report.generatedAt} />
            </li>
          ))}
        </ul>
      ) : (
        <HqEmpty icon="file" title="No compliance reports yet" />
      )}
    </HqPanel>
  );
}
