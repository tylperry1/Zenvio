"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Logo } from "@/components/icons";
import {
  analyticsAllowed,
  clearAnalyticsIds,
  doNotTrack,
  globalPrivacyControl,
  readAnalyticsChoice,
  storeAnalyticsChoice,
  type AnalyticsChoice,
} from "@/lib/consent";

export default function Page() {
  const [choice, setChoice] = useState<AnalyticsChoice>(null);
  const [gpc, setGpc] = useState(false);
  const [dnt, setDnt] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    setChoice(readAnalyticsChoice());
    setGpc(globalPrivacyControl());
    setDnt(doNotTrack());
    setAllowed(analyticsAllowed());
  }, []);

  const effective = gpc || dnt ? "denied" : choice;

  function choose(next: "granted" | "denied") {
    storeAnalyticsChoice(next);
    setChoice(next);
    setCleared(false);
    setAllowed(analyticsAllowed());
  }

  return (
    <main className="legal-page">
      <Link href="/" aria-label="Zenvio home">
        <Logo />
      </Link>
      <p className="legal-kicker">
        <Link href="/legal">Legal center</Link>
      </p>
      <h1>Privacy choices</h1>
      <p>
        These controls cover the first-party website measurement described in the{" "}
        <Link href="/cookies">Cookie and Tracking Policy</Link>. They never affect sign-in, booking, client portals,
        payments or messages.
      </p>

      <h2 id="analytics">Website analytics</h2>
      <div className="legal-choice">
        <div>
          <b>Analytics consent</b>
          <p className="legal-status">
            {effective === "granted"
              ? "Allowed"
              : effective === "denied"
                ? gpc || dnt
                  ? "Declined by a browser privacy signal"
                  : "Declined"
                : "No choice yet — analytics stays off"}
          </p>
        </div>
        <div className="legal-consent-actions">
          <button type="button" className="button secondary" onClick={() => choose("denied")}>
            Decline analytics
          </button>
          <button type="button" className="button primary" onClick={() => choose("granted")} disabled={gpc || dnt}>
            Allow analytics
          </button>
        </div>
      </div>
      {(gpc || dnt) && (
        <p className="legal-note">
          {gpc ? "Global Privacy Control" : "Do Not Track"} is on in this browser, so analytics is treated as declined
          and cannot be enabled here. Turn the signal off in your browser to change it.
        </p>
      )}

      <h2 id="identifiers">Delete my visitor identifier</h2>
      <p>
        Clearing the identifier removes the random id stored in this browser and ends the current measurement session.
        It does not delete your Zenvio account or any account data.
      </p>
      <button
        type="button"
        className="button secondary"
        onClick={() => {
          clearAnalyticsIds();
          setCleared(true);
        }}
      >
        Clear this browser&apos;s identifier
      </button>
      {cleared && (
        <p className="notice success" role="status">
          The visitor identifier was cleared from this browser.
        </p>
      )}

      <h2 id="signals">Browser signals</h2>
      <ul>
        <li>Global Privacy Control: {gpc ? "detected and honored" : "not detected"}.</li>
        <li>Do Not Track: {dnt ? "detected and honored" : "not detected"}.</li>
        <li>Status right now: {allowed ? "analytics allowed" : "analytics not running"}.</li>
      </ul>

      <h2 id="other">Other choices</h2>
      <ul>
        <li>
          Text messages: reply STOP to any message. See the <Link href="/sms-terms">SMS and Communications Terms</Link>.
        </li>
        <li>
          Access, correction, deletion or a copy of your data: use the{" "}
          <Link href="/privacy-request">privacy request form</Link> or email{" "}
          <a href="mailto:hello@gozenvio.com">hello@gozenvio.com</a>.
        </li>
        <li>
          Account export and deletion: in the workspace under <b>Your data</b>.
        </li>
      </ul>
      <Link href="/">← Back to Zenvio</Link>
    </main>
  );
}
