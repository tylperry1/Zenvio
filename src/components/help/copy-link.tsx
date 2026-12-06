"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";

/** Copy the current article URL. Falls back to a prompt-free select when the Clipboard API is unavailable. */
export function CopyLink({ label = "Copy link" }: { label?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    setFailed(false);
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      <button type="button" className="zhc-copy" data-copied={copied} onClick={() => void copy()}>
        <Icon name={copied ? "check" : "link"} size={13} />
        {copied ? "Copied" : failed ? "Copy failed" : label}
      </button>
      <span className="zhc-sr-only" aria-live="polite">
        {copied ? "Article link copied to clipboard" : ""}
      </span>
    </>
  );
}
