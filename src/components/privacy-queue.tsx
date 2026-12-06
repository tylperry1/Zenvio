"use client";

import { useEffect, useState } from "react";

type Request = {
  id: string;
  email: string;
  kind: string;
  jurisdiction: string | null;
  details: string;
  status: string;
  resolution: string | null;
  received_at: string;
};

const STATUSES = ["received", "verifying", "in-progress", "completed", "refused"];

export function PrivacyQueue() {
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    try {
      const response = await fetch("/api/admin/privacy-requests", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load requests.");
      setRequests(data.requests);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load requests.");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function save(request: Request, status: string, resolution: string) {
    setBusy(request.id);
    try {
      const response = await fetch("/api/admin/privacy-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: request.id, status, resolution }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Unable to update the request.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update the request.");
    } finally {
      setBusy("");
    }
  }

  if (error) return <p className="notice" role="alert">{error}</p>;
  if (!requests) return <p>Loading privacy requests…</p>;
  if (!requests.length) return <p>No privacy requests have been submitted.</p>;

  return (
    <div className="ds-table-wrap">
      <table className="ds-table">
        <thead>
          <tr>
            <th scope="col">Received</th>
            <th scope="col">Requester</th>
            <th scope="col">Request</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {requests.map((request) => (
            <tr key={request.id}>
              <td>{new Date(request.received_at).toLocaleString()}</td>
              <td>
                <b>{request.email}</b>
                {request.jurisdiction && <small>{request.jurisdiction}</small>}
              </td>
              <td>
                <b>{request.kind}</b>
                <p>{request.details}</p>
                {request.resolution && <small>Resolution: {request.resolution}</small>}
              </td>
              <td>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    void save(request, String(form.get("status")), String(form.get("resolution") || ""));
                  }}
                >
                  <select name="status" defaultValue={request.status} aria-label="Request status">
                    {STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                  <input
                    name="resolution"
                    defaultValue={request.resolution || ""}
                    placeholder="How it was resolved"
                    maxLength={2000}
                    aria-label="Resolution"
                  />
                  <button className="ui-btn ui-btn-secondary" disabled={busy === request.id}>
                    {busy === request.id ? "Saving…" : "Save"}
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
