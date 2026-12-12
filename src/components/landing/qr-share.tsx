"use client";
import { useState } from "react";
import { Icon } from "@/components/icons";

/**
 * Share and download for the sample profile QR. Both actions use the real
 * demo URL encoded in the artwork, so the QR is never decorative-only.
 */
export function QrShare({ svg, url }: { svg: string; url: string }) {
  const [note, setNote] = useState("");

  async function share() {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title: "Zenvio", text: "Try the Zenvio demo", url });
        setNote("Shared");
      } else {
        await navigator.clipboard.writeText(url);
        setNote("Demo link copied");
      }
    } catch {
      setNote("Could not share");
    }
  }

  function download() {
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = "zenvio-demo-qr.svg";
    link.click();
    URL.revokeObjectURL(href);
    setNote("QR downloaded");
  }

  return (
    <div className="lp-qr-actions">
      <button type="button" className="lp-icon-button" onClick={share} aria-label="Share the demo link">
        <Icon name="share" size={15} />
      </button>
      <button type="button" className="lp-icon-button" onClick={download} aria-label="Download the QR code">
        <Icon name="download" size={15} />
      </button>
      <span role="status" className="lp-sr-status">
        {note}
      </span>
    </div>
  );
}
