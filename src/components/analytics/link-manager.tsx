"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Panel } from "@/components/ds";
import type { LinkPerformance } from "@/lib/analytics/types";

type Draft = { name: string; slug: string; destination: string; campaign: string; source: string; medium: string; expires: string };

const empty: Draft = { name: "", slug: "", destination: "", campaign: "", source: "", medium: "", expires: "" };

const slugify = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

export function LinkManager({ links }: { links: LinkPerformance[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(empty);
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; destination: string } | null>(null);

  async function send(method: "POST" | "PATCH", payload: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/analytics/links", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "That change was not saved.");
      router.refresh();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That change was not saved.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Tracked links"
      description="Create a first-party short link at /l/{slug}. Destinations are https-only, private networks are refused, and every destination change is audited."
    >
      <form
        className="an-links-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const created = await send("POST", {
            name: draft.name,
            slug: draft.slug || slugify(draft.name),
            destination: draft.destination,
            campaign: draft.campaign || null,
            source: draft.source || null,
            medium: draft.medium || null,
            expiresAt: draft.expires || null,
          });
          if (created) {
            setDraft(empty);
            setSlugTouched(false);
          }
        }}
      >
        <label>
          <span>Name</span>
          <input
            value={draft.name}
            onChange={(event) => {
              const name = event.target.value;
              setDraft((current) => ({ ...current, name, slug: slugTouched ? current.slug : slugify(name) }));
            }}
            placeholder="Spring launch"
            required
            maxLength={80}
          />
        </label>
        <label>
          <span>Short slug</span>
          <input
            value={draft.slug}
            onChange={(event) => {
              setSlugTouched(true);
              setDraft((current) => ({ ...current, slug: slugify(event.target.value) }));
            }}
            placeholder="spring-launch"
            required
            pattern="[a-z0-9][a-z0-9-]{1,63}"
          />
        </label>
        <label>
          <span>Destination (https URL or /path)</span>
          <input
            value={draft.destination}
            onChange={(event) => setDraft((current) => ({ ...current, destination: event.target.value }))}
            placeholder="https://gozenvio.com/pricing"
            required
          />
        </label>
        <label>
          <span>Campaign</span>
          <input
            value={draft.campaign}
            onChange={(event) => setDraft((current) => ({ ...current, campaign: event.target.value }))}
            placeholder="spring"
          />
        </label>
        <label>
          <span>Source</span>
          <input
            value={draft.source}
            onChange={(event) => setDraft((current) => ({ ...current, source: event.target.value }))}
            placeholder="newsletter"
          />
        </label>
        <label>
          <span>Medium</span>
          <input
            value={draft.medium}
            onChange={(event) => setDraft((current) => ({ ...current, medium: event.target.value }))}
            placeholder="email"
          />
        </label>
        <label>
          <span>Expires (optional)</span>
          <input
            type="date"
            value={draft.expires}
            onChange={(event) => setDraft((current) => ({ ...current, expires: event.target.value }))}
          />
        </label>
        <label>
          <span>&nbsp;</span>
          <button className="ds-btn" type="submit" disabled={busy}>
            {busy ? "Saving…" : "Create link"}
          </button>
        </label>
      </form>
      {error && <p className="an-note" style={{ color: "var(--danger, #b91c1c)" }}>{error}</p>}
      <div className="ds-table-wrap" style={{ marginTop: 12 }}>
        <table className="ds-table">
          <thead>
            <tr>
              <th scope="col">Link</th>
              <th scope="col">Destination</th>
              <th scope="col" className="an-num">
                Clicks
              </th>
              <th scope="col" className="an-num">
                Unique
              </th>
              <th scope="col" className="an-num">
                Bots
              </th>
              <th scope="col" className="an-num">
                Signups
              </th>
              <th scope="col">Status</th>
              <th scope="col" />
            </tr>
          </thead>
          <tbody>
            {links.length ? (
              links.map((link) => (
                <tr key={link.id}>
                  <td>
                    <Link href={`/admin/analytics?tab=links&link=${link.slug}`}>{link.name}</Link>
                    <br />
                    <code className="an-code">/l/{link.slug}</code>
                  </td>
                  <td>
                    {editing?.id === link.id ? (
                      <span style={{ display: "flex", gap: 6 }}>
                        <input
                          value={editing.destination}
                          onChange={(event) => setEditing({ id: link.id, destination: event.target.value })}
                          style={{ minWidth: 220 }}
                        />
                        <button
                          className="ds-btn ds-btn-secondary"
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            if (await send("PATCH", { id: link.id, destination: editing.destination })) setEditing(null);
                          }}
                        >
                          Save
                        </button>
                      </span>
                    ) : (
                      <span title={link.destination}>{link.destination.length > 48 ? `${link.destination.slice(0, 48)}…` : link.destination}</span>
                    )}
                  </td>
                  <td className="an-num">{link.clicks}</td>
                  <td className="an-num">{link.uniqueVisitors}</td>
                  <td className="an-num">{link.botClicks}</td>
                  <td className="an-num">{link.registrations}</td>
                  <td>
                    <Badge tone={link.enabled ? "success" : "neutral"} dot>
                      {link.enabled ? "Active" : "Disabled"}
                    </Badge>
                    {link.expiresAt && <small className="an-note"> · expires {new Date(link.expiresAt).toLocaleDateString()}</small>}
                  </td>
                  <td>
                    <div className="an-link-row-actions">
                      <button className="ds-btn ds-btn-secondary" type="button" onClick={() => setEditing({ id: link.id, destination: link.destination })}>
                        Edit
                      </button>
                      <a className="ds-btn ds-btn-secondary" href={`/api/admin/analytics/links/qr?slug=${link.slug}`} target="_blank" rel="noreferrer">
                        QR
                      </a>
                      <button
                        className="ds-btn ds-btn-secondary"
                        type="button"
                        disabled={busy}
                        onClick={() => send("PATCH", { id: link.id, enabled: !link.enabled })}
                      >
                        {link.enabled ? "Disable" : "Enable"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={8}>No tracked links yet. Create the first one above.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
