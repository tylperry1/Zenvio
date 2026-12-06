"use client";
import { useCallback, useState, type ReactNode } from "react";
import { Icon } from "../icons";

export type HqTone = "neutral" | "info" | "success" | "warning" | "danger";

export function HqHeading({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="hq-heading">
      <div className="hq-heading-copy">
        {eyebrow && <p className="hq-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="hq-description">{description}</p>}
      </div>
      {actions && <div className="hq-heading-actions">{actions}</div>}
    </header>
  );
}

export function HqPanel({
  title,
  description,
  actions,
  children,
  flush,
  className = "",
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  flush?: boolean;
  className?: string;
}) {
  return (
    <section className={`hq-panel ${flush ? "flush" : ""} ${className}`.trim()}>
      {(title || actions) && (
        <header className="hq-panel-head">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {actions && <div className="hq-panel-actions">{actions}</div>}
        </header>
      )}
      {children != null && children !== false && (
        <div className="hq-panel-body">{children}</div>
      )}
    </section>
  );
}

export function HqKpi({
  label,
  value,
  detail,
  icon,
  tone,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon?: string;
  tone?: HqTone;
}) {
  return (
    <article className={`hq-kpi ${tone ? `tone-${tone}` : ""}`}>
      <div className="hq-kpi-top">
        <span>{label}</span>
        {icon && <Icon name={icon} size={16} />}
      </div>
      <strong>{value}</strong>
      {detail && <p>{detail}</p>}
    </article>
  );
}

export function HqBadge({
  tone = "neutral",
  children,
  dot,
}: {
  tone?: HqTone;
  children: ReactNode;
  dot?: boolean;
}) {
  return (
    <span className={`hq-badge ${tone}`}>
      {dot && <i aria-hidden="true" />}
      {children}
    </span>
  );
}

export function HqAvatar({
  initials,
  tone,
  size = "md",
  muted,
}: {
  initials: string;
  tone: string;
  size?: "sm" | "md" | "lg";
  muted?: boolean;
}) {
  return (
    <span
      className={`hq-avatar ${size} tone-${tone} ${muted ? "muted" : ""}`.trim()}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export function HqStatus({
  status,
  label,
  tone,
  reason,
}: {
  status: string;
  label: string;
  tone: HqTone;
  reason?: string | null;
}) {
  return (
    <span className={`hq-status ${tone}`} title={reason || label}>
      <i aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function HqEmpty({
  icon = "search",
  title,
  children,
  action,
}: {
  icon?: string;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="hq-empty">
      <span className="hq-empty-icon">
        <Icon name={icon} size={20} />
      </span>
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function HqSkeleton({ lines = 4 }: { lines?: number }) {
  return (
    <div className="hq-skeleton" aria-busy="true" aria-label="Loading">
      <span className="hq-skeleton-title" />
      {Array.from({ length: lines }).map((_, index) => (
        <span key={index} className="hq-skeleton-line" />
      ))}
    </div>
  );
}

export function HqTime({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="hq-time muted">Not recorded</span>;
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    return <span className="hq-time muted">Not recorded</span>;
  return (
    <time className="hq-time" dateTime={date.toISOString()}>
      {date.toISOString().slice(0, 16).replace("T", " ")} UTC
    </time>
  );
}

export function money(cents: number | null, currency = "USD") {
  if (cents === null || !Number.isFinite(cents)) return "Not connected";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return `$${(cents / 100).toFixed(2)}`;
  }
}

export function duration(ms: number | null | undefined) {
  if (ms === null || ms === undefined) return "No completed run";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms / 60000)} min`;
}

export function useAction() {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = useCallback(
    async (
      key: string,
      task: () => Promise<unknown>,
      success?: string,
    ): Promise<boolean> => {
      setPending(key);
      setError(null);
      setNotice(null);
      try {
        await task();
        if (success) setNotice(success);
        return true;
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "That action could not complete.",
        );
        return false;
      } finally {
        setPending(null);
      }
    },
    [],
  );

  return { pending, error, notice, run, setError, setNotice };
}

export function HqFlash({
  error,
  notice,
  onDismiss,
}: {
  error?: string | null;
  notice?: string | null;
  onDismiss?: () => void;
}) {
  if (!error && !notice) return null;
  return (
    <div
      className={`hq-flash ${error ? "error" : "success"}`}
      role={error ? "alert" : "status"}
    >
      <span>{error || notice}</span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss message">
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}

export function HqToolbar({
  children,
  meta,
}: {
  children?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <div className="hq-toolbar">
      <div className="hq-toolbar-filters">{children}</div>
      {meta && <div className="hq-toolbar-meta">{meta}</div>}
    </div>
  );
}
