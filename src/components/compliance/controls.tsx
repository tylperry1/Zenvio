"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { EffectiveItem, FindingRow, IncidentRow } from "./data";
import {
  COMPLIANCE_STATUSES,
  FINDING_SEVERITIES,
  FINDING_STATUSES,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  STATUS_LABEL,
} from "./tabs";

async function send(url: string, method: "POST" | "PATCH" | "DELETE", payload: unknown) {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The change was not saved.");
  return data;
}

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The change was not saved.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function ItemReviewForm({ item }: { item: EffectiveItem }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="cp-inline-form"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void run(() =>
          send("/api/admin/compliance", "PATCH", {
            kind: "item",
            id: item.id,
            status: form.get("status"),
            owner: form.get("owner"),
            notes: form.get("notes"),
            nextReviewAt: form.get("nextReviewAt") || null,
          }),
        );
      }}
    >
      <label className="ds-field">
        <span>Status</span>
        <select name="status" defaultValue={item.status} className="ds-select">
          {COMPLIANCE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_LABEL[status]}
            </option>
          ))}
        </select>
      </label>
      <label className="ds-field">
        <span>Owner</span>
        <input name="owner" defaultValue={item.owner ?? ""} maxLength={120} placeholder="Who is responsible" />
      </label>
      <label className="ds-field">
        <span>Next review</span>
        <input
          name="nextReviewAt"
          type="date"
          defaultValue={item.nextReviewAt ? item.nextReviewAt.slice(0, 10) : ""}
        />
      </label>
      <label className="ds-field cp-wide">
        <span>Note</span>
        <textarea name="notes" defaultValue={item.notes ?? ""} rows={2} maxLength={2000} placeholder="What was reviewed and what remains" />
      </label>
      <button className="ds-btn primary" disabled={busy}>
        {busy ? "Saving…" : "Record review"}
      </button>
      {error && <span className="cp-error" role="alert">{error}</span>}
    </form>
  );
}

export function EvidenceForm({ items }: { items: EffectiveItem[] }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="cp-inline-form"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void run(() =>
          send("/api/admin/compliance", "POST", {
            kind: "evidence",
            itemId: form.get("itemId"),
            label: form.get("label"),
            reference: form.get("reference"),
          }),
        );
      }}
    >
      <label className="ds-field">
        <span>Checklist item</span>
        <select name="itemId" className="ds-select" required>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      </label>
      <label className="ds-field">
        <span>Label</span>
        <input name="label" required maxLength={120} placeholder="Scan, policy, decision, ticket" />
      </label>
      <label className="ds-field cp-wide">
        <span>Reference</span>
        <input name="reference" required maxLength={500} placeholder="URL, document, commit or record id" />
      </label>
      <button className="ds-btn primary" disabled={busy}>
        {busy ? "Adding…" : "Add evidence"}
      </button>
      {error && <span className="cp-error" role="alert">{error}</span>}
    </form>
  );
}

export function RemoveEvidence({ id }: { id: string }) {
  const { busy, run } = useAction();
  return (
    <button
      className="ds-btn ghost cp-small"
      disabled={busy}
      onClick={() => void run(() => send("/api/admin/compliance", "DELETE", { kind: "evidence", id }))}
    >
      Remove
    </button>
  );
}

