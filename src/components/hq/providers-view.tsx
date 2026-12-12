"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { hqPost } from "./client";
import type { ProviderModelRow, ProvidersPayload } from "./types";
import {
  HqBadge,
  HqEmpty,
  HqFlash,
  HqHeading,
  HqPanel,
  HqStatus,
  HqTime,
  useAction,
} from "./ui";

type ProviderProbe = {
  ok: boolean;
  provider: "gemini" | "groq";
  requestedModel: string;
  model: string;
  latencyMs: number;
  output: string | null;
  reason: string | null;
  kind: string | null;
  error: string | null;
  remediation: string | null;
  retryAt: string | null;
};

const providerName = (provider: "gemini" | "groq") =>
  provider === "groq" ? "Groq" : "Google Gemini";

function statusTone(status: ProviderModelRow["status"]) {
  if (status === "available") return "success" as const;
  if (status === "unavailable" || status === "retired") return "danger" as const;
  return "warning" as const;
}

function statusLabel(status: ProviderModelRow["status"]) {
  if (status === "available") return "Available";
  if (status === "unavailable") return "Not offered";
  if (status === "retired") return "Retired";
  return "Not checked";
}

export function ProvidersView({
  data,
  reload,
}: {
  data: ProvidersPayload;
  reload: () => Promise<void>;
}) {
  const { gateway, settings, audit, retiredModels } = data;
  const action = useAction();
  const [probes, setProbes] = useState<
    Partial<Record<string, ProviderProbe>>
  >({});
  const [catalog, setCatalog] = useState<ProviderModelRow[]>(data.models || []);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);

  useEffect(() => {
    setCatalog(data.models || []);
  }, [data.models]);

  // One probe per model. The catalog below owns the only test buttons.
  async function runProbe(provider: "gemini" | "groq", model: string) {
    const key = `${provider}:${model}`;
    await action.run(key, async () => {
      const response = await hqPost<{ result: ProviderProbe }>({
        action: "provider-test",
        provider,
        model,
      });
      setProbes((current) => ({ ...current, [key]: response.result }));
      const result = response.result;
      action.setNotice(
        result.ok
          ? `${providerName(provider)} served ${result.model} in ${result.latencyMs} ms.`
          : `${providerName(provider)}: ${result.error || "the probe failed."}${
              result.remediation ? ` ${result.remediation}` : ""
            }`,
      );
    });
  }

  return (
    <>
      <HqHeading
        eyebrow="Administration"
        title="AI providers & usage"
        description="Free-tier inference only. Paid providers are blocked at the gateway, the spend ceiling is $0, and exhausted capacity queues work instead of falling back."
        actions={
          <HqStatus
            status={gateway.ready ? "idle" : "waiting"}
            label={
              gateway.ready
                ? `Ready · ${gateway.activeProvider} · ${gateway.activeModel}`
                : "No free capacity ready"
            }
            tone={gateway.ready ? "success" : "warning"}
          />
        }
      />

      <HqFlash
        error={action.error}
        notice={action.notice}
        onDismiss={() => {
          action.setError(null);
          action.setNotice(null);
        }}
      />

      <div className="hq-kpis">
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Requests today</span></div>
          <strong>{gateway.usedToday.requests}/{gateway.limits.dailyRequests}</strong>
          <p>Across free providers</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Tokens today</span></div>
          <strong>{gateway.usedToday.tokens.toLocaleString()}</strong>
          <p>of {gateway.limits.dailyTokens.toLocaleString()} configured</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Spend ceiling</span></div>
          <strong>$0.00</strong>
          <p>Hard-coded, not a setting</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Paid providers</span></div>
          <strong>Blocked</strong>
          <p>{gateway.paidProvidersBlocked ? "Enforced at the gateway" : "Guard missing"}</p>
        </article>
      </div>

      <HqPanel
        title="Providers"
        description="Keys are read server-side from the encrypted vault or environment. They are never returned to the browser."
        flush
      >
        <div className="hq-table-wrap">
          <table className="hq-table">
            <thead>
              <tr>
                <th>Provider</th>
                <th>Configured</th>
                <th>Routed model</th>
                <th>Today</th>
                <th>Quota state</th>
                <th>Routed model check</th>
              </tr>
            </thead>
            <tbody>
              {gateway.providers.map((provider) => {
                const scheduled =
                  settings.provider_primary === provider.provider
                    ? settings.model_primary
                    : settings.provider_secondary === provider.provider
                      ? settings.model_secondary
                      : null;
                const routedProbe = scheduled
                  ? probes[`${provider.provider}:${scheduled}`]
                  : undefined;
                return (
                  <tr key={provider.provider}>
                    <td>
                      <b>{provider.label}</b>
                      <span className="hq-cell-note">
                        {settings.provider_primary === provider.provider
                          ? "Primary"
                          : settings.provider_secondary === provider.provider
                            ? "Secondary"
                            : "Configured, not routed"}
                      </span>
                    </td>
                    <td>
                      <HqBadge tone={provider.configured ? "success" : "warning"}>
                        {provider.configured ? "Key present" : "Not configured"}
                      </HqBadge>
                    </td>
                    <td className="hq-cell-wrap">
                      <code>{scheduled || "—"}</code>
                    </td>
                    <td>
                      {provider.today.requests} requests
                      <span className="hq-cell-note">
                        {provider.today.inputTokens + provider.today.outputTokens} tokens
                      </span>
                      <span className="hq-cell-note">{provider.today.failures} failures</span>
                    </td>
                    <td>
                      {provider.quotaLimitedUntil ? (
                        <span className="hq-cell-danger">
                          Cooling down until <HqTime value={provider.quotaLimitedUntil} />
                        </span>
                      ) : (
                        <span className="hq-cell-note">Available</span>
                      )}
                    </td>
                    <td>
                      {routedProbe ? (
                        <span
                          className={routedProbe.ok ? "hq-cell-note" : "hq-cell-danger"}
                        >
                          {routedProbe.ok
                            ? `Verified · ${routedProbe.model} · ${routedProbe.latencyMs} ms`
                            : `Failed · ${routedProbe.kind || routedProbe.reason || "error"}`}
                        </span>
                      ) : (
                        <span className="hq-cell-note">
                          {scheduled ? "Not tested — use the catalog below" : "No model routed"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </HqPanel>

      <HqPanel
        title="Model catalog"
        description="Fetch the provider's own model list, test one call against a model, then activate it. Retired identifiers can never be selected, and a model that is not confirmed available cannot be activated."
        actions={
          <button
            type="button"
            className="hq-button primary"
            disabled={action.pending === "models"}
            onClick={() =>
              action.run(
                "models",
                async () => {
                  const response = await hqPost<{
                    result: { models: ProviderModelRow[]; count: number; fetchedAt: string };
                  }>({ action: "models-refresh", provider: "groq" });
                  setCatalog((current) => {
                    const others = current.filter((row) => row.provider !== "groq");
                    return [...others, ...response.result.models];
                  });
                  setFetchedAt(response.result.fetchedAt);
                  action.setNotice(
                    `${response.result.count} Groq models are available and stored.`,
                  );
                },
              )
            }
          >
            {action.pending === "models" ? "Fetching…" : "Fetch Groq models"}
          </button>
        }
        flush
      >
        {catalog.length ? (
          <>
            <div className="hq-table-wrap">
              <table className="hq-table">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Model</th>
                    <th>Availability</th>
                    <th>Context</th>
                    <th>Checked</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {catalog.map((row) => {
                    const isPrimary =
                      settings.provider_primary === row.provider &&
                      settings.model_primary === row.model;
                    const isSecondary =
                      settings.provider_secondary === row.provider &&
                      settings.model_secondary === row.model;
                    const probeKey = `${row.provider}:${row.model}`;
                    const probe = probes[probeKey];
                    // Gemini is curated in code, so its catalog is activatable as
                    // is. A Groq model must be confirmed by Groq's own list.
                    const selectable =
                      row.status === "available" ||
                      (row.provider === "gemini" && row.status === "unverified");
                    return (
                      <tr key={probeKey}>
                        <td>{providerName(row.provider)}</td>
                        <td className="hq-cell-wrap">
                          <code>{row.model}</code>
                          {isPrimary && <span className="hq-cell-note">Primary model</span>}
                          {isSecondary && <span className="hq-cell-note">Secondary model</span>}
                        </td>
                        <td>
                          <HqBadge tone={statusTone(row.status)}>
                            {statusLabel(row.status)}
                          </HqBadge>
                        </td>
                        <td>
                          {row.contextWindow
                            ? `${row.contextWindow.toLocaleString()} tokens`
                            : "—"}
                        </td>
                        <td>{row.checkedAt ? <HqTime value={row.checkedAt} /> : "Never"}</td>
                        <td>
                          <div className="hq-control-row">
                            <button
                              type="button"
                              className="hq-button subtle sm"
                              disabled={action.pending === probeKey}
                              onClick={() => void runProbe(row.provider, row.model)}
                            >
                              {action.pending === probeKey ? "Testing…" : "Test"}
                            </button>
                            <button
                              type="button"
                              className="hq-button sm"
                              disabled={
                                isPrimary ||
                                !selectable ||
                                action.pending === `activate:${probeKey}`
                              }
                              onClick={() =>
                                action.run(
                                  `activate:${probeKey}`,
                                  async () => {
                                    await hqPost({
                                      action: "model-activate",
                                      provider: row.provider,
                                      model: row.model,
                                    });
                                    await reload();
                                  },
                                  `${row.model} is now the primary model.`,
                                )
                              }
                            >
                              {isPrimary ? "Active" : "Use as primary"}
                            </button>
                          </div>
                          {probe && (
                            <span className="hq-cell-note">
                              {probe.ok
                                ? `Verified · ${probe.model} · ${probe.latencyMs} ms`
                                : `Failed · ${probe.error || probe.reason}`}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="hq-panel-body">
              <p className="hq-muted">
                {fetchedAt
                  ? `Model list fetched ${new Date(fetchedAt).toUTCString()}. `
                  : ""}
                A model that is missing from the provider's list is marked “Not offered”. A
                model that failed with HTTP 404 is dead, not a bad key: HQ reports the model
                problem and never switches without logging it.
              </p>
            </div>
          </>
        ) : (
          <div className="hq-panel-body">
            <HqEmpty icon="sparkles" title="No models stored yet">
              Fetch the Groq model list to see identifiers and availability.
            </HqEmpty>
          </div>
        )}
      </HqPanel>

      <div className="hq-columns">
        <HqPanel title="Routing & limits" description="Configured in Settings; these are the values the worker honors.">
          <dl className="hq-dl">
            <dt>Primary</dt>
            <dd>{gateway.primary.provider} · {gateway.primary.model}</dd>
            <dt>Secondary</dt>
            <dd>
              {gateway.secondary.provider
                ? `${gateway.secondary.provider} · ${gateway.secondary.model}`
                : "Not configured"}
            </dd>
            <dt>Fallback</dt>
            <dd>
              An approved model on the same provider. Used only when the active model
              disappears, and always logged.
            </dd>
            <dt>Daily requests</dt>
            <dd>{settings.daily_request_limit}</dd>
            <dt>Daily tokens</dt>
            <dd>{settings.daily_token_limit.toLocaleString()}</dd>
            <dt>Per-task tokens</dt>
            <dd>{settings.per_task_token_limit.toLocaleString()}</dd>
            <dt>AI enabled</dt>
            <dd>{settings.ai_enabled ? "Yes" : "No — deterministic work only"}</dd>
          </dl>
          <Link className="hq-button" href="/hq/settings">Change configuration</Link>
        </HqPanel>

        <HqPanel title="Recent provider-related audit" description="Configuration, model changes and provider failures are recorded.">
          {audit.length ? (
            <ul className="hq-list">
              {audit.slice(0, 8).map((entry) => (
                <li className="hq-list-row" key={entry.id}>
                  <div>
                    <b>{entry.action}</b>
                    <p className="hq-list-meta">{entry.actor} · {entry.target}</p>
                  </div>
                  <HqTime value={entry.createdAt} />
                </li>
              ))}
            </ul>
          ) : (
            <HqEmpty icon="sparkles" title="No audit entries yet" />
          )}
        </HqPanel>
      </div>

      {retiredModels.length > 0 && (
        <HqPanel
          title="Retired models"
          description="These identifiers are refused everywhere. They were removed by the provider and can never be activated."
        >
          <p className="hq-muted">{retiredModels.join(", ")}</p>
        </HqPanel>
      )}
    </>
  );
}
