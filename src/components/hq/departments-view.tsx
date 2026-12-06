"use client";
import Link from "next/link";
import { department as departmentMeta } from "@/lib/hq/registry";
import type { DepartmentsPayload } from "./types";
import { AgentCard } from "./agent-card";
import { HqBadge, HqEmpty, HqHeading, HqPanel, HqTime } from "./ui";
import { Icon } from "../icons";

export function DepartmentsView({ data }: { data: DepartmentsPayload }) {
  const { agents, objectives } = data;
  return (
    <>
      <HqHeading
        eyebrow="Organization"
        title="Departments"
        description="Exactly five directors, one per department. Each owns its objectives, its queue and its deliverables. Subtasks stay inside the director — HQ never creates extra AI employees."
        actions={
          <Link className="hq-button subtle" href="/hq/office">
            <Icon name="grid" size={15} /> See the office
          </Link>
        }
      />

      <div className="hq-agent-grid wide">
        {agents.map((agent) => (
          <AgentCard key={agent.id} agent={agent} />
        ))}
      </div>

      <div className="hq-columns">
        <HqPanel
          title="Department missions"
          description="The standing objective each director is measured against."
        >
          <ul className="hq-mission-list">
            {agents.map((agent) => {
              const meta = departmentMeta(agent.department);
              return (
                <li key={agent.department}>
                  <span
                    className="hq-dot"
                    style={{ background: meta.accent }}
                    aria-hidden="true"
                  />
                  <div>
                    <b>{meta.name}</b>
                    <p>{meta.mission}</p>
                    <small>
                      {meta.room} · {agent.name} · {agent.tools.length} authorized tools
                    </small>
                  </div>
                  <Link className="hq-link" href={`/hq/departments/${agent.department}`}>
                    Open
                  </Link>
                </li>
              );
            })}
          </ul>
        </HqPanel>

        <HqPanel
          title="Objectives by department"
          description="Active company objectives recorded by the CEO."
        >
          {objectives.length ? (
            <ul className="hq-list">
              {objectives.map((objective) => {
                const meta = departmentMeta(objective.department);
                return (
                  <li key={objective.id} className="hq-list-row">
                    <div>
                      <b>{objective.title}</b>
                      <p>
                        {meta.name} · priority {objective.priority}
                      </p>
                    </div>
                    <div className="hq-list-meta">
                      <HqBadge tone={objective.status === "active" ? "info" : "neutral"}>
                        {objective.status}
                      </HqBadge>
                      <HqTime value={objective.createdAt} />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <HqEmpty icon="layers" title="No objectives yet">
              Assign the first objective from the{" "}
              <Link href="/hq">command center</Link>.
            </HqEmpty>
          )}
        </HqPanel>
      </div>
    </>
  );
}
