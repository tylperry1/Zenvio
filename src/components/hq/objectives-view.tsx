"use client";
import { useState } from "react";
import type { DepartmentSlug } from "@/lib/hq/registry";
import { department as departmentMeta, priorityMeta } from "@/lib/hq/registry";
import { hqPost } from "./client";
import type { KeyResult } from "@/lib/hq/company";
import type { HqAgent, ObjectivesPayload } from "./types";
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

export function ObjectivesView({
  data,
  reload,
}: {
  data: ObjectivesPayload;
  reload: () => Promise<void>;
}) {
  const { objectives, agents } = data;
  const active = objectives.filter((objective) => objective.status === "active");
  const measured = objectives.filter((objective) => objective.progressSource !== "none");
  const average = measured.length
    ? Math.round(measured.reduce((sum, item) => sum + item.progress, 0) / measured.length)
    : 0;

  return (
    <>
      <HqHeading
        eyebrow="Company goals"
        title="Objectives & key results"
        description="Progress is calculated from key-result values or completed tasks. A director cannot set an arbitrary percentage."
        actions={
          <HqStatus
            status="idle"
            label={`${active.length} active · ${average}% measured`}
            tone={active.length ? "success" : "neutral"}
          />
        }
      />

      <div className="hq-kpis">
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Active objectives</span></div>
          <strong>{active.length}</strong>
          <p>{objectives.length} recorded in total</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Measured progress</span></div>
          <strong>{measured.length ? `${average}%` : "No evidence"}</strong>
          <p>{measured.length} objectives with evidence</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Key results</span></div>
          <strong>{objectives.reduce((sum, item) => sum + item.keyResults.length, 0)}</strong>
          <p>{objectives.reduce((sum, item) => sum + item.keyResults.filter((kr) => kr.current !== null).length, 0)} with recorded values</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Completed tasks</span></div>
          <strong>{objectives.reduce((sum, item) => sum + item.taskCompleted, 0)}</strong>
          <p>Linked to objectives</p>
        </article>
      </div>

      <NewObjective agents={agents} reload={reload} />

      {objectives.length ? (
        <div className="hq-stack">
          {objectives.map((objective) => (
            <ObjectiveCard key={objective.id} objective={objective} reload={reload} />
          ))}
        </div>
      ) : (
        <HqPanel title="No objectives yet">
          <HqEmpty icon="layers" title="Set the first company objective">
            Use the form above. Objectives can also be created by a CEO command; add key
            results here so progress is evidence-based.
          </HqEmpty>
        </HqPanel>
      )}
    </>
  );
}

function NewObjective({
  agents,
  reload,
}: {
  agents: HqAgent[];
  reload: () => Promise<void>;
}) {
  const action = useAction();
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [department, setDepartment] = useState<DepartmentSlug>("operations");
  const [priority, setPriority] = useState("3");
  const [targetDate, setTargetDate] = useState("");

  return (
    <HqPanel
      title="Create an objective"
      description="The objective belongs to one director. Key results make it measurable."
    >
      <form
        className="hq-form"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(
            "objective",
            async () => {
              await hqPost({
                action: "objective-create",
                title,
                detail,
                department,
                priority: Number(priority),
                targetDate: targetDate || null,
              });
              setTitle("");
              setDetail("");
              setTargetDate("");
              await reload();
            },
            "Objective created.",
          );
        }}
      >
        <div className="hq-form-grid">
          <label className="hq-field">
            <span>Objective</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={200}
              placeholder="Increase qualified business signups"
              required
            />
          </label>
          <label className="hq-field">
            <span>Owner</span>
            <select
              value={department}
              onChange={(event) => setDepartment(event.target.value as DepartmentSlug)}
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.department}>
                  {agent.departmentName} — {agent.name}
                </option>
              ))}
            </select>
          </label>
          <label className="hq-field">
            <span>Priority</span>
            <select value={priority} onChange={(event) => setPriority(event.target.value)}>
              {[1, 2, 3, 4].map((value) => (
                <option key={value} value={value}>{priorityMeta[value]}</option>
              ))}
            </select>
          </label>
          <label className="hq-field">
            <span>Target date</span>
            <input
              type="date"
              value={targetDate}
              onChange={(event) => setTargetDate(event.target.value)}
            />
          </label>
        </div>
        <label className="hq-field">
          <span>Why it matters</span>
          <textarea
            value={detail}
            onChange={(event) => setDetail(event.target.value)}
            rows={2}
            maxLength={4000}
            placeholder="What outcome the CEO expects and how it will be evidenced."
          />
        </label>
        <HqFlash error={action.error} notice={action.notice} />
        <div className="hq-form-actions">
          <button className="hq-button primary" type="submit" disabled={action.pending === "objective"}>
            {action.pending === "objective" ? "Creating…" : "Create objective"}
          </button>
        </div>
      </form>
    </HqPanel>
  );
}

