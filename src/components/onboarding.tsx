"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Badge, MeterBar, Notice, Panel } from "./ds";
import { Icon } from "./icons";
import { Modal } from "./modal";
import { industries } from "@/lib/contractor";
import type { WorkspaceData } from "@/lib/types";

const DISMISSED_KEY = "zenvio-setup-dismissed";
const LINK_SKIPPED_KEY = "zenvio-link-prompt-skipped";

// Legacy accounts may still use a generated "host-<id>" address.
export const hasGeneratedLink = (slug: string) => /^host-[0-9a-f]{32}$/.test(slug);

export function suggestSlug(name: string) {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base.length >= 3 ? base : "";
}

/** Compact label for service cards; hide host-uuid noise until a short address is chosen. */
export function bookingLinkLabel(hostSlug: string, eventSlug?: string) {
  if (!hostSlug || hasGeneratedLink(hostSlug)) return "Choose a short booking address";
  const path = eventSlug ? `${hostSlug}/${eventSlug}` : hostSlug;
  return `gozenvio.com/book/${path}`;
}

function stored(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function store(key: string) {
  try {
    localStorage.setItem(key, "1");
  } catch {}
}

export function useLinkPrompt(data: WorkspaceData | null, demo: boolean) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (data && !demo && hasGeneratedLink(data.profile.slug) && !stored(LINK_SKIPPED_KEY))
      setOpen(true);
  }, [data, demo]);
  return {
    open,
    show: () => setOpen(true),
    close: () => {
      store(LINK_SKIPPED_KEY);
      setOpen(false);
    },
    done: () => setOpen(false),
  };
}

