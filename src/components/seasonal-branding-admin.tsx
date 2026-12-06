"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Assets = {
  wordmark: string;
  wordmarkReversed: string;
  symbol: string;
  symbolReversed: string;
  accent: string | null;
  symbolAccent: string | null;
  icon192: string;
  icon512: string;
  maskable512: string;
  apple180: string;
  favicon32: string;
};

type Theme = {
  slug: string;
  label: string;
  description: string;
  kind: "builtin" | "custom";
  enabled: boolean;
  priority: number;
  accent: string;
  startsOn: string | null;
  endsOn: string | null;
  startTime: string | null;
  endTime: string | null;
  startsOnRule: string | null;
  endsOnRule: string | null;
  startsAt: string | null;
  endsAt: string | null;
  version: number;
  assets: Assets;
  window: string;
  activeNow: boolean;
};

type Next = { at: string; themeSlug: string | null; label: string; reason: string } | null;

type Snapshot = {
  config: {
    mode: "scheduled" | "manual" | "off";
    manualTheme: string | null;
    manualExpiresAt: string | null;
    timezone: string;
    updatedAt: string | null;
  };
  active: string | null;
  activeLabel: string;
  activeReason: string;
  activeDescription: string;
  conflicts: string[];
  conflictNote: string | null;
  next: Next;
  upcoming: { at: string; themeSlug: string | null; label: string; reason: string }[];
  source: "database" | "fallback";
  themes: Theme[];
  defaultAssets: Assets;
  builtinSlugs: string[];
  history: {
    id: string;
    theme: string;
    previous_theme: string | null;
    action: string;
    source: string | null;
    actor_id: string | null;
    detail: Record<string, unknown>;
    created_at: string;
  }[];
};

type Draft = {
  startsOn: string;
  endsOn: string;
  startTime: string;
  endTime: string;
  priority: string;
  enabled: boolean;
};

const MODE_LABEL = { automatic: "Automatic", manual: "Manual override", off: "Default" } as const;

