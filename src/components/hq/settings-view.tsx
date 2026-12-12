"use client";
import { useState } from "react";
import Link from "next/link";
import { department as departmentMeta, type DepartmentSlug } from "@/lib/hq/registry";
import { hqPost } from "./client";
import type { HqMemory, HqSettings, SettingsPayload } from "./types";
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
import { Icon } from "../icons";

export function SettingsView({
  data,
  reload,
}: {
  data: SettingsPayload;
  reload: () => Promise<void>;
}) {
  const { settings, gateway, agents, audit, memory, office } = data;
  const action = useAction();
  const [confirmStop, setConfirmStop] = useState(false);

  return (
    <>
      <HqHeading
        eyebrow="Headquarters settings"
        title="Controls & governance"
        description="Workforce state, free-provider configuration, company memory and the immutable audit trail. Every control is enforced on the server."
      />

      <HqFlash
        error={action.error}
        notice={action.notice}
        onDismiss={() => { action.setError(null); action.setNotice(null); }}
      />

      <div className="hq-columns">
        <HqPanel
          title="Workforce"
          description="Pause stops new dispatch. The queue is preserved."
          actions={
            <HqStatus
              status={settings.workforce_status}
              label={
                settings.emergency_stop
                  ? "Emergency stop"
                  : settings.workforce_status === "active"
                    ? "Operating"
                    : "Paused"
              }
              tone={settings.emergency_stop ? "danger" : settings.workforce_status === "active" ? "success" : "warning"}
            />
          }
        >
          <div className="hq-control-row">
            <button
              type="button"
              className="hq-button primary"
              disabled={action.pending === "workforce"}
              onClick={() =>
                action.run(
                  "workforce",
                  async () => {
                    await hqPost({ action: "workforce", status: "active" });
                    await reload();
                  },
                  "Workforce resumed.",
                )
              }
            >
              Resume workforce
            </button>
            <button
              type="button"
              className="hq-button"
              disabled={action.pending === "workforce"}
              onClick={() =>
                action.run(
                  "workforce",
                  async () => {
                    await hqPost({ action: "workforce", status: "paused" });
                    await reload();
                  },
                  "Workforce paused. In-flight leases were released.",
                )
              }
            >
              Pause workforce
            </button>
          </div>
          <div className="hq-danger-zone">
            <div>
              <b>Emergency stop</b>
              <p>Halts all dispatch immediately and releases running leases.</p>
            </div>
            {settings.emergency_stop ? (
              <button
                type="button"
                className="hq-button danger"
                disabled={action.pending === "stop"}
                onClick={() =>
                  action.run(
                    "stop",
                    async () => {
                      await hqPost({ action: "emergency-stop", active: false });
                      await reload();
                    },
                    "Emergency stop released. Resume the workforce when ready.",
                  )
                }
              >
                Release stop
              </button>
            ) : confirmStop ? (
              <div className="hq-control-row">
                <button
                  type="button"
                  className="hq-button danger"
                  disabled={action.pending === "stop"}
                  onClick={() =>
                    action.run(
                      "stop",
                      async () => {
                        await hqPost({ action: "emergency-stop", active: true });
                        setConfirmStop(false);
                        await reload();
                      },
                      "Emergency stop activated. All dispatch is halted.",
                    )
                  }
                >
                  Confirm stop
                </button>
                <button type="button" className="hq-button ghost" onClick={() => setConfirmStop(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="hq-button danger" onClick={() => setConfirmStop(true)}>
                Activate emergency stop
              </button>
            )}
          </div>
        </HqPanel>

        <HqPanel
          title="Free AI gateway"
          description="Only the configured free allowlists are reachable. Paid providers are blocked."
        >
          <GatewayForm settings={settings} gateway={gateway} reload={reload} />
        </HqPanel>
      </div>

      <HqPanel
        title="Departments & directors"
        description="Pause one room without stopping the rest of the company."
        flush
      >
        <div className="hq-table-wrap">
          <table className="hq-table">
            <thead>
              <tr>
                <th>Department</th>
                <th>Director</th>
                <th>State</th>
                <th>Department</th>
                <th>Director</th>
              </tr>
            </thead>
            <tbody>
              {office.rooms.map((room) => {
                const agent = agents.find((item) => item.department === room.department);
                if (!agent) return null;
                return (
                  <tr key={room.department}>
                    <td>
                      <b>{departmentMeta(room.department).name}</b>
                    </td>
                    <td>{agent.name}</td>
                    <td>
                      <HqStatus
                        status={agent.status}
                        label={agent.paused ? "Offline" : agent.statusLabel}
                        tone={agent.paused ? "neutral" : "info"}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="hq-button sm"
                        disabled={action.pending === `dept-${room.department}`}
                        onClick={() =>
                          action.run(
                            `dept-${room.department}`,
                            async () => {
                              await hqPost({
                                action: "department-pause",
                                department: room.department,
                                paused: !room.paused,
                              });
                              await reload();
                            },
                            `${room.name} department ${room.paused ? "resumed" : "paused"}.`,
                          )
                        }
                      >
                        {room.paused ? "Resume department" : "Pause department"}
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="hq-button sm"
                        disabled={action.pending === `agent-${agent.id}`}
                        onClick={() =>
                          action.run(
                            `agent-${agent.id}`,
                            async () => {
                              await hqPost({
                                action: "agent-pause",
                                agentId: agent.id,
                                paused: !agent.paused,
                              });
                              await reload();
                            },
                            `${agent.name} ${agent.paused ? "resumed" : "paused"}.`,
                          )
                        }
                      >
                        {agent.paused ? "Resume director" : "Pause director"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </HqPanel>

      <MemoryAdmin memory={memory} reload={reload} />

      <HqPanel
        title="Audit log"
        description="Append-only. Existing rows cannot be updated or deleted."
        flush
      >
        {audit.length ? (
          <div className="hq-table-wrap">
            <table className="hq-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Target</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <code>{entry.action}</code>
                    </td>
                    <td>{entry.actor}</td>
                    <td className="hq-cell-wrap">{entry.target || "—"}</td>
                    <td>
                      <HqTime value={entry.createdAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="hq-panel-body">
            <HqEmpty icon="shield" title="No audit entries yet">
              Approval decisions, workforce controls, setting changes and policy refusals
              are recorded here.
            </HqEmpty>
          </div>
        )}
      </HqPanel>

      <HqPanel title="Security posture" description="How HQ stays private and non-destructive.">
        <ul className="hq-rules">
          <li>HQ pages and every API route require the verified master administrator.</li>
          <li>Mutations require a same-origin request and are validated server-side.</li>
          <li>Provider keys live in the encrypted Integration Vault; only readiness is shown.</li>
          <li>The <code>hq</code> schema is revoked from anon and authenticated roles.</li>
          <li>AI spend is fixed at $0.00 and paid providers are rejected at the gateway.</li>
          <li>No HQ tool can deploy, charge, refund, contact a customer or edit Stripe.</li>
        </ul>
        <p className="hq-muted">
          Credentials can be rotated in <Link href="/admin/operations?section=integrations">Admin → Connections</Link>.
        </p>
      </HqPanel>
    </>
  );
}

function GatewayForm({
  settings,
  gateway,
  reload,
}: {
  settings: HqSettings;
  gateway: SettingsPayload["gateway"];
  reload: () => Promise<void>;
}) {
  const [provider, setProvider] = useState(settings.provider_primary);
  const [model, setModel] = useState(settings.model_primary);
  const [secondary, setSecondary] = useState(settings.provider_secondary || "");
  const [secondaryModel, setSecondaryModel] = useState(settings.model_secondary || "");
  const [requests, setRequests] = useState(settings.daily_request_limit);
  const [tokens, setTokens] = useState(settings.daily_token_limit);
  const [perTask, setPerTask] = useState(settings.per_task_token_limit);
  const [batch, setBatch] = useState(settings.worker_batch_size);
  const [aiEnabled, setAiEnabled] = useState(settings.ai_enabled);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // A model activated from the live catalog must stay visible here even when it
  // is not part of the static allowlist.
  const modelsFor = (value: string, current?: string) => {
    const list = gateway.providers.find((item) => item.provider === value)?.freeModels || [];
    return current && !list.includes(current) ? [current, ...list] : list;
  };

  async function save() {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await hqPost({
        action: "settings",
        patch: {
          provider_primary: provider,
          model_primary: model,
          provider_secondary: secondary || null,
          model_secondary: secondary ? secondaryModel || modelsFor(secondary)[0] || null : null,
          daily_request_limit: requests,
          daily_token_limit: tokens,
          per_task_token_limit: perTask,
          worker_batch_size: batch,
          ai_enabled: aiEnabled,
        },
      });
      setNotice("Gateway configuration saved.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Settings could not be saved.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="hq-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="hq-form-grid">
        <label className="hq-field">
          <span>Primary provider</span>
          <select
            value={provider}
            onChange={(event) => {
              const value = event.target.value as HqSettings["provider_primary"];
              setProvider(value);
              setModel(modelsFor(value)[0] || "");
            }}
          >
            {gateway.providers.map((item) => (
              <option key={item.provider} value={item.provider}>
                {item.label} {item.configured ? "· key present" : "· no key"}
              </option>
            ))}
          </select>
        </label>
        <label className="hq-field">
          <span>Primary model (free allowlist)</span>
          <select value={model} onChange={(event) => setModel(event.target.value)}>
            {modelsFor(provider, model).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="hq-field">
          <span>Secondary provider</span>
          <select
            value={secondary}
            onChange={(event) => {
              setSecondary(event.target.value);
              setSecondaryModel(
                event.target.value ? modelsFor(event.target.value)[0] || "" : "",
              );
            }}
          >
            <option value="">None</option>
            {gateway.providers
              .filter((item) => item.provider !== provider)
              .map((item) => (
                <option key={item.provider} value={item.provider}>
                  {item.label}
                </option>
              ))}
          </select>
        </label>
        <label className="hq-field">
          <span>Secondary model</span>
          <select
            value={secondaryModel}
            onChange={(event) => setSecondaryModel(event.target.value)}
            disabled={!secondary}
          >
            {modelsFor(secondary, secondaryModel).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="hq-form-grid">
        <label className="hq-field">
          <span>Daily request limit</span>
          <input
            type="number"
            min={0}
            max={10000}
            value={requests}
            onChange={(event) => setRequests(Number(event.target.value))}
          />
        </label>
        <label className="hq-field">
          <span>Daily token limit</span>
          <input
            type="number"
            min={0}
            value={tokens}
            onChange={(event) => setTokens(Number(event.target.value))}
          />
        </label>
        <label className="hq-field">
          <span>Per-task token limit</span>
          <input
            type="number"
            min={512}
            max={32000}
            value={perTask}
            onChange={(event) => setPerTask(Number(event.target.value))}
          />
        </label>
        <label className="hq-field">
          <span>Worker batch size</span>
          <input
            type="number"
            min={1}
            max={10}
            value={batch}
            onChange={(event) => setBatch(Number(event.target.value))}
          />
        </label>
      </div>
      <label className="hq-check">
        <input
          type="checkbox"
          checked={aiEnabled}
          onChange={(event) => setAiEnabled(event.target.checked)}
        />
        <span>Allow free-provider AI execution (deterministic tooling always runs)</span>
      </label>
      <p className="hq-muted">
        Spend ceiling $0.00 · paid providers blocked · requests today{" "}
        {gateway.usedToday.requests}/{gateway.limits.dailyRequests} · tokens today{" "}
        {gateway.usedToday.tokens.toLocaleString()}
      </p>
      <HqFlash error={error} notice={notice} onDismiss={() => { setError(null); setNotice(null); }} />
      <div className="hq-form-actions">
        <button className="hq-button primary" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save gateway settings"}
        </button>
        <span className="hq-muted">
          Keys are managed in Admin → Connections; they are never shown here.
        </span>
      </div>
    </form>
  );
}

function MemoryAdmin({
  memory,
  reload,
}: {
  memory: HqMemory[];
  reload: () => Promise<void>;
}) {
  const [scope, setScope] = useState<HqMemory["scope"]>("company");
  const [category, setCategory] = useState("general");
  const [department, setDepartment] = useState<DepartmentSlug>("operations");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [pinned, setPinned] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [query, setQuery] = useState("");
  const action = useAction();
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? memory.filter((entry) =>
        `${entry.title} ${entry.content} ${entry.scope} ${entry.department || ""}`
          .toLowerCase()
          .includes(needle),
      )
    : memory;

  async function add() {
    if (!title.trim() || !content.trim()) {
      action.setError("Memory needs a title and content.");
      return;
    }
    await action.run(
      "memory",
      async () => {
        await hqPost({
          action: "memory-add",
          scope,
          title,
          content,
          department: scope === "department" ? department : null,
          category,
          status: "approved",
          pinned,
        });
        setTitle("");
        setContent("");
        setPinned(false);
        await reload();
      },
      "Memory recorded.",
    );
  }

  return (
    <HqPanel
      title="Company memory"
      description="Structured records retrieved by scope. Corrections supersede a record instead of erasing it."
    >
      <div id="memory" className="hq-memory-admin">
        <form
          className="hq-form"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <div className="hq-form-grid">
            <label className="hq-field">
              <span>Scope</span>
              <select
                value={scope}
                onChange={(event) => setScope(event.target.value as HqMemory["scope"])}
              >
                {["company", "department", "procedure", "decision"].map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            {scope === "department" && (
              <label className="hq-field">
                <span>Department</span>
                <select
                  value={department}
                  onChange={(event) => setDepartment(event.target.value as DepartmentSlug)}
                >
                  {["marketing", "operations", "technology", "finance"].map((value) => (
                    <option key={value} value={value}>
                      {departmentMeta(value as DepartmentSlug).name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="hq-field">
              <span>Category</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                {["general", "strategy", "brand", "product", "metric", "policy", "legal"].map(
                  (value) => (
                    <option key={value} value={value}>{value}</option>
                  ),
                )}
              </select>
            </label>
            <label className="hq-field">
              <span>Title</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={200}
                placeholder="Approved positioning statement"
              />
            </label>
          </div>
          <label className="hq-field">
            <span>Content</span>
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              rows={3}
              maxLength={8000}
              placeholder="The durable fact directors should rely on."
            />
          </label>
          <label className="hq-check">
            <input
              type="checkbox"
              checked={pinned}
              onChange={(event) => setPinned(event.target.checked)}
            />
            <span>Pin this record in every relevant execution</span>
          </label>
          <HqFlash error={action.error} notice={action.notice} onDismiss={() => { action.setError(null); action.setNotice(null); }} />
          <div className="hq-form-actions">
            <button className="hq-button primary" type="submit" disabled={action.pending === "memory"}>
              {action.pending === "memory" ? "Recording…" : "Record memory"}
            </button>
          </div>
        </form>

        {memory.length ? (
          <>
            <label className="hq-field">
              <span>Search memory</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search titles, content, scopes"
                aria-label="Search company memory"
              />
            </label>
            {visible.length ? (
          <ul className="hq-memory-admin-list">
            {visible.map((entry) => (
              <li key={entry.id}>
                <div className="hq-memory-head">
                  <HqBadge tone={entry.pinned ? "info" : "neutral"}>
                    {entry.category || "general"} · {entry.scope}
                    {entry.department ? ` · ${entry.department}` : ""}
                  </HqBadge>
                  <b>{entry.title}</b>
                  <HqTime value={entry.updatedAt} />
                </div>
                {editing === entry.id ? (
                  <>
                    <textarea
                      value={editContent}
                      onChange={(event) => setEditContent(event.target.value)}
                      rows={4}
                      aria-label={`Correct ${entry.title}`}
                    />
                    <div className="hq-form-actions">
                      <button
                        type="button"
                        className="hq-button primary sm"
                        disabled={action.pending === `correct-${entry.id}`}
                        onClick={() =>
                          action.run(
                            `correct-${entry.id}`,
                            async () => {
                              await hqPost({
                                action: "memory-correct",
                                memoryId: entry.id,
                                content: editContent,
                              });
                              setEditing(null);
                              await reload();
                            },
                            "Memory corrected. The previous version is superseded.",
                          )
                        }
                      >
                        Save correction
                      </button>
                      <button
                        type="button"
                        className="hq-button ghost sm"
                        onClick={() => setEditing(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="hq-memory-content">{entry.content}</p>
                    <div className="hq-memory-foot">
                      <small>
                        {entry.createdBy} · {entry.source}
                      </small>
                      <button
                        type="button"
                        className="hq-button sm ghost"
                        onClick={() => {
                          setEditing(entry.id);
                          setEditContent(entry.content);
                        }}
                      >
                        <Icon name="edit" size={13} /> Correct
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
            ) : (
              <HqEmpty icon="layers" title="No memory matches that search" />
            )}
          </>
        ) : (
          <HqEmpty icon="layers" title="No memory records yet" />
        )}
      </div>
    </HqPanel>
  );
}
