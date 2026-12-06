"use client";

import Link from "next/link";
import { useState } from "react";
import { supportCategories } from "@/lib/support-options";

type Created = { id: string; ticketNumber: string; attachmentWarning?: string };

const PRIORITIES = [
  ["low", "Low — a question or small request"],
  ["normal", "Normal — I need an answer when you can"],
  ["high", "High — it is blocking my work today"],
] as const;

/**
 * Help Center support request. Signed-in only: the API binds the ticket to the
 * authenticated account, so contact details are never typed or spoofed here.
 * An optional image is attached to the created ticket with the existing
 * attachment endpoint (same validation as in-app chat).
 */
export function HelpRequestForm({
  signedIn,
  defaultPage = "",
  defaultCategory = "",
  defaultSubject = "",
}: {
  signedIn: boolean;
  defaultPage?: string;
  defaultCategory?: string;
  defaultSubject?: string;
}) {
  const [subject, setSubject] = useState(defaultSubject.slice(0, 150));
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(
    supportCategories.some(([key]) => key === defaultCategory) ? defaultCategory : "technical",
  );
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number][0]>("normal");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Created | null>(null);
  const reference = useState(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
  )[0];

  if (!signedIn) {
    return (
      <div className="zhc-signin-note">
        <h2>Sign in to send a support request</h2>
        <p>
          We attach your account and the page you came from automatically, and you can follow the conversation in your
          workspace. You do not need an account to read this Help Center.
        </p>
        <div className="zhc-signin-actions">
          <Link className="zhc-btn primary" href="/sign-in">
            Sign in
          </Link>
          <Link className="zhc-btn" href="/support">
            Chat with us without an account
          </Link>
        </div>
      </div>
    );
  }

  if (created) {
    return (
      <div className="zhc-success" role="status">
        <h2>Request received</h2>
        <p>
          Your ticket number is <code>{created.ticketNumber}</code>. We reply in your support inbox and by email.
        </p>
        {created.attachmentWarning ? <p>{created.attachmentWarning}</p> : null}
        <div className="zhc-success-actions">
          <Link className="zhc-btn primary" href={`/app/support?ticket=${created.id}`}>
            Open the conversation
          </Link>
          <Link className="zhc-btn" href="/help">
            Back to the Help Center
          </Link>
        </div>
      </div>
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/help/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          description,
          category,
          priority,
          page: defaultPage || window.location.pathname,
          reference,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Your request could not be sent.");
      let attachmentWarning: string | undefined;
      if (file) {
        try {
          const params = new URLSearchParams({
            ticket: data.id,
            reference: crypto.randomUUID(),
            filename: file.name,
          });
          const upload = await fetch(`/api/support/attachment?${params}`, {
            method: "POST",
            headers: { "Content-Type": file.type },
            body: file,
          });
          if (!upload.ok) {
            const detail = await upload.json().catch(() => ({}));
            attachmentWarning = `Your request was created, but the image was not attached${
              detail.error ? `: ${detail.error}` : "."
            } You can add it in the conversation.`;
          }
        } catch {
          attachmentWarning = "Your request was created, but the image could not be uploaded. You can add it in the conversation.";
        }
      }
      setCreated({ id: data.id, ticketNumber: data.ticketNumber, attachmentWarning });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Your request could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="zhc-form" onSubmit={(event) => void submit(event)} noValidate={false}>
      {error ? (
        <p className="zhc-error" role="alert">
          {error}
        </p>
      ) : null}
      <label className="zhc-field">
        <span className="zhc-label">Subject</span>
        <input
          type="text"
          name="subject"
          required
          minLength={5}
          maxLength={150}
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
          placeholder="One line describing the problem"
        />
        <span className="zhc-hint">For example: “Booking page shows no times on Fridays”.</span>
      </label>

      <div className="zhc-form-row">
        <label className="zhc-field">
          <span className="zhc-label">Topic</span>
          <select name="category" value={category} onChange={(event) => setCategory(event.target.value)}>
            {supportCategories.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="zhc-field">
          <span className="zhc-label">Priority</span>
          <select
            name="priority"
            value={priority}
            onChange={(event) => setPriority(event.target.value as (typeof PRIORITIES)[number][0])}
          >
            {PRIORITIES.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <span className="zhc-hint">Our team assesses urgent requests after they arrive.</span>
        </label>
      </div>

      <label className="zhc-field">
        <span className="zhc-label">What is happening?</span>
        <textarea
          name="description"
          required
          minLength={10}
          maxLength={4000}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="What you expected, what happened instead, and the exact message you saw."
        />
        <span className="zhc-hint">
          Include the time it started and your browser. Never include passwords, card numbers or signing links.
        </span>
      </label>

      <label className="zhc-field">
        <span className="zhc-label">Screenshot (optional)</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            const next = event.target.files?.[0] || null;
            setFileError("");
            if (next && next.size > 2_000_000) {
              setFile(null);
              setFileError("Choose an image under 2 MB.");
              event.target.value = "";
              return;
            }
            setFile(next);
          }}
        />
        <span className="zhc-hint">JPEG, PNG or WebP up to 2 MB. Images are re-encoded to remove metadata.</span>
        {fileError ? <span className="zhc-error">{fileError}</span> : null}
      </label>

      <div className="zhc-form-foot">
        <input type="hidden" name="page" value={defaultPage} readOnly />
        <button className="zhc-btn primary" type="submit" disabled={busy}>
          {busy ? "Sending…" : "Send request"}
        </button>
        <span className="zhc-hint">
          Your account details and this page are attached.{" "}
          <Link href="/support">Need to chat without an account?</Link>
        </span>
      </div>
    </form>
  );
}
