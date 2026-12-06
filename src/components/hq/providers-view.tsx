"use client";
import Link from "next/link";
import type { ProvidersPayload } from "./types";
import {
  HqBadge,
  HqEmpty,
  HqHeading,
  HqPanel,
  HqStatus,
  HqTime,
} from "./ui";

export function ProvidersView({ data }: { data: ProvidersPayload }) {
  const { gateway, settings, audit } = data;
  return (
    <>
      <HqHeading
        eyebrow="Administration"
        title="AI providers & usage"
        description="Free-tier inference only. Paid providers are blocked at the gateway, the spend ceiling is $0, and exhausted capacity queues work instead of falling back."
        actions={
          <HqStatus
            status={gateway.ready ? "idle" : "waiting"}
            label={gateway.ready ? `Ready · ${gateway.activeProvider}` : "No free capacity ready"}
            tone={gateway.ready ? "success" : "warning"}
          />
        }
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
                <th>Free allowlist</th>
                <th>Today</th>
                <th>Quota state</th>
              </tr>
            </thead>
            <tbody>
              {gateway.providers.map((provider) => (
                <tr key={provider.provider}>
                  <td>
                    <b>{provider.label}</b>
                    <span className="hq-cell-note">
                      {provider.provider === settings.provider_primary ? "Primary" : "Secondary"}
                    </span>
                  </td>
                  <td>
                    <HqBadge tone={provider.configured ? "success" : "warning"}>
                      {provider.configured ? "Key present" : "Not configured"}
                    </HqBadge>
                  </td>
                  <td className="hq-cell-wrap">
                    {provider.freeModels.join(", ")}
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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

        <HqPanel title="Recent provider-related audit" description="Configuration and provider changes are recorded.">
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
    </>
  );
}
