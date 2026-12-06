"use client";
import Link from "next/link";
import { statusMeta, department as departmentMeta } from "@/lib/hq/registry";
import type { HqAgent } from "./types";
import { HqAvatar, HqStatus } from "./ui";
import { Icon } from "../icons";

export function AgentCard({ agent }: { agent: HqAgent }) {
  const meta = statusMeta[agent.status];
  const department = departmentMeta(agent.department);
  return (
    <article
      className={`hq-agent-card ${agent.paused ? "paused" : ""}`}
      style={{ ["--agent-accent" as string]: department.accent }}
    >
      <div className="hq-agent-top">
        <HqAvatar initials={agent.initials} tone={agent.avatarTone} size="md" muted={agent.paused} />
        <div className="hq-agent-id">
          <b>{agent.name}</b>
          <span>{agent.title}</span>
        </div>
        <HqStatus
          status={agent.status}
          label={agent.paused ? "Offline" : meta.label}
          tone={agent.paused ? "neutral" : meta.tone}
          reason={agent.statusReason}
        />
      </div>
      <p className="hq-agent-task">
        {agent.statusReason ||
          agent.currentTaskTitle ||
          "No active assignment. Available for CEO work."}
      </p>
      <dl className="hq-agent-stats">
        <div>
          <dt>Active</dt>
          <dd>{agent.stats.active}</dd>
        </div>
        <div>
          <dt>Completed</dt>
          <dd>{agent.stats.completed}</dd>
        </div>
        <div>
          <dt>Attention</dt>
          <dd>{agent.stats.awaitingApproval + agent.stats.failed}</dd>
        </div>
      </dl>
      <div className="hq-agent-foot">
        <span className="hq-agent-room">{department.room}</span>
        <Link href={`/hq/departments/${agent.department}`} className="hq-link">
          Open workspace <Icon name="arrow" size={14} />
        </Link>
      </div>
    </article>
  );
}
