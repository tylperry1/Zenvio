"use client";

import Link from "next/link";
import { useState } from "react";
import { Logo } from "@/components/icons";

const KINDS = [
  ["access", "Access — tell me what you hold about me"],
  ["correction", "Correction — fix inaccurate information"],
  ["deletion", "Deletion — delete my information"],
  ["portability", "Portability — send me a copy"],
  ["opt-out", "Opt out of sale, sharing or targeted advertising"],
  ["appeal", "Appeal a previous decision"],
  ["other", "Something else"],
] as const;

export default function Page() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/privacy-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: form.get("email"),
          kind: form.get("kind"),
          jurisdiction: form.get("jurisdiction") || "",
          details: form.get("details"),
          website: form.get("website"),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "We couldn’t record the request. Please try again.");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn’t record the request. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="legal-page">
      <Link href="/" aria-label="Zenvio home">
        <Logo />
      </Link>
      <p className="legal-kicker">
        <Link href="/legal">Legal center</Link>
      </p>
      <h1>Privacy request</h1>
      <p>
        Ask for access, correction, deletion, a copy of your information, an opt-out, or an appeal. We record every
        request with the date it arrived and its outcome. See{" "}
        <Link href="/privacy">our Privacy Policy</Link> for what each right covers.
      </p>
      {done ? (
        <div role="status" className="legal-summary">
          <h2>Request received</h2>
          <p>
            We recorded your request and will reply to the email address you gave. We may ask you to confirm control of
            that address, or for information only the account holder would know, before we act. If you are a client of a
            business that uses Zenvio, that business controls its records; we will help it respond.
          </p>
          <p>
            You can also email <a href="mailto:hello@gozenvio.com">hello@gozenvio.com</a>.
          </p>
        </div>
      ) : (
        <form className="legal-choice-form" onSubmit={submit}>
          <label>
            Email address we should reply to
            <input name="email" type="email" autoComplete="email" maxLength={254} required disabled={busy} />
          </label>
          <label>
            What are you asking for?
            <select name="kind" required disabled={busy} defaultValue="access">
              {KINDS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            State or country (optional)
            <input name="jurisdiction" maxLength={80} disabled={busy} placeholder="Helps us apply the right rules" />
          </label>
          <label>
            Details
            <textarea name="details" rows={6} maxLength={4000} minLength={10} required disabled={busy} />
          </label>
          <div aria-hidden="true" style={{ display: "none" }}>
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          {error && (
            <p className="notice" role="alert">
              {error}
            </p>
          )}
          <button className="button primary" disabled={busy}>
            {busy ? "Sending…" : "Send request"}
          </button>
          <small>
            Do not include passwords, card numbers, government IDs or health information. We never ask for them here.
          </small>
        </form>
      )}
      <p className="legal-note">
        Business customers: requests from your clients should come to you first. Our{" "}
        <Link href="/dpa">Data Processing Addendum</Link> explains how we help you respond.
      </p>
      <Link href="/">← Back to Zenvio</Link>
    </main>
  );
}
