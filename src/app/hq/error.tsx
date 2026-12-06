"use client";
import Link from "next/link";
import { useEffect } from "react";

export default function HqError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Do not print provider payloads, prompts or task detail — only the digest.
    console.error("Zenvio HQ surface failed", error.digest || error.name);
  }, [error]);

  return (
    <div className="hq-page">
      <div className="hq-heading">
        <div className="hq-heading-copy">
          <p className="hq-eyebrow">Headquarters</p>
          <h1>This view could not load</h1>
          <p className="hq-description">
            No work was changed. Queued tasks and approvals are preserved on the server.
          </p>
        </div>
      </div>
      <section className="hq-panel">
        <div className="hq-panel-body">
          <div className="hq-flash error" role="alert">
            <span>
              HQ hit an unexpected error. Try the view again, or open the command center.
            </span>
          </div>
          <div className="hq-control-row">
            <button type="button" className="hq-button primary" onClick={() => reset()}>
              Try again
            </button>
            <Link className="hq-button" href="/hq">
              Command center
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
