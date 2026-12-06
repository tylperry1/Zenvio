"use client";
import Link from "next/link";
import { useState } from "react";
import type { DepartmentSlug } from "@/lib/hq/registry";
import { department as departmentMeta } from "@/lib/hq/registry";
import { hqPost } from "./client";
import type { DecisionsPayload } from "./types";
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

const departments: DepartmentSlug[] = [
  "marketing",
  "operations",
  "technology",
  "finance",
  "legal",
];

export function DecisionsView({
  data,
  reload,
}: {
  data: DecisionsPayload;
  reload: () => Promise<void>;
}) {
  const { decisions, projects, approvals } = data;
  const pending = approvals.filter((approval) => approval.status === "pending");
  return (
    <>
      <HqHeading
        eyebrow="Governance"
        title="Decisions & approvals"
        description="A permanent decision record: what was decided, by whom, why, which departments are affected and what evidence supports it."
        actions={
          <HqStatus
            status="idle"
            label={`${decisions.length} decisions`}
            tone="success"
          />
        }
      />

      {pending.length ? (
        <HqPanel
          title="Awaiting your decision"
          description="Restricted actions are blocked until the CEO decides. Approval never executes the external action."
          actions={<Link className="hq-link" href="/hq/approvals">Open approval queue</Link>}
        >
          <ul className="hq-list">
            {pending.map((approval) => (
              <li className="hq-list-row" key={approval.id}>
                <div>
                  <b>{approval.title}</b>
                  <p className="hq-list-meta">
                    {approval.kind} · {approval.requestedByName || "HQ system"} ·{" "}
                    <HqTime value={approval.createdAt} />
                  </p>
                </div>
                <HqBadge tone="warning">Pending</HqBadge>
              </li>
            ))}
          </ul>
        </HqPanel>
      ) : null}

      <div className="hq-columns">
        <HqPanel title="Decision history" description="Newest first. Records are append-only in practice; superseding creates a new decision.">
          {decisions.length ? (
            <ul className="hq-list">
              {decisions.map((decision) => (
                <li className="hq-list-row" key={decision.id}>
                  <div>
                    <b>{decision.title}</b>
                    <p className="hq-list-meta">
                      {decision.decisionMaker} · <HqTime value={decision.createdAt} />
                    </p>
                    <p className="hq-preline hq-muted">{decision.decision}</p>
                    {decision.reason ? (
                      <p className="hq-cell-note">Why: {decision.reason}</p>
                    ) : null}
                    {decision.departments.length ? (
                      <div className="hq-chip-row">
                        {decision.departments.map((value) => (
                          <HqBadge key={value} tone="neutral">
                            {departmentMeta(value as DepartmentSlug).name}
                          </HqBadge>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <HqBadge tone={decision.status === "approved" ? "success" : decision.status === "rejected" ? "danger" : "neutral"}>
                    {decision.status}
                  </HqBadge>
                </li>
              ))}
            </ul>
          ) : (
            <HqEmpty icon="check" title="No decisions recorded" />
          )}
        </HqPanel>

        <div className="hq-stack">
          <NewDecision projects={projects} reload={reload} />
          <HqPanel title="Approvals" description="Restricted actions waiting for the CEO.">
            <p className="hq-muted">
              {pending.length
                ? `${pending.length} restricted action${pending.length === 1 ? " is" : "s are"} waiting for your decision.`
                : "Nothing is waiting for approval right now."}
            </p>
            <Link className="hq-button primary" href="/hq/approvals">
              Open approval queue
            </Link>
          </HqPanel>
        </div>
      </div>
    </>
  );
}

function NewDecision({
  projects,
  reload,
}: {
  projects: DecisionsPayload["projects"];
  reload: () => Promise<void>;
}) {
  const action = useAction();
  const [title, setTitle] = useState("");
  const [decision, setDecision] = useState("");
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [projectId, setProjectId] = useState("");
  const [evidence, setEvidence] = useState("");

  return (
    <HqPanel title="Record a decision" description="Use this for an approved policy, priority or direction the directors must follow.">
      <form
        className="hq-form"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(
            "decision",
            async () => {
              await hqPost({
                action: "decision-add",
                title,
                decision,
                reason,
                departments: selected,
                projectId: projectId || null,
                evidence,
              });
              setTitle("");
              setDecision("");
              setReason("");
              setSelected([]);
              setEvidence("");
              await reload();
            },
            "Decision recorded.",
          );
        }}
      >
        <label className="hq-field">
          <span>Title</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} required />
        </label>
        <label className="hq-field">
          <span>Decision</span>
          <textarea value={decision} onChange={(event) => setDecision(event.target.value)} rows={3} required />
        </label>
        <label className="hq-field">
          <span>Reason</span>
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} required />
        </label>
        <div className="hq-field">
          <span>Affected departments</span>
          <div className="hq-chip-row">
            {departments.map((value) => (
              <label className="hq-check" key={value}>
                <input
                  type="checkbox"
                  checked={selected.includes(value)}
                  onChange={(event) =>
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, value]
                        : current.filter((item) => item !== value),
                    )
                  }
                />
                <span>{departmentMeta(value).name}</span>
              </label>
            ))}
          </div>
        </div>
        <label className="hq-field">
          <span>Related project</span>
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">No project</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>{project.name}</option>
            ))}
          </select>
        </label>
        <label className="hq-field">
          <span>Evidence / source</span>
          <input value={evidence} onChange={(event) => setEvidence(event.target.value)} placeholder="Record, meeting note, report reference" />
        </label>
        <HqFlash error={action.error} notice={action.notice} />
        <div className="hq-form-actions">
          <button className="hq-button primary" type="submit" disabled={action.pending === "decision"}>
            Record decision
          </button>
        </div>
      </form>
    </HqPanel>
  );
}
