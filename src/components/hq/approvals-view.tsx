"use client";
import { useState } from "react";
import Link from "next/link";
import { hqPost } from "./client";
import type { ApprovalsPayload, HqApproval } from "./types";
import { HqBadge, HqEmpty, HqFlash, HqHeading, HqPanel, HqTime } from "./ui";

export function ApprovalsView({
  data,
  reload,
}: {
  data: ApprovalsPayload;
  reload: () => Promise<void>;
}) {
  const pending = data.approvals.filter((approval) => approval.status === "pending");
  const decided = data.approvals.filter((approval) => approval.status !== "pending");
  return (
    <>
      <HqHeading
        eyebrow="CEO authority"
        title="Approvals"
        description="Spending, refunds, deployment, billing, pricing, credentials, contracts, external communications, legal publication, data exports and destructive operations stop here. Approving records your decision; HQ never performs the external action."
        actions={<HqBadge tone="warning">{pending.length} pending</HqBadge>}
      />

      <div className="hq-banner neutral">
        <div>
          <b>Restricted by the backend, not the interface.</b>
          <p>
            The runtime converts restricted intent into an approval request before any
            execution. No agent can bypass this, and no approval triggers an external
            action automatically.
          </p>
        </div>
      </div>

      {pending.length ? (
        <div className="hq-approval-list">
          {pending.map((approval) => (
            <ApprovalCard
              key={approval.id}
              approval={approval}
              reload={reload}
            />
          ))}
        </div>
      ) : (
        <HqPanel>
          <HqEmpty icon="shield" title="Nothing needs your signature">
            Restricted assignments appear here with the requesting director, the exact
            instruction and the recorded evidence.
          </HqEmpty>
        </HqPanel>
      )}

      <HqPanel
        title="Decision history"
        description="Immutable decisions are also written to the HQ audit log."
        flush
      >
        {decided.length ? (
          <div className="hq-table-wrap">
            <table className="hq-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Kind</th>
                  <th>Decision</th>
                  <th>Note</th>
                  <th>Decided</th>
                </tr>
              </thead>
              <tbody>
                {decided.map((approval) => (
                  <tr key={approval.id}>
                    <td>{approval.title}</td>
                    <td>{approval.kind}</td>
                    <td>
                      <HqBadge
                        tone={
                          approval.status === "approved"
                            ? "success"
                            : approval.status === "rejected"
                              ? "danger"
                              : "neutral"
                        }
                      >
                        {approval.status}
                      </HqBadge>
                    </td>
                    <td className="hq-cell-wrap">{approval.decisionNote || "—"}</td>
                    <td>
                      <HqTime value={approval.decidedAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="hq-panel-body">
            <HqEmpty icon="clock" title="No decisions recorded yet" />
          </div>
        )}
      </HqPanel>

      <p className="hq-muted">
        Need context first? Open the{" "}
        <Link href="/hq/tasks">task trace</Link> or the requesting director&apos;s
        workspace.
      </p>
    </>
  );
}

function ApprovalCard({
  approval,
  reload,
}: {
  approval: HqApproval;
  reload: () => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<
    "approved" | "rejected" | "changes_requested" | "deferred" | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(
    decision: "approved" | "rejected" | "changes_requested" | "deferred",
  ) {
    if (note.trim().length < 5) {
      setError("Add a short decision note (at least 5 characters).");
      return;
    }
    setPending(decision);
    setError(null);
    try {
      await hqPost({
        action: "approval",
        approvalId: approval.id,
        decision,
        note: note.trim(),
      });
      setNote("");
      await reload();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The decision could not be recorded.",
      );
    } finally {
      setPending(null);
    }
  }

  const request =
    typeof approval.payload?.request === "string" ? approval.payload.request : "";

  return (
    <article className="hq-approval">
      <header>
        <div>
          <HqBadge tone="warning">{approval.kind}</HqBadge>
          <h3>{approval.title}</h3>
          <p>
            Requested by {approval.requestedByName || "HQ system"} ·{" "}
            <HqTime value={approval.createdAt} />
          </p>
        </div>
        {approval.taskId && (
          <Link className="hq-link" href={`/hq/tasks?task=${approval.taskId}`}>
            Open task
          </Link>
        )}
      </header>
      <p className="hq-approval-summary">{approval.summary}</p>
      <dl className="hq-dl">
        {approval.benefit ? (<><dt>Expected benefit</dt><dd>{approval.benefit}</dd></>) : null}
        {approval.risks ? (<><dt>Risks</dt><dd>{approval.risks}</dd></>) : null}
        <dt>Cost</dt><dd>{approval.costImplication || "No spend requested."}</dd>
        {approval.dependencies ? (<><dt>Dependencies</dt><dd>{approval.dependencies}</dd></>) : null}
        {approval.recommendedDecision ? (<><dt>Recommendation</dt><dd>{approval.recommendedDecision}</dd></>) : null}
        {approval.deadline ? (<><dt>Deadline</dt><dd><HqTime value={approval.deadline} /></dd></>) : null}
      </dl>
      {request && (
        <blockquote className="hq-quote">
          <span>Original instruction</span>
          {request}
        </blockquote>
      )}
      <label className="hq-field">
        <span>Decision note</span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
          maxLength={2000}
          placeholder="Why are you approving or rejecting this?"
        />
      </label>
      <HqFlash error={error} />
      <div className="hq-approval-actions">
        <button
          type="button"
          className="hq-button primary"
          disabled={pending !== null}
          onClick={() => void decide("approved")}
        >
          {pending === "approved" ? "Recording…" : "Approve decision"}
        </button>
        <button
          type="button"
          className="hq-button"
          disabled={pending !== null}
          onClick={() => void decide("changes_requested")}
        >
          {pending === "changes_requested" ? "Recording…" : "Request changes"}
        </button>
        <button
          type="button"
          className="hq-button ghost"
          disabled={pending !== null}
          onClick={() => void decide("deferred")}
        >
          {pending === "deferred" ? "Recording…" : "Defer"}
        </button>
        <button
          type="button"
          className="hq-button danger"
          disabled={pending !== null}
          onClick={() => void decide("rejected")}
        >
          {pending === "rejected" ? "Recording…" : "Reject and cancel"}
        </button>
        <span className="hq-approval-note">
          Approval does not deploy, refund, charge, publish or change billing.
        </span>
      </div>
    </article>
  );
}
