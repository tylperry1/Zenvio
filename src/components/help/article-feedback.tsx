"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";

const REASONS = [
  "It did not answer my question",
  "The steps were hard to follow",
  "It is out of date",
  "Something is missing",
  "Something else",
];

export function ArticleFeedback({
  slug,
  helpfulCount,
  unhelpfulCount,
}: {
  slug: string;
  helpfulCount: number;
  unhelpfulCount: number;
}) {
  const [helpful, setHelpful] = useState<boolean | null>(null);
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [counts, setCounts] = useState({ helpful: helpfulCount, unhelpful: unhelpfulCount });

  async function send(nextHelpful: boolean) {
    setHelpful(nextHelpful);
    setError("");
    if (!nextHelpful && !sent) return; // show the reason form first
    await post(nextHelpful);
  }

  async function post(nextHelpful: boolean) {
    setBusy(true);
    try {
      const response = await fetch("/api/help/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, helpful: nextHelpful, reason, comment }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Feedback could not be saved.");
      setCounts({ helpful: data.helpful ?? counts.helpful, unhelpful: data.unhelpful ?? counts.unhelpful });
      setSent(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Feedback could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="zhc-feedback" aria-labelledby="zhc-feedback-title">
      <h2 id="zhc-feedback-title">Was this article helpful?</h2>
      <p>
        {counts.helpful + counts.unhelpful > 0
          ? `${counts.helpful} of ${counts.helpful + counts.unhelpful} readers found this helpful.`
          : "Your feedback tells us which articles to improve."}
      </p>
      {sent ? (
        <p className="zhc-thanks" role="status">
          <Icon name="check" size={17} /> Thank you — your feedback is recorded.
        </p>
      ) : (
        <>
          <div className="zhc-feedback-row">
            <button
              type="button"
              className="zhc-vote"
              aria-pressed={helpful === true}
              disabled={busy}
              onClick={() => void send(true)}
            >
              <Icon name="check" size={16} /> Yes
            </button>
            <button
              type="button"
              className="zhc-vote"
              aria-pressed={helpful === false}
              disabled={busy}
              onClick={() => void send(false)}
            >
              <Icon name="close" size={16} /> No
            </button>
          </div>
          {helpful === false ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void post(false);
              }}
            >
              <label className="zhc-label" htmlFor="zhc-feedback-reason">
                What was missing?
              </label>
              <select
                id="zhc-feedback-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required
              >
                <option value="">Choose a reason</option>
                {REASONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              <label className="zhc-label" htmlFor="zhc-feedback-comment">
                Anything else? (optional)
              </label>
              <textarea
                id="zhc-feedback-comment"
                maxLength={1000}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder="What would have helped?"
              />
              <div className="zhc-feedback-foot">
                <button className="zhc-btn primary" type="submit" disabled={busy || !reason}>
                  {busy ? "Sending…" : "Send feedback"}
                </button>
                <small>We read this but do not reply here. For an answer, contact support.</small>
              </div>
            </form>
          ) : null}
          {error ? (
            <p className="zhc-error" role="alert">
              {error}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