export function IncidentPanel({ incidents }: { incidents: IncidentRow[] }) {
  const { busy, error, run } = useAction();
  return (
    <div className="cp-stack">
      <form
        className="cp-inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void run(() =>
            send("/api/admin/compliance", "POST", {
              kind: "incident",
              title: form.get("title"),
              severity: form.get("severity"),
              summary: form.get("summary"),
              notificationRequired: form.get("notificationRequired") === "on",
            }),
          );
        }}
      >
        <label className="ds-field cp-wide">
          <span>Title</span>
          <input name="title" required maxLength={160} placeholder="What happened" />
        </label>
        <label className="ds-field">
          <span>Severity</span>
          <select name="severity" className="ds-select" defaultValue="medium">
            {INCIDENT_SEVERITIES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="ds-field cp-wide">
          <span>Summary</span>
          <textarea name="summary" required rows={2} maxLength={4000} placeholder="What is affected and what was done" />
        </label>
        <label className="cp-check">
          <input name="notificationRequired" type="checkbox" /> Notification may be required
        </label>
        <button className="ds-btn primary" disabled={busy}>
          {busy ? "Recording…" : "Record incident"}
        </button>
        {error && <span className="cp-error" role="alert">{error}</span>}
      </form>
      {incidents.length > 0 && (
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Incident</th>
                <th scope="col">Severity</th>
                <th scope="col">Status</th>
                <th scope="col">Notification</th>
              </tr>
            </thead>
            <tbody>
              {incidents.map((incident) => (
                <tr key={incident.id}>
                  <td>
                    <b>{incident.title}</b>
                    <p>{incident.summary}</p>
                  </td>
                  <td>{incident.severity}</td>
                  <td>
                    <form
                      className="cp-inline-row"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        void run(() =>
                          send("/api/admin/compliance", "PATCH", {
                            kind: "incident",
                            id: incident.id,
                            status: form.get("status"),
                            markNotified: form.get("markNotified") === "on",
                          }),
                        );
                      }}
                    >
                      <select name="status" defaultValue={incident.status} className="ds-select" aria-label="Incident status">
                        {INCIDENT_STATUSES.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                      <label className="cp-check">
                        <input name="markNotified" type="checkbox" defaultChecked={Boolean(incident.notified_at)} />
                        Notified
                      </label>
                      <button className="ds-btn secondary cp-small" disabled={busy}>
                        Save
                      </button>
                    </form>
                  </td>
                  <td>
                    {incident.notification_required ? "Review required" : "Not flagged"}
                    {incident.notified_at ? ` · notified ${new Date(incident.notified_at).toLocaleDateString()}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function FindingPanel({ findings }: { findings: FindingRow[] }) {
  const { busy, error, run } = useAction();
  return (
    <div className="cp-stack">
      <form
        className="cp-inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void run(() =>
            send("/api/admin/compliance/accessibility", "POST", {
              area: form.get("area"),
              wcag: form.get("wcag"),
              severity: form.get("severity"),
              description: form.get("description"),
              evidence: form.get("evidence"),
              detectedBy: form.get("detectedBy"),
            }),
          );
        }}
      >
        <label className="ds-field">
          <span>Area</span>
          <input name="area" required maxLength={80} placeholder="Marketing, Admin, Booking…" />
        </label>
        <label className="ds-field">
          <span>WCAG criterion</span>
          <input name="wcag" required maxLength={40} placeholder="1.4.3 Contrast" />
        </label>
        <label className="ds-field">
          <span>Severity</span>
          <select name="severity" className="ds-select" defaultValue="medium">
            {FINDING_SEVERITIES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="ds-field">
          <span>Detected by</span>
          <select name="detectedBy" className="ds-select" defaultValue="manual">
            <option value="manual">Manual</option>
            <option value="axe">Automated (axe)</option>
            <option value="screen-reader">Screen reader</option>
            <option value="keyboard">Keyboard</option>
          </select>
        </label>
        <label className="ds-field cp-wide">
          <span>Description</span>
          <textarea name="description" required rows={2} maxLength={2000} />
        </label>
        <label className="ds-field cp-wide">
          <span>Evidence (optional)</span>
          <input name="evidence" maxLength={500} placeholder="Selector, page, screenshot reference" />
        </label>
        <button className="ds-btn primary" disabled={busy}>
          {busy ? "Adding…" : "Add finding"}
        </button>
        {error && <span className="cp-error" role="alert">{error}</span>}
      </form>
      {findings.length > 0 && (
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th scope="col">Area</th>
                <th scope="col">WCAG</th>
                <th scope="col">Severity</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {findings.map((finding) => (
                <tr key={finding.id}>
                  <td>
                    <b>{finding.area}</b>
                    <p>{finding.description}</p>
                    {finding.evidence && <code>{finding.evidence}</code>}
                  </td>
                  <td>{finding.wcag}</td>
                  <td>{finding.severity}</td>
                  <td>
                    <form
                      className="cp-inline-row"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        void run(() =>
                          send("/api/admin/compliance/accessibility", "PATCH", {
                            id: finding.id,
                            status: form.get("status"),
                          }),
                        );
                      }}
                    >
                      <select name="status" defaultValue={finding.status} className="ds-select" aria-label="Finding status">
                        {FINDING_STATUSES.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                      <button className="ds-btn secondary cp-small" disabled={busy}>
                        Save
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
