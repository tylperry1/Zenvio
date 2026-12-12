"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { statusMeta, type AgentStatus } from "@/lib/hq/registry";
import type { OfficePayload } from "./types";
import { HqBadge, HqHeading, HqPanel, HqStatus, HqTime } from "./ui";
import { Icon } from "../icons";

const Office3D = dynamic(() => import("./office-3d"), {
  ssr: false,
  loading: () => (
    <div className="hq-office-loading" role="status">
      <span className="hq-spinner" aria-hidden="true" />
      Preparing the headquarters floor…
    </div>
  ),
});

export function OfficeView({ data }: { data: OfficePayload }) {
  const { office } = data;
  const [mode, setMode] = useState<"2d" | "3d">("2d");
  const router = useRouter();

  useEffect(() => {
    try {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reduce && window.innerWidth >= 1024) setMode("3d");
    } catch {
      /* stay on the accessible 2D floor */
    }
  }, []);

  // Selecting a director opens the workspace with their direct conversation.
  const open = (department: string) =>
    router.push(`/hq/departments/${department}#direct-line`);

  return (
    <>
      <HqHeading
        eyebrow="Virtual headquarters"
        title="The office floor"
        description="Every room reflects recorded state. A director is shown working only while an execution is actually running; waiting, approval and blocked states are read from the queue."
        actions={
          <>
            <HqStatus
              status={office.workforce}
              label={
                office.emergencyStop
                  ? "Emergency stop"
                  : office.workforce === "active"
                    ? "Workforce operating"
                    : "Workforce paused"
              }
              tone={office.emergencyStop ? "danger" : office.workforce === "active" ? "success" : "warning"}
            />
            <div className="hq-toggle" role="group" aria-label="Office view mode">
              <button
                type="button"
                className={mode === "2d" ? "active" : ""}
                onClick={() => setMode("2d")}
                aria-pressed={mode === "2d"}
              >
                2D floor
              </button>
              <button
                type="button"
                className={mode === "3d" ? "active" : ""}
                onClick={() => setMode("3d")}
                aria-pressed={mode === "3d"}
              >
                3D office
              </button>
            </div>
          </>
        }
      />

      <HqPanel
        flush
        className="hq-office-panel"
        title={mode === "3d" ? "Interactive 3D headquarters" : "Headquarters floor plan"}
        description={
          mode === "3d"
            ? "Drag to orbit, scroll to zoom. Select a director or room to open the workspace."
            : "Select a room to open its director. The executive suite is yours."
        }
        actions={
          <div className="hq-legend" aria-label="Agent status legend">
            {(
              [
                ["idle", "Idle"],
                ["working", "Working"],
                ["waiting", "Waiting"],
                ["awaiting_approval", "Approval"],
                ["blocked", "Blocked"],
                ["offline", "Offline"],
              ] as [AgentStatus, string][]
            ).map(([status, label]) => (
              <span key={status} className={`hq-legend-item tone-${statusMeta[status].tone}`}>
                <i aria-hidden="true" />
                {label}
              </span>
            ))}
          </div>
        }
      >
        {mode === "3d" ? (
          <div className="hq-office-3d-wrap">
            <Office3D office={office} onSelect={open} />
            <div className="hq-office-3d-a11y">
              <p className="hq-visually-hidden">
                The 3D office is decorative. Use these room buttons to open a director.
              </p>
              {office.rooms.map((room) => (
                <button
                  key={room.department}
                  type="button"
                  className="hq-button sm"
                  onClick={() => open(room.department)}
                >
                  {room.name} — {room.agent.statusLabel}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="hq-floor">
            <div className="hq-floor-grid">
              <RoomTile
                room={office.rooms.find((room) => room.department === "technology")}
                className="slot-top-left"
                onOpen={open}
              />
              <article className="hq-room hq-suite slot-top-center">
                <div className="hq-room-head">
                  <span className="hq-room-kicker">Executive suite</span>
                  <HqBadge tone="info">You</HqBadge>
                </div>
                <h4>Tyler · CEO</h4>
                <p className="hq-room-task">
                  Human owner. Every approval, priority and pause control lives here.
                </p>
                <div className="hq-suite-desk" aria-hidden="true">
                  <span className="hq-desk" />
                  <span className="hq-chair" />
                  <span className="hq-monitor" />
                </div>
                <div className="hq-room-foot">
                  <Link className="hq-link" href="/hq/approvals">
                    Approvals <Icon name="arrow" size={13} />
                  </Link>
                  <Link className="hq-link" href="/hq/settings">
                    Controls
                  </Link>
                </div>
              </article>
              <RoomTile
                room={office.rooms.find((room) => room.department === "marketing")}
                className="slot-top-right"
                onOpen={open}
              />
              <RoomTile
                room={office.rooms.find((room) => room.department === "finance")}
                className="slot-mid-left"
                onOpen={open}
              />
              <article className="hq-room hq-conference slot-mid-center">
                <div className="hq-room-head">
                  <span className="hq-room-kicker">Conference room</span>
                  <HqBadge tone="neutral">Shared</HqBadge>
                </div>
                <h4>Handoffs & briefings</h4>
                <p className="hq-room-task">
                  Directors coordinate here through recorded tasks and messages. HQ never
                  simulates a conversation.
                </p>
                <div className="hq-conference-table" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                  <i />
                </div>
                <div className="hq-room-foot">
                  <Link className="hq-link" href="/hq/communications">
                    Open communications <Icon name="arrow" size={13} />
                  </Link>
                </div>
              </article>
              <RoomTile
                room={office.rooms.find((room) => room.department === "operations")}
                className="slot-mid-right"
                onOpen={open}
              />
              <RoomTile
                room={office.rooms.find((room) => room.department === "legal")}
                className="slot-bottom-center"
                onOpen={open}
              />
            </div>
            <p className="hq-floor-note">
              Room state is read from the live queue. No decorative movement is used to
              imply work.
            </p>
          </div>
        )}
      </HqPanel>

      <div className="hq-columns">
        <HqPanel title="Room status" description="Status, assignment and last update.">
          <ul className="hq-room-list">
            {office.rooms.map((room) => (
              <li key={room.department}>
                <span
                  className="hq-dot"
                  style={{ background: room.accent }}
                  aria-hidden="true"
                />
                <div>
                  <b>{room.name}</b>
                  <p>
                    {room.agent.name} · {room.agent.statusLabel}
                    {room.paused ? " · paused" : ""}
                  </p>
                  <small>{room.agent.taskTitle || room.agent.statusReason || "No active assignment"}</small>
                </div>
                <Link className="hq-link" href={`/hq/departments/${room.department}`}>
                  Open
                </Link>
              </li>
            ))}
          </ul>
        </HqPanel>
        <HqPanel
          title="Office rules"
          description="What the room is allowed to show."
        >
          <ul className="hq-rules">
            <li>
              <b>Working</b> requires a running execution row with a live lease.
            </li>
            <li>
              <b>Waiting</b> means free AI capacity is exhausted or a retry is scheduled.
            </li>
            <li>
              <b>Awaiting approval</b> means a restricted action is sitting in the CEO
              queue.
            </li>
            <li>
              <b>Blocked</b> always carries the obstacle recorded by the runtime.
            </li>
            <li>Pausing a director or department makes the room offline immediately.</li>
          </ul>
          <p className="hq-muted">
            Last refreshed <HqTime value={new Date().toISOString()} />
          </p>
        </HqPanel>
      </div>
    </>
  );
}

function RoomTile({
  room,
  className,
  onOpen,
}: {
  room: OfficePayload["office"]["rooms"][number] | undefined;
  className: string;
  onOpen: (department: string) => void;
}) {
  if (!room) return null;
  const meta = statusMeta[room.agent.status];
  return (
    <article
      className={`hq-room ${className} ${room.paused ? "paused" : ""}`}
      style={{ ["--room-accent" as string]: room.accent }}
    >
      <div className="hq-room-head">
        <span className="hq-room-kicker">{room.room}</span>
        <HqStatus
          status={room.agent.status}
          label={room.agent.statusLabel}
          tone={room.paused ? "neutral" : meta.tone}
          reason={room.agent.statusReason}
        />
      </div>
      <button
        type="button"
        className="hq-room-open"
        onClick={() => onOpen(room.department)}
        aria-label={`Open ${room.name} workspace`}
      >
        <span className={`hq-figure tone-${room.paused ? "offline" : room.agent.status}`}>
          <span className="hq-figure-head" aria-hidden="true">
            {room.agent.initials}
          </span>
          <span className="hq-figure-desk" aria-hidden="true" />
          <span className="hq-figure-ring" aria-hidden="true" />
        </span>
        <span className="hq-room-name">
          <b>{room.name}</b>
          <small>{room.agent.name}</small>
        </span>
      </button>
      <p className="hq-room-task">
        {room.agent.taskTitle ||
          room.agent.statusReason ||
          "No active assignment. Ready for CEO work."}
      </p>
      <div className="hq-room-foot">
        <span className="hq-room-room">{room.agent.title}</span>
        <Link className="hq-link" href={`/hq/departments/${room.department}`}>
          Workspace <Icon name="arrow" size={13} />
        </Link>
      </div>
    </article>
  );
}