function when(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function modeName(mode: Snapshot["config"]["mode"]) {
  return mode === "scheduled" ? "Automatic" : mode === "manual" ? "Manual" : "Default";
}

export function SeasonalBrandingAdmin() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [mode, setMode] = useState<Snapshot["config"]["mode"]>("scheduled");
  const [manualTheme, setManualTheme] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [timezone, setTimezone] = useState("America/New_York");
  const [previewSlug, setPreviewSlug] = useState<string | null>(null);
  const [previewDark, setPreviewDark] = useState(false);
  const [previewMobile, setPreviewMobile] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draftTheme, setDraftTheme] = useState({
    slug: "",
    label: "",
    description: "",
    accent: "#365cff",
    startsOn: "",
    endsOn: "",
    priority: "50",
  });

  const apply = useCallback((next: Snapshot) => {
    setData(next);
    setMode(next.config.mode);
    setManualTheme(next.config.manualTheme ?? "");
    setExpiresAt(next.config.manualExpiresAt ? next.config.manualExpiresAt.slice(0, 16) : "");
    setTimezone(next.config.timezone);
    setDrafts(
      Object.fromEntries(
        next.themes.map((theme) => [
          theme.slug,
          {
            startsOn: theme.startsOn ?? "",
            endsOn: theme.endsOn ?? "",
            startTime: theme.startTime ?? "",
            endTime: theme.endTime ?? "",
            priority: String(theme.priority),
            enabled: theme.enabled,
          },
        ]),
      ),
    );
  }, []);

  useEffect(() => {
    fetch("/api/admin/branding/seasonal", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Unable to load seasonal branding.");
        apply(payload);
      })
      .catch((err: Error) => setError(err.message));
  }, [apply]);

  async function send(method: "PATCH" | "PUT" | "POST", payload: Record<string, unknown>, label: string) {
    setBusy(label);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/branding/seasonal", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "That change could not be saved.");
      apply(result);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy("");
    }
  }

  const themes = data?.themes ?? [];
  const previewTheme = useMemo(
    () => themes.find((theme) => theme.slug === previewSlug) ?? null,
    [themes, previewSlug],
  );

  async function uploadOverlay(slug: string, kind: "icon_overlay" | "wordmark_overlay", file: File | null) {
    if (!file) return;
    if (file.size > 900_000) {
      setError("Keep overlays under 900 KB.");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Unable to read that file."));
      reader.readAsDataURL(file);
    }).catch((err: Error) => {
      setError(err.message);
      return "";
    });
    if (!dataUrl) return;
    const ok = await send("POST", { action: "upload", slug, kind, dataUrl }, `upload-${kind}`);
    if (ok) setNotice(`${kind === "icon_overlay" ? "Icon" : "Wordmark"} overlay saved. The icon and previews now use it.`);
  }

  if (error && !data) return <p className="notice" role="alert">{error}</p>;
  if (!data) return <p>Loading seasonal branding…</p>;

  const assets = previewTheme?.assets ?? data.defaultAssets;
  const previewLabel = previewTheme?.label ?? "Original Zenvio";
  const overrideActive = data.config.mode === "manual";

  return (
    <div className="sb-root">
      <section className="sb-hero" aria-labelledby="sb-now">
        <div>
          <span className="sb-eyebrow">Active now</span>
          <h2 id="sb-now">{data.activeLabel}</h2>
          <p>{data.activeDescription}</p>
          <p className="sb-meta">
            <span className={`sb-badge sb-badge-${data.config.mode}`}>{modeName(data.config.mode)}</span>
            <span>Time zone {data.config.timezone}</span>
            <span>{data.source === "database" ? "Live configuration" : "Default branding (no database connected)"}</span>
          </p>
        </div>
        <div className="sb-hero-art" aria-hidden={data.active ? undefined : true}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={data.active ? data.themes.find((t) => t.slug === data.active)?.assets.icon192 ?? data.defaultAssets.icon192 : data.defaultAssets.icon192} alt="" width={88} height={88} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={data.active ? data.themes.find((t) => t.slug === data.active)?.assets.wordmark ?? data.defaultAssets.wordmark : data.defaultAssets.wordmark} alt="" height={30} />
        </div>
      </section>

      <div className="sb-cols">
        <section className="sb-panel" aria-labelledby="sb-next">
          <h3 id="sb-next">When it changes next</h3>
          {data.next ? (
            <>
              <p className="sb-big">{data.next.label}</p>
              <p className="sb-meta">Starts {when(data.next.at)} · {data.config.timezone}</p>
            </>
          ) : (
            <p>No scheduled change in the next year. The current theme stays until you change it.</p>
          )}
          {data.conflictNote && <p className="sb-hint">{data.conflictNote}</p>}
          {overrideActive && (
            <p className="sb-hint">
              A manual override is in effect{data.config.manualExpiresAt ? ` until ${when(data.config.manualExpiresAt)}` : " with no end date"}. The
              calendar resumes automatically when it ends or when you switch back.
            </p>
          )}
        </section>

        <section className="sb-panel" aria-labelledby="sb-controls">
          <h3 id="sb-controls">Control</h3>
          <div className="sb-form">
            <label>
              Mode
              <select value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
                <option value="scheduled">Automatic — follow the schedule</option>
                <option value="manual">Manual — pin one theme</option>
                <option value="off">Default — original Zenvio logo</option>
              </select>
            </label>
            <label>
              Theme
              <select value={manualTheme} onChange={(event) => setManualTheme(event.target.value)} disabled={mode !== "manual"}>
                <option value="">Choose a theme…</option>
                {themes
                  .filter((theme) => theme.enabled)
                  .map((theme) => (
                    <option key={theme.slug} value={theme.slug}>
                      {theme.label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Override ends <small>Optional. Leave empty to keep it until you change it.</small>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(event) => setExpiresAt(event.target.value)}
                disabled={mode !== "manual"}
              />
            </label>
            <label>
              Company time zone
              <input value={timezone} onChange={(event) => setTimezone(event.target.value)} maxLength={64} />
              <small>IANA name. Dates and times are evaluated in this zone, including daylight saving.</small>
            </label>
            <div className="sb-actions">
              <button
                type="button"
                className="ui-btn ui-btn-primary"
                disabled={Boolean(busy)}
                onClick={async () => {
                  const ok = await send(
                    "PATCH",
                    {
                      mode,
                      manualTheme: manualTheme || null,
                      manualExpiresAt: mode === "manual" && expiresAt ? new Date(expiresAt).toISOString() : null,
                      timezone,
                    },
                    "save",
                  );
                  if (ok) setNotice("Branding saved. The website and manifest now use this setting.");
                }}
              >
                {busy === "save" ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                className="ui-btn ui-btn-secondary"
                disabled={Boolean(busy)}
                onClick={async () => {
                  const ok = await send("POST", { action: "automatic" }, "automatic");
                  if (ok) setNotice("Back on the automatic calendar.");
                }}
              >
                Use automatic
              </button>
              <button
                type="button"
                className="ui-btn ui-btn-secondary"
                disabled={Boolean(busy)}
                onClick={async () => {
                  const ok = await send("POST", { action: "restore" }, "restore");
                  if (ok) setNotice("Original Zenvio branding restored everywhere.");
                }}
              >
                Restore original
              </button>
            </div>
            {error && <p className="notice" role="alert">{error}</p>}
            {notice && <p className="notice success" role="status">{notice}</p>}
          </div>
        </section>
      </div>

      <section className="sb-panel" aria-labelledby="sb-preview">
        <div className="sb-head">
          <h3 id="sb-preview">Preview</h3>
          <div className="sb-toggle">
            <label>
              Theme
              <select value={previewSlug ?? ""} onChange={(event) => setPreviewSlug(event.target.value || null)}>
                <option value="">Original Zenvio</option>
                {themes.map((theme) => (
                  <option key={theme.slug} value={theme.slug}>
                    {theme.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="ui-btn ui-btn-secondary" aria-pressed={previewDark} onClick={() => setPreviewDark(!previewDark)}>
              {previewDark ? "Dark" : "Light"}
            </button>
            <button type="button" className="ui-btn ui-btn-secondary" aria-pressed={previewMobile} onClick={() => setPreviewMobile(!previewMobile)}>
              {previewMobile ? "Mobile" : "Desktop"}
            </button>
          </div>
        </div>
        <p className="sb-hint">Preview only. Nothing is published until you save a mode or theme.</p>
        <div className="sb-compare">
          <figure className={`sb-browser ${previewDark ? "is-dark" : ""} ${previewMobile ? "is-mobile" : ""}`}>
            <div className="sb-browser-bar" aria-hidden="true"><i /><i /><i /></div>
            <div className="sb-browser-header">
              <span className="sb-lockup">
                {assets.accent && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="sb-lockup-accent" src={assets.accent} alt="" aria-hidden="true" />
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewDark ? "/brand/zenvio-reversed.svg" : "/brand/zenvio-primary.svg"}
                  alt={`${previewLabel} header logo`}
                  height={28}
                />
              </span>
              <nav aria-hidden="true"><span>Product</span><span>Pricing</span><span>Resources</span></nav>
              <span className="sb-browser-cta">Start free</span>
            </div>
            <div className="sb-browser-body">
              <b>Good things, on the calendar.</b>
              <span>Share one link. Keep every booking, client and agreement together.</span>
            </div>
            <div className="sb-browser-footer">
              <span className="sb-lockup">
                {assets.symbolAccent && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="sb-lockup-accent" src={assets.symbolAccent} alt="" aria-hidden="true" />
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewDark ? "/brand/zenvio-symbol-reversed.svg" : "/brand/zenvio-symbol.svg"} alt="" height={22} />
              </span>
              <span>© {new Date().getFullYear()} Zenvio</span>
              <span>Privacy · Terms</span>
            </div>
          </figure>
          <figure className="sb-browser sb-compare-original">
            <div className="sb-browser-bar" aria-hidden="true"><i /><i /><i /></div>
            <div className="sb-browser-header">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={data.defaultAssets.wordmark} alt="Original Zenvio header logo" height={28} />
              <nav aria-hidden="true"><span>Product</span><span>Pricing</span><span>Resources</span></nav>
              <span className="sb-browser-cta">Start free</span>
            </div>
            <div className="sb-browser-body">
              <b>Good things, on the calendar.</b>
              <span>Share one link. Keep every booking, client and agreement together.</span>
            </div>
            <div className="sb-browser-footer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={data.defaultAssets.symbol} alt="" height={22} />
              <span>© {new Date().getFullYear()} Zenvio</span>
              <span>Privacy · Terms</span>
            </div>
          </figure>
        </div>
        <div className="sb-pwa">
          <div className="sb-pwa-card">
            <div className="sb-phone">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={assets.icon192} alt={`${previewLabel} app icon`} width={72} height={72} />
              <small>Zenvio</small>
            </div>
            <div>
              <b>Installed app icon</b>
              <p className="sb-meta">Home screen uses the 192 and 512 icons and the maskable variant from the manifest.</p>
              <div className="sb-sizes">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={assets.icon192} alt="192 pixel icon" width={48} height={48} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={assets.maskable512} alt="Maskable 512 pixel icon" width={48} height={48} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={assets.apple180} alt="Apple touch icon" width={48} height={48} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={assets.favicon32} alt="Favicon" width={32} height={32} />
              </div>
            </div>
          </div>
          <div className="sb-pwa-card">
            <b>Coming up</b>
            {data.upcoming.length === 0 ? (
              <p className="sb-meta">No upcoming changes found.</p>
            ) : (
              <ul className="sb-upcoming">
                {data.upcoming.map((entry) => (
                  <li key={entry.at + entry.label}>
                    <span>{entry.label}</span>
                    <small>{when(entry.at)}</small>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="sb-panel" aria-labelledby="sb-schedule">
        <h3 id="sb-schedule">Schedule</h3>
        <p className="sb-hint">
          Annual windows repeat every year; Thanksgiving and Easter are computed from the calendar, not pinned to a date. The
          higher priority wins when windows overlap. Enable or disable any theme without deleting it.
        </p>
        <div className="sb-scroll">
          <table className="ds-table sb-table">
            <thead>
              <tr>
                <th scope="col">Theme</th>
                <th scope="col">Start</th>
                <th scope="col">End</th>
                <th scope="col">Times</th>
                <th scope="col">Priority</th>
                <th scope="col">On</th>
                <th scope="col"><span className="sr-only">Save</span></th>
              </tr>
            </thead>
            <tbody>
              {themes.map((theme) => {
                const draft = drafts[theme.slug] ?? {
                  startsOn: theme.startsOn ?? "",
                  endsOn: theme.endsOn ?? "",
                  startTime: theme.startTime ?? "",
                  endTime: theme.endTime ?? "",
                  priority: String(theme.priority),
                  enabled: theme.enabled,
                };
                const dirty =
                  draft.startsOn !== (theme.startsOn ?? "") ||
                  draft.endsOn !== (theme.endsOn ?? "") ||
                  draft.startTime !== (theme.startTime ?? "") ||
                  draft.endTime !== (theme.endTime ?? "") ||
                  draft.priority !== String(theme.priority) ||
                  draft.enabled !== theme.enabled;
                return (
                  <tr key={theme.slug} className={theme.activeNow ? "is-active" : ""}>
                    <th scope="row">
                      <span className="sb-dot" style={{ background: theme.accent }} aria-hidden="true" />
                      {theme.label}
                      {theme.kind === "custom" && <small className="sb-tag">Custom</small>}
                      {theme.startsOnRule || theme.endsOnRule ? (
                        <small className="sb-tag">{theme.startsOnRule || theme.endsOnRule}</small>
                      ) : null}
                      <small className="sb-window">{theme.window}</small>
                    </th>
                    <td>
                      <input
                        aria-label={`${theme.label} start date`}
                        placeholder="MM-DD"
                        value={draft.startsOn}
                        onChange={(event) => setDrafts({ ...drafts, [theme.slug]: { ...draft, startsOn: event.target.value } })}
                        disabled={Boolean(theme.startsOnRule)}
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`${theme.label} end date`}
                        placeholder="MM-DD"
                        value={draft.endsOn}
                        onChange={(event) => setDrafts({ ...drafts, [theme.slug]: { ...draft, endsOn: event.target.value } })}
                        disabled={Boolean(theme.endsOnRule)}
                      />
                    </td>
                    <td>
                      <div className="sb-time">
                        <input
                          aria-label={`${theme.label} start time`}
                          type="time"
                          value={draft.startTime}
                          onChange={(event) => setDrafts({ ...drafts, [theme.slug]: { ...draft, startTime: event.target.value } })}
                        />
                        <input
                          aria-label={`${theme.label} end time`}
                          type="time"
                          value={draft.endTime}
                          onChange={(event) => setDrafts({ ...drafts, [theme.slug]: { ...draft, endTime: event.target.value } })}
                        />
                      </div>
                    </td>
                    <td>
                      <input
                        aria-label={`${theme.label} priority`}
                        type="number"
                        min={0}
                        max={100}
                        value={draft.priority}
                        onChange={(event) => setDrafts({ ...drafts, [theme.slug]: { ...draft, priority: event.target.value } })}
                        className="sb-priority"
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`${theme.label} enabled`}
                        type="checkbox"
                        checked={draft.enabled}
                        onChange={(event) => setDrafts({ ...drafts, [theme.slug]: { ...draft, enabled: event.target.checked } })}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ui-btn ui-btn-secondary sb-save"
                        disabled={!dirty || Boolean(busy)}
                        onClick={async () => {
                          const ok = await send(
                            "PUT",
                            {
                              slug: theme.slug,
                              startsOn: draft.startsOn || null,
                              endsOn: draft.endsOn || null,
                              startTime: draft.startTime || null,
                              endTime: draft.endTime || null,
                              priority: Number(draft.priority || 50),
                              enabled: draft.enabled,
                            },
                            `save-${theme.slug}`,
                          );
                          if (ok) setNotice(`${theme.label} schedule saved.`);
                        }}
                      >
                        {busy === `save-${theme.slug}` ? "Saving…" : "Save"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sb-panel" aria-labelledby="sb-custom">
        <h3 id="sb-custom">Custom theme</h3>
        <p className="sb-hint">
          Create a theme without a deployment. It starts as the original Zenvio artwork with your accent; upload a transparent PNG
          overlay to decorate the icon and lockup. Uploads are re-encoded server-side, and the original logo is never replaced.
        </p>
        <div className="sb-form sb-form-wide">
          <div className="sb-inline">
            <label>
              Name
              <input value={draftTheme.label} onChange={(event) => setDraftTheme({ ...draftTheme, label: event.target.value })} maxLength={60} />
            </label>
            <label>
              Slug
              <input
                value={draftTheme.slug}
                onChange={(event) => setDraftTheme({ ...draftTheme, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })}
                placeholder="anniversary-2027"
                maxLength={40}
              />
            </label>
            <label>
              Accent
              <input type="color" value={draftTheme.accent} onChange={(event) => setDraftTheme({ ...draftTheme, accent: event.target.value })} />
            </label>
          </div>
          <label>
            Description
            <input
              value={draftTheme.description}
              onChange={(event) => setDraftTheme({ ...draftTheme, description: event.target.value })}
              maxLength={240}
              placeholder="What the decoration celebrates"
            />
          </label>
          <div className="sb-inline">
            <label>
              Start
              <input placeholder="MM-DD" value={draftTheme.startsOn} onChange={(event) => setDraftTheme({ ...draftTheme, startsOn: event.target.value })} />
            </label>
            <label>
              End
              <input placeholder="MM-DD" value={draftTheme.endsOn} onChange={(event) => setDraftTheme({ ...draftTheme, endsOn: event.target.value })} />
            </label>
            <label>
              Priority
              <input
                type="number"
                min={0}
                max={100}
                value={draftTheme.priority}
                onChange={(event) => setDraftTheme({ ...draftTheme, priority: event.target.value })}
              />
            </label>
          </div>
          <div className="sb-actions">
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              disabled={Boolean(busy) || !draftTheme.label || !draftTheme.slug}
              onClick={async () => {
                const ok = await send(
                  "PUT",
                  {
                    slug: draftTheme.slug,
                    label: draftTheme.label,
                    description: draftTheme.description,
                    accent: draftTheme.accent,
                    startsOn: draftTheme.startsOn || null,
                    endsOn: draftTheme.endsOn || null,
                    priority: Number(draftTheme.priority || 50),
                    enabled: true,
                  },
                  "create",
                );
                if (ok) setNotice("Custom theme created. Upload an overlay to decorate it.");
              }}
            >
              {busy === "create" ? "Creating…" : "Create theme"}
            </button>
          </div>
        </div>
        {themes.filter((theme) => theme.kind === "custom").length > 0 && (
          <div className="sb-uploads">
            {themes
              .filter((theme) => theme.kind === "custom")
              .map((theme) => (
                <div key={theme.slug} className="sb-upload-row">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={theme.assets.icon192} alt={`${theme.label} icon`} width={44} height={44} />
                  <div>
                    <b>{theme.label}</b>
                    <small>{theme.window}</small>
                  </div>
                  <label className="sb-file">
                    Icon overlay
                    <input
                      type="file"
                      accept="image/png,image/webp"
                      onChange={(event) => void uploadOverlay(theme.slug, "icon_overlay", event.target.files?.[0] ?? null)}
                    />
                  </label>
                  <label className="sb-file">
                    Wordmark overlay
                    <input
                      type="file"
                      accept="image/png,image/webp"
                      onChange={(event) => void uploadOverlay(theme.slug, "wordmark_overlay", event.target.files?.[0] ?? null)}
                    />
                  </label>
                  <button
                    type="button"
                    className="ui-btn ui-btn-secondary"
                    disabled={Boolean(busy)}
                    onClick={async () => {
                      const ok = await send("POST", { action: "delete-theme", slug: theme.slug }, `delete-${theme.slug}`);
                      if (ok) setNotice(`${theme.label} deleted.`);
                    }}
                  >
                    Delete
                  </button>
                </div>
              ))}
          </div>
        )}
      </section>

      <section className="sb-panel" aria-labelledby="sb-history">
        <h3 id="sb-history">History</h3>
        {data.history.length === 0 ? (
          <p>No branding changes recorded yet.</p>
        ) : (
          <div className="sb-scroll">
            <table className="ds-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Theme</th>
                  <th scope="col">Change</th>
                  <th scope="col">Source</th>
                  <th scope="col">By</th>
                </tr>
              </thead>
              <tbody>
                {data.history.map((entry) => (
                  <tr key={entry.id}>
                    <td>{when(entry.created_at)}</td>
                    <td>
                      {entry.theme}
                      {entry.previous_theme ? <small> from {entry.previous_theme}</small> : null}
                    </td>
                    <td>{entry.action.replace(/_/g, " ")}</td>
                    <td>{entry.source ?? "admin"}</td>
                    <td>{entry.actor_id ? `admin ${entry.actor_id.slice(0, 8)}` : "scheduler"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="sb-note">
        The original Zenvio logo is the permanent fallback and is never redrawn. Installed apps refresh their icon on their own
        schedule: Android usually within a day of the manifest changing, iOS only when the home-screen icon is re-added. Website
        logos, favicons and the manifest all read the same configuration, so they always agree.
      </p>
    </div>
  );
}
