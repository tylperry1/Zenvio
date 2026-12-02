"use client";

import { useState } from "react";
import { Icon } from "./icons";

const CHANNELS = ["link", "card", "qr", "nfc"] as const;
type Channel = (typeof CHANNELS)[number];

function allowlistedVia(via?: string): Channel | "" {
  return typeof via === "string" && (CHANNELS as readonly string[]).includes(via) ? (via as Channel) : "";
}

function withVia(path: string, via?: string) {
  const channel = allowlistedVia(via);
  if (!channel) return path;
  const join = path.includes("?") ? "&" : "?";
  return `${path}${join}via=${encodeURIComponent(channel)}`;
}

/** Primary CTAs on the public Digital Identity page with click attribution. */
export function PublicProfileActions({
  slug,
  via,
  bookingUrl,
  phone,
  email,
  bookLabel = "Book appointment",
}: {
  slug: string;
  via?: string;
  bookingUrl: string;
  phone?: string;
  email?: string;
  bookLabel?: string;
}) {
  const channel = allowlistedVia(via);
  const tel = phone ? phone.replace(/[^\d+]/g, "") : "";
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  async function copyProfileLink(success: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/p/${slug}`);
      track("copy_link");
      setNotice({ text: success });
      return true;
    } catch {
      setNotice({
        text: "Couldn’t copy the link. Select the profile address in your browser instead.",
        error: true,
      });
      return false;
    }
  }

  function track(action: string) {
    const payload = JSON.stringify({ action, via: channel });
    let queued = false;
    try {
      queued = navigator.sendBeacon(`/p/${slug}/click`, new Blob([payload], { type: "application/json" }));
    } catch {
      queued = false;
    }
    // Beacon false means the request was not queued. Fall back without keepalive on an active
    // page; never double-send when sendBeacon returns true.
    if (!queued) {
      void fetch(`/p/${slug}/click`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      }).catch(() => {});
    }
  }

  return (
    <div className="sc-public-actions sc-public-actions-premium">
      <a className="sc-primary" href={withVia(`/p/${slug}/vcard`, via)}>
        <Icon name="download" size={16} />
        Save contact
      </a>
      {bookingUrl ? (
        <a className="sc-secondary sc-book" href={withVia(bookingUrl, via)}>
          <Icon name="calendar" size={16} />
          {bookLabel}
        </a>
      ) : null}
      {tel ? (
        <a className="sc-secondary" data-di-action="phone" href={`tel:${tel}`}>
          <Icon name="contact" size={16} />
          Call
        </a>
      ) : null}
      {email ? (
        <a className="sc-secondary" data-di-action="email" href={`mailto:${email}`}>
          <Icon name="mail" size={16} />
          Email
        </a>
      ) : null}
      <button
        type="button"
        className="sc-secondary"
        onClick={async () => {
          setNotice(null);
          const url = `${window.location.origin}/p/${slug}`;
          try {
            if (navigator.share) {
              await navigator.share({ title: document.title, url });
              track("share");
              setNotice({ text: "Profile shared." });
              return;
            }
            await copyProfileLink("Link copied. Paste it wherever you want to share your profile.");
          } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") {
              setNotice({ text: "Share cancelled." });
              return;
            }
            await copyProfileLink("Sharing isn’t available here. Profile link copied instead.");
          }
        }}
      >
        <Icon name="share" size={16} />
        Share profile
      </button>
      <button
        type="button"
        className="sc-secondary"
        onClick={() => copyProfileLink("Profile link copied.")}
      >
        <Icon name="link" size={16} />
        Copy link
      </button>
      {notice && (
        <p
          role="status"
          aria-live="polite"
          className="booking-field-help"
          style={{
            gridColumn: "1 / -1",
            margin: 0,
            color: notice.error ? "var(--danger, #b42318)" : undefined,
          }}
        >
          {notice.text}
        </p>
      )}
    </div>
  );
}