export function BookingLinkPrompt({
  data,
  busy,
  onSave,
  onClose,
}: {
  data: WorkspaceData;
  busy: boolean;
  onSave: (slug: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(
    hasGeneratedLink(data.profile.slug)
      ? suggestSlug(data.profile.company || data.profile.name)
      : data.profile.slug,
  );
  const [industry, setIndustry] = useState("general");
  const valid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length >= 3;
  const origin = typeof window === "undefined" ? "" : window.location.host;
  return (
    <Modal title="Choose your booking link" onClose={() => !busy && onClose()}>
      <form
        className="link-prompt"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          if (industry !== "general") {
            const industryRes = await fetch("/api/profile/details", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "industry", industry }),
            }).catch(() => null);
            if (!industryRes?.ok) {
              // Keep going with slug save; industry can be set later in Business Profile.
            }
          }
          if ((await onSave(value)) && industry !== "general") window.location.reload();
        }}
      >
        <p>
          This is the address you share with clients. Pick something short and
          recognizable — you can change it later in Settings.
        </p>
        <label>
          Booking link
          <span className="link-prompt-field">
            <span>{origin}/book/</span>
            <input
              autoFocus
              value={value}
              maxLength={60}
              onChange={(e) =>
                setValue(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))
              }
              aria-describedby="link-prompt-help"
            />
          </span>
        </label>
        <small id="link-prompt-help">
          Lowercase letters, numbers, and hyphens. At least 3 characters.
        </small>
        <label>
          What kind of business is this?
          <select value={industry} onChange={(e) => setIndustry(e.target.value)}>
            {industries.map((i) => (
              <option key={i.id} value={i.id}>
                {i.label}
              </option>
            ))}
          </select>
        </label>
        <small>
          Trades get job requests, estimates, work authorization and deposits. You can change this in Settings.
        </small>
        <div className="link-prompt-actions">
          <button type="button" className="button secondary small" disabled={busy} onClick={onClose}>
            Not now
          </button>
          <button className="button primary small" disabled={busy || !valid}>
            {busy ? "Saving…" : "Save link"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

type Step = {
  id: string;
  title: string;
  detail: string;
  done: boolean;
  action: { label: string; href?: string; onClick?: () => void; node?: ReactNode };
};

export function SetupChecklist({
  data,
  demo,
  base,
  onChooseLink,
  onCopyLink,
}: {
  data: WorkspaceData;
  demo: boolean;
  base: string;
  onChooseLink: () => void;
  onCopyLink: ReactNode;
}) {
  const [dismissed, setDismissed] = useState(true);
  const [calendar, setCalendar] = useState<{ configured: boolean; connected: boolean } | null>(null);
  const [calendarError, setCalendarError] = useState("");
  const [calendarRetry, setCalendarRetry] = useState(0);
  useEffect(() => setDismissed(stored(DISMISSED_KEY)), []);
  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    setCalendarError("");
    fetch("/api/calendars/google", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "Calendar connection status couldn’t be checked.");
        return d;
      })
      .then((d) => {
        if (!cancelled) setCalendar({ configured: !!d.configured, connected: (d.connections || []).length > 0 });
      })
      .catch((e) => {
        if (!cancelled)
          setCalendarError(
            e instanceof Error ? e.message : "Calendar connection status couldn’t be checked.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [demo, calendarRetry]);
  const steps: Step[] = [
    {
      id: "link",
      title: "Choose your booking link",
      detail: "A short, recognizable address for clients.",
      done: !hasGeneratedLink(data.profile.slug),
      action: { label: "Choose link", onClick: onChooseLink },
    },
    {
      id: "profile",
      title: "Introduce yourself",
      detail: "Add a headline and short bio to your booking page.",
      done: !!(data.profile.headline || data.profile.bio),
      action: { label: "Edit profile", href: `${base}?view=settings` },
    },
    {
      id: "hours",
      title: "Set your weekly hours",
      detail: "Guests can only book inside your availability.",
      done: data.availability.length > 0,
      action: { label: "Set hours", href: `${base}?view=availability` },
    },
    ...(calendar?.configured
      ? [
          {
            id: "calendar",
            title: "Connect your calendar",
            detail: "Avoid double-booking with your existing events.",
            done: calendar.connected,
            action: { label: "Connect", href: "/app/connections" },
          },
        ]
      : []),
    {
      id: "share",
      title: "Share your page and get a first booking",
      detail: "Share from this device, or copy the link for email and messages.",
      done: (data.bookingCount ?? data.bookings.length) > 0,
      action: { label: "Share link", node: onCopyLink },
    },
  ];
  const complete = steps.filter((s) => s.done).length;
  if (dismissed || complete === steps.length) return null;
  return (
    <Panel
      title="Get set up"
      description={`${complete} of ${steps.length} done`}
      actions={
        <button
          type="button"
          className="ds-btn ghost sm"
          aria-label="Hide setup checklist"
          onClick={() => {
            store(DISMISSED_KEY);
            setDismissed(true);
          }}
        >
          <Icon name="close" size={16} />
        </button>
      }
    >
      <MeterBar label="Setup progress" value={complete} max={steps.length} detail={`${complete}/${steps.length}`} />
      {calendarError && (
        <Notice tone="warning">
          {calendarError} Calendar setup status may be stale.{" "}
          <button type="button" className="ds-btn ghost sm" onClick={() => setCalendarRetry((n) => n + 1)}>
            Retry
          </button>
        </Notice>
      )}
      <ol className="setup-checklist-list">
        {steps.map((step) => (
          <li key={step.id} className={step.done ? "done" : ""}>
            <span className="setup-check" aria-hidden="true">
              {step.done && <Icon name="check" size={14} />}
            </span>
            <div>
              <b>{step.title}</b>
              <small>{step.detail}</small>
            </div>
            {step.done ? (
              <Badge tone="success">Done</Badge>
            ) : step.action.node ? (
              step.action.node
            ) : step.action.href ? (
              <Link className="ds-btn ghost sm" href={step.action.href}>
                {step.action.label}
              </Link>
            ) : (
              <button type="button" className="ds-btn ghost sm" onClick={step.action.onClick}>
                {step.action.label}
              </button>
            )}
          </li>
        ))}
      </ol>
    </Panel>
  );
}
