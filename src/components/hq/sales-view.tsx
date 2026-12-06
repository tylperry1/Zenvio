"use client";
import { useState } from "react";
import { hqPost } from "./client";
import type { Campaign, Prospect } from "@/lib/hq/company";
import type { SalesPayload } from "./types";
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

const stages = [
  "researching",
  "qualified",
  "outreach_draft",
  "contacted",
  "registered",
  "first_appointment",
  "disqualified",
] as const;

const stageTone: Record<string, "neutral" | "info" | "success" | "warning" | "danger"> = {
  researching: "neutral",
  qualified: "info",
  outreach_draft: "info",
  contacted: "warning",
  registered: "success",
  first_appointment: "success",
  disqualified: "neutral",
};

export function SalesView({
  data,
  reload,
}: {
  data: SalesPayload;
  reload: () => Promise<void>;
}) {
  const { sales } = data;
  return (
    <>
      <HqHeading
        eyebrow="Marketing & sales"
        title="Sales & customers"
        description="A prospect record is research, not a customer. HQ never sends outreach, launches ads or contacts a business without CEO approval."
        actions={
          <HqStatus
            status="idle"
            label={`${sales.totals.prospects} prospects`}
            tone={sales.totals.prospects ? "success" : "neutral"}
          />
        }
      />

      <div className="hq-kpis">
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Prospects</span></div>
          <strong>{sales.totals.prospects}</strong>
          <p>Businesses researched</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Qualified</span></div>
          <strong>{sales.totals.qualified}</strong>
          <p>Fit for outreach</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>Registered</span></div>
          <strong>{sales.totals.registered}</strong>
          <p>Prospects that became accounts</p>
        </article>
        <article className="hq-kpi">
          <div className="hq-kpi-top"><span>First appointment</span></div>
          <strong>{sales.totals.firstAppointment}</strong>
          <p>The journey HQ is trying to complete</p>
        </article>
      </div>

      <div className="hq-columns">
        <HqPanel
          title="Pipeline"
          description="Owned by Marketing. Stage changes are CEO actions; no external message is sent."
          flush
        >
          {sales.prospects.length ? (
            <div className="hq-table-wrap">
              <table className="hq-table">
                <thead>
                  <tr>
                    <th>Business</th>
                    <th>Industry / location</th>
                    <th>Stage</th>
                    <th>Score</th>
                    <th>Next follow-up</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.prospects.map((prospect) => (
                    <ProspectRow key={prospect.id} prospect={prospect} reload={reload} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="hq-panel-body">
              <HqEmpty icon="users" title="No prospects recorded">
                Add a researched business below. HQ will not fabricate a market or a prospect.
              </HqEmpty>
            </div>
          )}
        </HqPanel>

        <HqPanel
          title="Campaigns"
          description="Organic campaigns can be planned and drafted. Activation, sending and paid spend require approval."
        >
          <NewCampaign reload={reload} />
          {sales.campaigns.length ? (
            <ul className="hq-list">
              {sales.campaigns.map((campaign) => (
                <CampaignRow key={campaign.id} campaign={campaign} reload={reload} />
              ))}
            </ul>
          ) : (
            <HqEmpty icon="spark" title="No campaigns yet" />
          )}
        </HqPanel>
      </div>

      <NewProspect reload={reload} />
    </>
  );
}

function ProspectRow({
  prospect,
  reload,
}: {
  prospect: Prospect;
  reload: () => Promise<void>;
}) {
  const [stage, setStage] = useState(prospect.stage);
  const [score, setScore] = useState(String(prospect.score));
  const [followUp, setFollowUp] = useState(prospect.nextFollowUp || "");
  const action = useAction();

  return (
    <tr>
      <td>
        <b>{prospect.businessName}</b>
        {prospect.website ? (
          <span className="hq-cell-note">{prospect.website}</span>
        ) : null}
        {prospect.contactNote ? (
          <span className="hq-cell-note">{prospect.contactNote}</span>
        ) : null}
      </td>
      <td>
        {prospect.industry || "—"}
        <span className="hq-cell-note">{prospect.location || "No location recorded"}</span>
      </td>
      <td>
        <select value={stage} onChange={(event) => setStage(event.target.value)} aria-label={`Stage for ${prospect.businessName}`}>
          {stages.map((value) => (
            <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
          ))}
        </select>
        <div className="hq-row-actions" style={{ marginTop: 5 }}>
          <button
            type="button"
            className="hq-button sm"
            disabled={action.pending === prospect.id}
            onClick={() =>
              action.run(
                prospect.id,
                async () => {
                  await hqPost({
                    action: "prospect-update",
                    id: prospect.id,
                    stage,
                    score: Number(score),
                    nextFollowUp: followUp || null,
                  });
                  await reload();
                },
                "Prospect updated.",
              )
            }
          >
            Save
          </button>
          <HqBadge tone={stageTone[prospect.stage] || "neutral"}>
            {prospect.stage.replaceAll("_", " ")}
          </HqBadge>
        </div>
        <HqFlash error={action.error} notice={action.notice} />
      </td>
      <td>
        <input
          type="number"
          min={0}
          max={100}
          value={score}
          onChange={(event) => setScore(event.target.value)}
          aria-label={`Score for ${prospect.businessName}`}
          style={{ width: 64 }}
        />
      </td>
      <td>
        <input
          type="date"
          value={followUp}
          onChange={(event) => setFollowUp(event.target.value)}
          aria-label={`Follow-up date for ${prospect.businessName}`}
        />
        <span className="hq-cell-note">
          Updated <HqTime value={prospect.updatedAt} />
        </span>
      </td>
    </tr>
  );
}

function CampaignRow({
  campaign,
  reload,
}: {
  campaign: Campaign;
  reload: () => Promise<void>;
}) {
  const action = useAction();
  const safeStatuses = ["planned", "draft", "awaiting_approval", "paused", "completed", "cancelled"];

  return (
    <li className="hq-list-row">
      <div>
        <b>{campaign.name}</b>
        <p className="hq-list-meta">
          {campaign.channel} · {campaign.budgetCents > 0 ? `$${(campaign.budgetCents / 100).toFixed(2)} requested` : "no spend requested"}
          {campaign.startDate ? ` · starts ${campaign.startDate}` : ""}
        </p>
      </div>
      <HqBadge tone={campaign.status === "active" ? "success" : campaign.status === "awaiting_approval" ? "warning" : "neutral"}>
        {campaign.status.replaceAll("_", " ")}
      </HqBadge>
      <select
        defaultValue={campaign.status}
        aria-label={`Status for ${campaign.name}`}
        onChange={(event) =>
          action.run(
            campaign.id,
            async () => {
              await hqPost({ action: "campaign-update", id: campaign.id, status: event.target.value });
              await reload();
            },
            "Campaign updated.",
          )
        }
      >
        {safeStatuses.map((status) => (
          <option key={status} value={status}>{status.replaceAll("_", " ")}</option>
        ))}
      </select>
      <HqFlash error={action.error} notice={action.notice} />
    </li>
  );
}

function NewProspect({ reload }: { reload: () => Promise<void> }) {
  const action = useAction();
  const [businessName, setBusinessName] = useState("");
  const [website, setWebsite] = useState("");
  const [industry, setIndustry] = useState("");
  const [location, setLocation] = useState("");
  const [stage, setStage] = useState("researching");
  const [score, setScore] = useState("0");
  const [contactNote, setContactNote] = useState("");

  return (
    <HqPanel
      title="Add a researched prospect"
      description="Public business information only. Do not paste customer records, personal emails or private data."
    >
      <form
        className="hq-form"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(
            "prospect",
            async () => {
              await hqPost({
                action: "prospect-create",
                businessName,
                website,
                industry,
                location,
                stage,
                score: Number(score),
                contactNote,
              });
              setBusinessName("");
              setWebsite("");
              setIndustry("");
              setLocation("");
              setScore("0");
              setContactNote("");
              await reload();
            },
            "Prospect recorded.",
          );
        }}
      >
        <div className="hq-form-grid">
          <label className="hq-field">
            <span>Business name</span>
            <input value={businessName} onChange={(event) => setBusinessName(event.target.value)} required />
          </label>
          <label className="hq-field">
            <span>Website</span>
            <input value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://" />
          </label>
          <label className="hq-field">
            <span>Industry</span>
            <input value={industry} onChange={(event) => setIndustry(event.target.value)} />
          </label>
          <label className="hq-field">
            <span>Location</span>
            <input value={location} onChange={(event) => setLocation(event.target.value)} />
          </label>
          <label className="hq-field">
            <span>Stage</span>
            <select value={stage} onChange={(event) => setStage(event.target.value)}>
              {stages.map((value) => (
                <option key={value} value={value}>{value.replaceAll("_", " ")}</option>
              ))}
            </select>
          </label>
          <label className="hq-field">
            <span>Fit score (0–100)</span>
            <input type="number" min={0} max={100} value={score} onChange={(event) => setScore(event.target.value)} />
          </label>
        </div>
        <label className="hq-field">
          <span>Research note</span>
          <textarea
            value={contactNote}
            onChange={(event) => setContactNote(event.target.value)}
            rows={2}
            placeholder="Why this business is a fit. Public information only."
          />
        </label>
        <HqFlash error={action.error} notice={action.notice} />
        <div className="hq-form-actions">
          <button className="hq-button primary" type="submit" disabled={action.pending === "prospect"}>
            {action.pending === "prospect" ? "Saving…" : "Add prospect"}
          </button>
        </div>
      </form>
    </HqPanel>
  );
}

