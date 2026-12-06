"use client";
import Link from "next/link";
import { department as departmentMeta } from "@/lib/hq/registry";
import type { ProjectsPayload } from "./types";
import { HqBadge, HqEmpty, HqHeading, HqPanel, HqTime } from "./ui";
import { Icon } from "../icons";

const STATUS_TONE: Record<string, "neutral" | "info" | "success" | "warning"> = {
  draft: "neutral",
  active: "info",
  paused: "warning",
  completed: "success",
  cancelled: "neutral",
};

export function ProjectsView({ data }: { data: ProjectsPayload }) {
  const { projects } = data;
  return (
    <>
      <HqHeading
        eyebrow="Company work"
        title="Projects"
        description="Every CEO assignment becomes an objective, a project owned by one director, and a task. Progress below is counted from recorded task statuses."
        actions={
          <Link className="hq-button primary" href="/hq">
            <Icon name="plus" size={15} /> New command
          </Link>
        }
      />

      {projects.length ? (
        <div className="hq-project-grid">
          {projects.map((project) => {
            const meta = departmentMeta(project.department);
            const total = Object.values(project.taskCounts).reduce(
              (sum, count) => sum + Number(count),
              0,
            );
            const completed = Number(project.taskCounts.completed || 0);
            const failed = Number(project.taskCounts.failed || 0);
            const inMotion =
              Number(project.taskCounts.running || 0) +
              Number(project.taskCounts.queued || 0) +
              Number(project.taskCounts.assigned || 0);
            const percent = total ? Math.round((completed / total) * 100) : 0;
            return (
              <article
                className="hq-project"
                key={project.id}
                style={{ ["--project-accent" as string]: meta.accent }}
              >
                <header>
                  <div>
                    <span className="hq-project-dept">{meta.name}</span>
                    <h3>{project.name}</h3>
                  </div>
                  <HqBadge tone={STATUS_TONE[project.status] || "neutral"}>
                    {project.status}
                  </HqBadge>
                </header>
                <p className="hq-project-desc">
                  {project.description || "No description recorded."}
                </p>
                <div className="hq-progress" aria-label={`${percent}% of tasks completed`}>
                  <span style={{ width: `${percent}%` }} />
                </div>
                <dl className="hq-project-stats">
                  <div>
                    <dt>Tasks</dt>
                    <dd>{total}</dd>
                  </div>
                  <div>
                    <dt>Completed</dt>
                    <dd>{completed}</dd>
                  </div>
                  <div>
                    <dt>In motion</dt>
                    <dd>{inMotion}</dd>
                  </div>
                  <div>
                    <dt>Failed</dt>
                    <dd>{failed}</dd>
                  </div>
                </dl>
                <footer className="hq-project-foot">
                  <span>
                    Owner {project.ownerName} · priority {project.priority}
                  </span>
                  <span>
                    Started <HqTime value={project.startDate} />
                  </span>
                  <Link className="hq-link" href={`/hq/departments/${project.department}`}>
                    Department <Icon name="arrow" size={13} />
                  </Link>
                </footer>
              </article>
            );
          })}
        </div>
      ) : (
        <HqPanel>
          <HqEmpty
            icon="layers"
            title="No projects yet"
            action={
              <Link href="/hq" className="hq-button sm">
                Go to the command center
              </Link>
            }
          >
            Projects are created with a CEO command. HQ resolves the owning department,
            records the objective, and dispatches the first task.
          </HqEmpty>
        </HqPanel>
      )}

      <HqPanel
        title="How projects are governed"
        description="No project can start without an owning director and a recorded objective."
      >
        <ul className="hq-rules">
          <li>One director owns each project; dependencies are recorded between tasks.</li>
          <li>Deliverables are stored as documents with the task and project attached.</li>
          <li>Restricted work pauses at the approval queue instead of executing.</li>
          <li>Progress is derived from task rows — never estimated.</li>
        </ul>
      </HqPanel>
    </>
  );
}
