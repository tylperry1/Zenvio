"use client";
import { useEffect, useState } from "react";
import { department as departmentMeta } from "@/lib/hq/registry";
import { hqGet, hqPost } from "./client";
import type { CommunicationsPayload, HqMessage, HqThread } from "./types";
import {
  HqAvatar,
  HqBadge,
  HqEmpty,
  HqFlash,
  HqHeading,
  HqPanel,
  HqSkeleton,
  HqTime,
} from "./ui";
import { Icon } from "../icons";

type ThreadEntry = {
  key: string;
  label: string;
  department: string | null;
  subtitle: string;
  unread: number;
  lastBody: string;
  lastAt: string | null;
};

export function CommunicationsView({
  data,
  reload,
}: {
  data: CommunicationsPayload;
  reload: () => Promise<void>;
}) {
  const [thread, setThread] = useState("conference");
  const [messages, setMessages] = useState<HqMessage[]>(data.messages);
  const [threads, setThreads] = useState<HqThread[]>(data.threads);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  const byKey = new Map(threads.map((item) => [item.threadKey, item]));
  const entries: ThreadEntry[] = [
    {
      key: "conference",
      label: "Conference room",
      department: null,
      subtitle: "Shared handoffs and briefings",
      unread: byKey.get("conference")?.unread || 0,
      lastBody: byKey.get("conference")?.lastBody || "",
      lastAt: byKey.get("conference")?.lastAt || null,
    },
    ...data.agents.map((agent) => {
      const key = `director:${agent.department}`;
      const thread = byKey.get(key);
      return {
        key,
        label: agent.name,
        department: agent.department,
        subtitle: agent.departmentName,
        unread: thread?.unread || 0,
        lastBody: thread?.lastBody || "",
        lastAt: thread?.lastAt || null,
      };
    }),
  ];

  async function openThread(key: string) {
    setThread(key);
    setLoading(true);
    setError(null);
    try {
      const next = await hqGet<CommunicationsPayload>("communications", { thread: key });
      setMessages(next.messages);
      setThreads(next.threads);
      void hqPost({ action: "mark-read", threadKey: key }).catch(() => null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The conversation could not load.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void hqPost({ action: "mark-read", threadKey: "conference" }).catch(() => null);
  }, []);

  async function send() {
    if (!body.trim() || sending) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      if (thread === "conference") {
        await hqPost({ action: "conference-message", body });
        setNotice("Posted to the conference room.");
      } else {
        const department = thread.replace("director:", "");
        await hqPost({ action: "message", department, body });
        setNotice("Message delivered. A reply is queued for the director’s next execution.");
      }
      setBody("");
      const next = await hqGet<CommunicationsPayload>("communications", { thread });
      setMessages(next.messages);
      setThreads(next.threads);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  const current = entries.find((entry) => entry.key === thread);

  return (
    <>
      <HqHeading
        eyebrow="Internal communications"
        title="Communications"
        description="Direct lines to the five directors, plus the conference room where handoffs are recorded. Every message is stored; HQ never fabricates a conversation."
      />

      <HqFlash
        error={error}
        notice={notice}
        onDismiss={() => {
          setError(null);
          setNotice(null);
        }}
      />

      <div className="hq-comms">
        <HqPanel title="Conversations" description="Unread replies surface first." flush>
          <ul className="hq-thread-list">
            {entries.map((entry) => (
              <li key={entry.key}>
                <button
                  type="button"
                  className={`hq-thread ${thread === entry.key ? "active" : ""}`}
                  onClick={() => void openThread(entry.key)}
                  aria-current={thread === entry.key ? "true" : undefined}
                >
                  {entry.department ? (
                    <HqAvatar
                      initials={
                        data.agents.find((agent) => agent.department === entry.department)
                          ?.initials || "HQ"
                      }
                      tone={
                        data.agents.find((agent) => agent.department === entry.department)
                          ?.avatarTone || "cobalt"
                      }
                      size="sm"
                    />
                  ) : (
                    <span className="hq-thread-icon" aria-hidden="true">
                      <Icon name="team" size={16} />
                    </span>
                  )}
                  <span className="hq-thread-copy">
                    <b>{entry.label}</b>
                    <small>{entry.lastBody || entry.subtitle}</small>
                  </span>
                  <span className="hq-thread-meta">
                    {entry.unread > 0 && <HqBadge tone="info">{entry.unread}</HqBadge>}
                    {entry.lastAt && <HqTime value={entry.lastAt} />}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </HqPanel>

        <HqPanel
          title={current?.label || "Conversation"}
          description={
            current?.department
              ? `${departmentMeta(current.department as never).name} · direct line to the CEO`
              : "Shared room for cross-department handoffs"
          }
          className="hq-chat-panel"
        >
          {loading ? (
            <HqSkeleton lines={5} />
          ) : messages.length ? (
            <div className="hq-chat tall" aria-live="polite">
              {messages.map((message) => (
                <div key={message.id} className={`hq-message from-${message.fromRole}`}>
                  <header>
                    <b>
                      {message.fromRole === "ceo"
                        ? "You · CEO"
                        : message.fromRole === "system"
                          ? "HQ system"
                          : message.agentName || "Director"}
                    </b>
                    <HqTime value={message.createdAt} />
                  </header>
                  <p className="hq-preline">{message.body}</p>
                </div>
              ))}
            </div>
          ) : (
            <HqEmpty icon="message" title="No messages in this conversation">
              {current?.department
                ? "Ask a question or hand over work. The reply is generated in a recorded execution."
                : "Cross-department handoffs and system notices appear here."}
            </HqEmpty>
          )}

          <form
            className="hq-composer"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={3}
              maxLength={4000}
              aria-label="Message"
              placeholder={
                thread === "conference"
                  ? "Post a note to the conference room…"
                  : `Message ${current?.label || "the director"}…`
              }
            />
            <button
              type="submit"
              className="hq-button primary sm"
              disabled={sending || !body.trim()}
            >
              {sending ? "Sending…" : "Send"}
              {!sending && <Icon name="send" size={14} />}
            </button>
          </form>
          {thread !== "conference" && (
            <p className="hq-muted">
              Direct messages create a queued reply task. If the free AI provider is
              unavailable the reply waits and the director shows as waiting.
            </p>
          )}
        </HqPanel>
      </div>
    </>
  );
}
