"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  CONSENT_EVENT,
  analyticsAllowed,
  globalPrivacyControl,
  readAnalyticsChoice,
  storeAnalyticsChoice,
} from "@/lib/consent";

/**
 * Non-blocking analytics notice. Essential cookies and sign-in are never gated;
 * this only controls the first-party visitor measurement described in the
 * Cookie and Tracking Policy. No choice is stored until the visitor answers,
 * and GPC/DNT suppress the prompt because the answer is already "no".
 */
export function LegalConsentBanner() {
  const [open, setOpen] = useState(false);
  const [gpc, setGpc] = useState(false);

  useEffect(() => {
    const choice = readAnalyticsChoice();
    const signal = globalPrivacyControl();
    setGpc(signal);
    setOpen(!signal && choice === null);
    const onChange = () => setOpen(false);
    window.addEventListener(CONSENT_EVENT, onChange);
    return () => window.removeEventListener(CONSENT_EVENT, onChange);
  }, []);

  if (!open) return null;

  return (
    <aside className="legal-consent" role="dialog" aria-label="Analytics choices" aria-live="polite">
      <p>
        <b>Analytics on this site.</b> We use a first-party visitor identifier to measure page views, campaigns and link
        clicks. It is off until you allow it, and turning it on is optional.{" "}
        <Link href="/cookies">Cookie and Tracking Policy</Link>
      </p>
      <div className="legal-consent-actions">
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            storeAnalyticsChoice("denied");
            setOpen(false);
          }}
        >
          Decline
        </button>
        <button
          type="button"
          className="button primary"
          onClick={() => {
            storeAnalyticsChoice("granted");
            setOpen(false);
            window.location.reload();
          }}
        >
          Allow analytics
        </button>
      </div>
      <p className="legal-consent-note">
        {gpc ? "Global Privacy Control is on. " : ""}
        You can change this at any time on <Link href="/privacy-choices">Privacy choices</Link>. Declining keeps sign-in,
        booking, portals and payments working.
      </p>
    </aside>
  );
}

export function consentEnabled() {
  return analyticsAllowed();
}