function ObjectiveCard({
  objective,
  reload,
}: {
  objective: ObjectivesPayload["objectives"][number];
  reload: () => Promise<void>;
}) {
  const meta = departmentMeta(objective.department);
  const [krTitle, setKrTitle] = useState("");
  const [krTarget, setKrTarget] = useState("");
  const [krUnit, setKrUnit] = useState("");
  const [krEvidence, setKrEvidence] = useState("");
  const action = useAction();

  return (
    <HqPanel
      className="hq-objective"
      title={
        <span className="hq-task-title">
          <span className="hq-dot" style={{ background: meta.accent }} aria-hidden="true" />
          {objective.title}
        </span>
      }
      description={
        <>
          {meta.name} · {priorityMeta[objective.priority] || "Normal"} priority
          {objective.targetDate ? ` · target ${objective.targetDate}` : ""}
        </>
      }
      actions={
        <HqBadge tone={objective.status === "active" ? "success" : "neutral"}>
          {objective.status}
        </HqBadge>
      }
    >
      <div style={{ display: "grid", gap: 6 }}>
        <div className="hq-progress">
          <span
            style={{
              width: `${objective.progress}%`,
              ["--project-accent" as string]: meta.accent,
            }}
          />
        </div>
        <p className="hq-muted" style={{ margin: 0 }}>
          {objective.progressSource === "key_results"
            ? `${objective.progress}% from key-result values`
            : objective.progressSource === "tasks"
              ? `${objective.progress}% from ${objective.taskCompleted}/${objective.taskTotal} completed tasks`
              : "No evidence yet. Add a key result or complete a linked task; HQ will not invent a percentage."}
        </p>
      </div>

      {objective.keyResults.length ? (
        <div className="hq-table-wrap">
          <table className="hq-table">
            <thead>
              <tr>
                <th>Key result</th>
                <th>Baseline</th>
                <th>Current</th>
                <th>Target</th>
                <th>Progress</th>
                <th>Evidence / update</th>
              </tr>
            </thead>
            <tbody>
              {objective.keyResults.map((kr) => (
                <KeyResultRow key={kr.id} kr={kr} reload={reload} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="hq-muted">No key results. Progress falls back to linked task completion.</p>
      )}

      <details className="hq-report">
        <summary>
          <span>Add a key result</span>
          <small>Measurable target</small>
        </summary>
        <form
          className="hq-form"
          style={{ padding: "12px 14px" }}
          onSubmit={(event) => {
            event.preventDefault();
            void action.run(
              "kr",
              async () => {
                await hqPost({
                  action: "kr-add",
                  objectiveId: objective.id,
                  title: krTitle,
                  target: Number(krTarget),
                  unit: krUnit,
                  evidence: krEvidence,
                });
                setKrTitle("");
                setKrTarget("");
                setKrUnit("");
                setKrEvidence("");
                await reload();
              },
              "Key result added.",
            );
          }}
        >
          <div className="hq-form-grid">
            <label className="hq-field">
              <span>Key result</span>
              <input
                value={krTitle}
                onChange={(event) => setKrTitle(event.target.value)}
                placeholder="Reach 100 completed appointments"
                required
              />
            </label>
            <label className="hq-field">
              <span>Target</span>
              <input
                type="number"
                step="any"
                value={krTarget}
                onChange={(event) => setKrTarget(event.target.value)}
                required
              />
            </label>
            <label className="hq-field">
              <span>Unit</span>
              <input
                value={krUnit}
                onChange={(event) => setKrUnit(event.target.value)}
                placeholder="appointments"
              />
            </label>
          </div>
          <label className="hq-field">
            <span>Evidence source</span>
            <input
              value={krEvidence}
              onChange={(event) => setKrEvidence(event.target.value)}
              placeholder="Where the measured value will come from"
            />
          </label>
          <HqFlash error={action.error} notice={action.notice} />
          <div className="hq-form-actions">
            <button className="hq-button sm" type="submit" disabled={action.pending === "kr"}>
              {action.pending === "kr" ? "Adding…" : "Add key result"}
            </button>
          </div>
        </form>
      </details>
    </HqPanel>
  );
}

function KeyResultRow({
  kr,
  reload,
}: {
  kr: KeyResult;
  reload: () => Promise<void>;
}) {
  const [current, setCurrent] = useState(kr.current === null ? "" : String(kr.current));
  const [evidence, setEvidence] = useState("");
  const action = useAction();

  return (
    <tr>
      <td>
        <b>{kr.title}</b>
        {kr.metricKey ? <span className="hq-cell-note">{kr.metricKey}</span> : null}
      </td>
      <td>{kr.baseline ?? "—"}</td>
      <td>
        <form
          style={{ display: "flex", gap: 5 }}
          onSubmit={(event) => {
            event.preventDefault();
            void action.run(
              `kr-${kr.id}`,
              async () => {
                await hqPost({
                  action: "kr-update",
                  id: kr.id,
                  current: Number(current),
                  evidence,
                });
                setEvidence("");
                await reload();
              },
              "Key result updated.",
            );
          }}
        >
          <input
            type="number"
            step="any"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            aria-label={`Current value for ${kr.title}`}
            style={{ width: 82 }}
          />
          <button className="hq-button sm" type="submit" disabled={action.pending === `kr-${kr.id}`}>
            Save
          </button>
        </form>
        <input
          value={evidence}
          onChange={(event) => setEvidence(event.target.value)}
          placeholder="Evidence (required)"
          aria-label={`Evidence for ${kr.title}`}
          style={{ marginTop: 5, width: "100%" }}
        />
        <HqFlash error={action.error} notice={action.notice} />
      </td>
      <td>{kr.target} {kr.unit}</td>
      <td>{kr.progress === null ? "—" : `${kr.progress}%`}</td>
      <td className="hq-cell-wrap">
        <span className="hq-cell-note">{kr.evidence || "No evidence recorded"}</span>
        <HqTime value={kr.updatedAt} />
      </td>
    </tr>
  );
}