function NewCampaign({ reload }: { reload: () => Promise<void> }) {
  const action = useAction();
  const [name, setName] = useState("");
  const [channel, setChannel] = useState("organic");
  const [objective, setObjective] = useState("");

  return (
    <details className="hq-report" style={{ marginBottom: 12 }}>
      <summary>
        <span>Plan a campaign</span>
        <small>No send, no spend</small>
      </summary>
      <form
        className="hq-form"
        style={{ padding: "12px 14px" }}
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(
            "campaign",
            async () => {
              await hqPost({ action: "campaign-create", name, channel, objective });
              setName("");
              setObjective("");
              await reload();
            },
            "Campaign planned.",
          );
        }}
      >
        <label className="hq-field">
          <span>Campaign name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
        <label className="hq-field">
          <span>Channel</span>
          <select value={channel} onChange={(event) => setChannel(event.target.value)}>
            {["organic", "seo", "content", "email", "social", "referral", "partner"].map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="hq-field">
          <span>Objective</span>
          <textarea value={objective} onChange={(event) => setObjective(event.target.value)} rows={2} />
        </label>
        <HqFlash error={action.error} notice={action.notice} />
        <div className="hq-form-actions">
          <button className="hq-button sm" type="submit" disabled={action.pending === "campaign"}>
            Save campaign
          </button>
        </div>
      </form>
    </details>
  );
}
