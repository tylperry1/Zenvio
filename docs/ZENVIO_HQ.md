# Zenvio HQ

Zenvio HQ is the private executive layer of Zenvio: one human CEO, exactly five AI
department directors, durable task execution, an approval queue, a shared Company
Brain, OKRs, sales and support surfaces, a proactive Legal & Compliance function,
deterministic reporting, and a virtual office driven by real system state. It is
not a demo dashboard and it never invents activity, metrics, laws or conversations.

HQ is reachable only at `/hq` by the verified `master_admin`. Every page and every
API call re-checks that server-side. Ordinary customers and delegated staff cannot
see or call it.

> **Current delivery status:** the code, schema, UI, gateway, execution system,
> test suite and production build are complete in this repository. Migration 050
> has **not** been applied to a live database, no AI provider key is configured,
> no legal source has been fetched in production, and no browser session has been
> exercised, because this workspace has no database or provider credentials. See
> [Delivery status](#delivery-status) for the exact capability breakdown.

## Contents

- [Architecture](#architecture)
- [Access and security](#access-and-security)
- [The five directors](#the-five-directors)
- [Free AI gateway](#free-ai-gateway)
- [Durable execution](#durable-execution)
- [Approvals and restricted actions](#approvals-and-restricted-actions)
- [Company Brain](#company-brain)
- [Objectives and evidence](#objectives-and-evidence)
- [Sales, support and finance](#sales-support-and-finance)
- [Legal & Compliance Center](#legal--compliance-center)
- [Reporting and briefings](#reporting-and-briefings)
- [Interface and virtual office](#interface-and-virtual-office)
- [Data model](#data-model)
- [Environment variables](#environment-variables)
- [Setup, migration and deployment](#setup-migration-and-deployment)
- [Background scheduling](#background-scheduling)
- [Tests and checks](#tests-and-checks)
- [Delivery status](#delivery-status)
- [Known limitations](#known-limitations)
- [Operations runbook](#operations-runbook)

## Architecture

HQ is a separate internal system inside the existing Next.js application. It
reuses the current Postgres connection, better-auth session, design system and
deployment; it introduces no new paid infrastructure and no second identity
system.

| Layer | Location | Responsibility |
| --- | --- | --- |
| Schema | `postgres/migrations/114_hq.sql`, `115_hq_legal_company.sql` | HQ tables, seeds, constraints, audit immutability |
| Registry | `src/lib/hq/registry.ts` | Five departments and directors, tools, statuses |
| Policy | `src/lib/hq/policy.ts` | Restricted intents, approval kinds, $0 AI ceiling |
| Routing | `src/lib/hq/commands.ts` | CEO command parsing, department routing, handoffs |
| Execution | `src/lib/hq/runtime.ts` | Tasks, executions, leases, retries, approvals, controls |
| Tools | `src/lib/hq/tools.ts` | Deterministic evidence tools, including compliance and support |
| Company | `src/lib/hq/company.ts` | Decisions, OKRs, sales, support, knowledge, health |
| Legal | `src/lib/hq/legal.ts` | Compliance records, publication requests, regulatory monitor |
| Reports | `src/lib/hq/reports.ts` | Daily, weekly, monthly and compliance reports |
| Gateway | `src/lib/hq/gateway.ts` | Free-provider-only inference, redaction, quotas, usage |
| Read model | `src/lib/hq/store.ts` | HQ views for the UI |
| HTTP | `src/app/api/hq/route.ts` | Gated reads and same-origin mutations |
| Worker | `src/app/api/jobs/route.ts` (`?hq=1`) | Durable execution, briefings, source checks |
| UI | `src/app/hq/*`, `src/components/hq/*` | Server-gated pages and one client app per view |

## Access and security

- `src/app/hq/layout.tsx` calls `currentHqCeo()`; unauthenticated visitors go to
  `/sign-in`, authenticated non-owners go to `/admin`.
- Every GET and POST on `/api/hq` calls `requireHqCeo()` again. Hidden buttons are
  never the control.
- Mutations require a same-origin request and are rate limited.
- The HQ schema is not granted to `public`, `anon` or `authenticated`. The runtime
  connects with the server-side database role.
- Audit rows reject `update` and `delete` through a database trigger.
- Directors receive tool allowlists; only registered tools are executable.
- Retrieved documents and web pages are labelled untrusted data in the director
  instructions and are never treated as commands.
- Secrets stay server-side. Provider keys are read from the encrypted vault or
  environment and are never returned to the browser.
- Support data is aggregated; customer identities, emails and message bodies are
  not passed to the AI gateway. Redaction removes emails, phone numbers, payment
  card numbers, secrets and long identifiers before inference.
- HQ is not linked from customer navigation.

## The five directors

The organization is fixed at five. No API, UI control or command can create an
additional AI employee identity.

| Department | Director | Primary mandate |
| --- | --- | --- |
| Marketing | Mara Ellison | Brand, organic growth, content, SEO, prospects, campaigns, pipeline |
| Operations | Owen Reyes | Coordination, support operations, workflows, customer experience |
| Technology | Theo Vance | Product, architecture, reliability, security, QA, roadmap |
| Finance | Faye Lindqvist | Revenue reporting, MRR/ARR, churn, costs, budgets, forecasts |
| Legal & Compliance | Nadia Cross | Regulatory monitoring, policy review, privacy, accessibility, vendors, risk |

Each director has its own instructions, responsibilities, objectives, department
memory and status. The Legal & Compliance director is explicitly instructed that
it is not a licensed attorney, must never invent law or claim compliance, and
must escalate material questions for qualified counsel and CEO approval.

### Director tools

| Tool | Used by | Writes | Purpose |
| --- | --- | --- | --- |
| `department_snapshot` | all | no | Recorded department, task and approval counts |
| `growth_snapshot` | marketing | no | Accounts, profiles and bookings from recorded data |
| `support_snapshot` | operations | no | Support queue aggregates, no customer identities |
| `platform_health` | technology | no | Recorded task and execution reliability |
| `finance_snapshot` | finance | no | Reconciled revenue, accounts, AI usage |
| `compliance_snapshot` | legal | no | Sources, review queue, checklist, risks, policies |
| `draft_document` | all | yes | Internal deliverable |
| `record_memory` | all | yes | Scoped Company Brain entry |
| `request_handoff` | all | yes | Recorded cross-department handoff |

Deterministic work uses ordinary SQL and code, not an AI call. AI is used only
when a task needs drafting or analysis.

## Free AI gateway

The financial policy is absolute and enforced in code, not configuration:

- `HQ_AI_SPEND_CEILING_MICROS = 0`; any non-zero spend throws.
- Only `gemini` and `groq` are accepted providers, with an allowlist of free
  models. Paid providers and off-allowlist models are rejected before a request.
- Model identifiers live in one place, `src/lib/hq/provider-models.ts`. The Groq
  default is `openai/gpt-oss-120b`; `llama-3.3-70b-versatile` was retired by Groq
  on 16 August 2026 and is refused everywhere. Any other model must come back
  from Groq's `GET /openai/v1/models` list as available before it can be
  activated, so a retirement never needs a code change to recover.
- Provider failures are classified before they are reported: 401 is an
  authentication problem, 403 a permission problem, 404 a missing or retired
  model, 429 a rate limit, 5xx an outage, and a timeout is a timeout. Only
  transient failures (5xx, timeout, network) get one safe retry.
- If the active model disappears, the gateway tries one approved model on the
  same provider, writes `hq.provider.fallback` to the audit log and shows the
  switch as company activity. It never switches provider, never retries forever
  (three attempts maximum) and never spends.
- No paid fallback exists. If the free quota is exhausted, the provider is put in
  cooldown, the execution is returned to the queue with its state saved, and the
  CEO sees the waiting state. Deterministic work continues.
- Daily request and token limits plus a per-task token limit are enforced.
- Each call records provider, model, tokens, redactions, failures and `cost_micros
  = 0` in `hq.provider_usage`.
- The UI exposes provider readiness, usage, free models and cooldowns under
  **AI Providers & Usage**.

Free tiers are not unlimited. Gemini and Groq limits change and can be withdrawn;
HQ makes no availability promise and will pause rather than spend.

## Direct conversations

Every director is reachable on demand from their workspace at
`/hq/departments/<department>#direct-line`, and the office floor links each room
to that conversation.

Sending a message (`POST /api/hq` with `action: "ask-director"`):

1. The message is stored in the director's thread with a request id.
2. A question task is created for that director only.
3. `runTaskNow` claims that task's execution with the same lease the background
   worker uses, then runs it through the gateway.
4. The reply is read back from `hq.messages`, so closing the browser never loses
   it. A queued reply appears in the thread when capacity returns.
5. The request and the result are written to the activity history.

The same request id returns the stored outcome, so a retried send cannot create
duplicate tasks or duplicate replies. A restricted request (spending, external
messages, deployment and so on) never executes: it becomes an approval item and
the director says so. A paused workforce or the emergency stop refuses the
inline run and the task stays queued.

Status is reported honestly: `completed` only when an agent message exists,
`waiting` when the task is queued or out of free capacity, `awaiting_approval`
when the owner must decide, plus `blocked`, `failed` and `cancelled`.

A request addressed to `CEO,` is answered with a company-wide summary built
from recorded tasks, approvals and activity. It does not invent department
results and does not call a model.

## Durable execution

A CEO command is parsed deterministically. Questions become conversation;
restricted intents become approvals; everything else creates an objective,
project and tasks, then queues an execution.

Execution lifecycle:

`queued → running → completed`, with `waiting_approval`, `blocked`, `failed`,
`cancelled` and retry paths.

The worker:

- claims queued executions with a lease and a unique active-execution index;
- recovers expired leases back to `queued`;
- records steps, tools, tokens, results and errors;
- retries bounded failures and preserves state;
- respects global, department and director pause plus emergency stop;
- writes an audit record for sensitive transitions.

The queue is drained by the existing authenticated scheduler, not by a request
handler that dies after the response. The scheduler is the GitHub Actions
workflow calling `https://gozenvio.com/api/jobs?hq=1` every five minutes with a
short-lived OIDC token; `CRON_SECRET` is also accepted. Vercel Hobby cannot run
five-minute crons, so no Vercel cron is used for HQ.

## Approvals and restricted actions

Restricted intents include spending, refunds, deployment, billing, pricing,
credentials, destructive operations, contracts, external messages, legal-policy
publication, sensitive data export and infrastructure changes.

The backend converts a restricted assignment into an approval before execution.
An approval records one of four CEO decisions: **approve**, **reject**, **request
changes**, or **defer**. Approving does **not** perform the external action: HQ has
no integration that sends the email, charges the card, deploys the release or
publishes the policy.

Approval records carry the requested action, requesting director, reason,
expected benefit, risks, cost implication, dependencies, evidence, recommendation
and deadline where supplied. Decisions append to the audit log.

Controls: global pause, department pause, individual director pause, emergency
stop, provider configuration and usage limits. Emergency stop cancels active
execution leases and prevents new claims until cleared.

## Company Brain

`hq.memory` is the single shared knowledge system. Records are scoped to company,
department, agent, project, decision or procedure; carry a category, approval
status (`approved`, `recommendation`, `outdated`) and version; and are pinned when
they are authoritative.

Corrections never rewrite history: the old record points at its replacement via
`superseded_by`, and the replacement increments the version. The Company Knowledge
page searches titles, content, department and category, and shows decisions and
deliverables beside the knowledge base. Approved policy is visibly distinct from
an AI recommendation.

Decision records store the decision, date, decision-maker, reason, affected
departments, related project, status and evidence.

## Objectives and evidence

Objectives belong to a department. Progress is never typed in:

1. If key results have recorded current values, progress is the average of
   `(current - baseline) / (target - baseline)`.
2. Otherwise progress is completed linked tasks divided by total linked tasks.
3. With neither, progress is reported as unmeasured.

Changing a key result requires non-empty evidence. The north-star metric in the
seeded Company Brain is completed customer appointments per active business per
month; the supporting metrics are listed there with the rule that only recorded
data may be reported.

## Sales, support and finance

**Sales & Customers** (Marketing) tracks prospects through researching, qualified,
outreach draft, contacted, registered, first appointment and disqualified, with
score, owner, follow-up and notes. Campaigns track channel, objective, budget and
approval requirement. External outreach remains a restricted action.

**Support Center** (Operations) reads aggregates from `private.support_tickets`:
status and priority counts, open, escalated, SLA-breached, created and closed in
seven days, oldest open. It does not read message bodies, emails or identities.

**Finance Center** uses reconciled billing snapshots and actual account counts. It
labels reconciled versus unreconciled figures and never fabricates revenue. The
Finance Director cannot transact, refund, change prices or alter billing.

## Legal & Compliance Center

The Legal & Compliance Center is a records-and-evidence system, not a legal
chatbot and not a substitute for counsel.

### Regulatory monitor

Nine official sources are seeded:

- FTC press releases
- FCC privacy and data protection
- Federal Register documents (privacy query)
- California Privacy Protection Agency announcements
- California Legislative Information bill search
- New York Attorney General press releases
- European Commission data protection
- European Data Protection Board news
- UK Information Commissioner's Office news and blogs

The scheduler checks due sources (168-hour cadence) with a 15-second timeout and
a Zenvio user agent. For each check it stores HTTP status, SHA-256 content hash,
whether content changed, and a bounded text excerpt. A failure stores the error
and marks the source failed; it does not become a baseline for a false "change".

A detected change creates a `source_change` record with review status
`needs_review` and no legal characterisation. The record keeps the source URL,
jurisdiction, excerpt and hash. A human must review it, record applicability and
recommended action, and may assign the responsible department.

The monitor covers only configured sources. It is not complete legal
surveillance, may miss state/local/industry requirements, and source content can
change without the legal meaning changing. The UI states this limitation.

### Records

- **Policy library** — nine document types with version, jurisdiction, owner,
  review dates, approval status, publication status, evidence and revision
  history. Publishing requires an approval; approval changes only
  `approval_status`, never `publication_status`. HQ cannot publish.
- **Compliance checklist** — 22 requirements covering signup, consent, privacy,
  data minimization, access/deletion, communications, email/SMS consent, cookies,
  subscription disclosure, recurring billing, cancellation, refunds, accessibility,
  retention, security, breach response, integrations, vendors, AI governance, IP
  and support. Moving an item to legal review or reviewed requires recorded
  evidence.
- **Risk register** — severity, likelihood, impact, evidence, mitigation, owner,
  due date, status and CEO escalation. High and critical risks are flagged.
- **Privacy center** — reference-only request tracking (no customer identity),
  type, jurisdiction, due date, status and evidence.
- **Accessibility reviews** — area, WCAG 2.2 AA target, findings, status, evidence
  and owner. Automated scans are explicitly not conformance.
- **Vendor register** — service, data accessed/processed, jurisdictions, security
  and privacy documentation, agreement and DPA status, review date and risk.

### Reports

Weekly compliance briefing, monthly compliance risk report, regulatory change
report, upcoming effective-date report, policy review report and remediation
progress report. Each is generated deterministically from stored records and links
the underlying source or document in its markdown.

### Legal limits

Nadia Cross cannot sign agreements, make binding legal decisions, publish legal
policies, commit Zenvio contractually, represent Zenvio, notify regulators or
customers, or make final legal determinations. The seeded records deliberately
mark published terms and privacy pages as **unverified** and missing documents as
**missing**; nothing is marked compliant or certified.

## Reporting and briefings

`ensureScheduledBriefings` runs from the worker:

- daily briefing every run, once per UTC day;
- department and compliance weekly briefings on Monday;
- department and compliance monthly briefings on the first of the month.

Each report stores its period, markdown body and generation metadata. Reports are
built from saved tasks, executions, approvals, documents, agents, activity,
provider usage, finance snapshots, compliance records and legal sources. Manual
generation is available from CEO Briefing and Legal & Compliance.

## Interface and virtual office

Navigation is grouped: Command (Command Center, CEO Briefing, Objectives),
Leadership (Virtual Office, Directors, Communications), Operations (Projects,
Tasks & Execution, Sales & Customers, Support Center), Company (Product &
Technology, Finance Center, Legal & Compliance, Company Knowledge, Performance),
Governance (Decisions & Approvals, Risk Register, Audit History), Administration
(Settings, AI Providers & Usage, Permissions, System Health).

All pages are `/hq/*`; the Approvals queue is reached from Decisions & Approvals
and from the Command Center.

The 2D office is the primary experience and works without WebGL. The optional 3D
office uses Three.js with the executive suite, conference room and five department
rooms (Marketing, Operations, Technology, Finance, Legal & Compliance). A room's
status, label and ring reflect the agent's stored status; paused directors show
offline. There is no fake animation: an idle director is idle.

## Data model

`114_hq.sql` provides departments, agents, settings, objectives, projects, tasks,
executions, communications, memory, documents, approvals, reports, activity,
audit and provider usage.

`115_hq_legal_company.sql` is additive and:

- extends the department, approval and report constraints;
- adds approval detail columns and Company Brain category/status/version;
- adds `decisions`, `key_results`, `prospects`, `campaigns`;
- adds `regulatory_sources`, `regulatory_checks`, `regulatory_updates`;
- adds `legal_documents`, `legal_document_revisions`;
- adds `compliance_items`, `compliance_risks`, `privacy_requests`, `vendors`,
  `accessibility_reviews`;
- seeds the Legal director, two company decisions, six Company Brain entries,
  nine regulatory sources, nine policy records, the 22-item checklist, four
  risks, seven vendors and one accessibility review;
- revokes HQ schema access from customer roles.

All seeded legal material is explicitly unverified or missing. No seed claims
compliance.

## Environment variables

Existing Zenvio variables are reused. HQ adds no paid service.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection used by HQ and migrations |
| `GEMINI_API_KEY` | optional | Free Gemini inference |
| `GROQ_API_KEY` | optional | Free Groq inference (default model `openai/gpt-oss-120b`) |
| `HQ_SKIP_MODEL_DISCOVERY` | no | Test-only escape hatch; skips the stored-availability check |
| `HQ_VAULT_KEY` | optional | Encrypts provider keys saved from Settings |
| `HQ_PAID_AI_ENABLED` | no | Must never be set; paid AI is blocked regardless |
| `CRON_SECRET` | optional | Alternative bearer for `/api/jobs` |
| `JOB_SCHEDULER_PROVIDER=github-actions` | for scheduler | Enables OIDC authorization |

With no provider key, AI work stays queued and deterministic tools still run.

## Setup, migration and deployment

1. Back up the database.
2. Set `DATABASE_URL`.
3. Run `npm run migrate` (or `node scripts/migrate.mjs`). 050 is additive to 049;
   if 049 was already applied, only 050 runs.
4. Verify `hq.agents` has exactly five rows and the legal seeds exist.
5. Confirm `JOB_SCHEDULER_PROVIDER=github-actions` and the workflow on `main`.
6. Deploy the application so `/api/jobs` and `/hq/*` exist.
7. Sign in as the master administrator and open `/hq`.
8. Confirm five directors, run one safe command, and approve nothing restricted
   until you have read the request.
9. Configure a free provider key in Settings or the server environment.
10. Run **Check sources now** and inspect stored evidence before trusting the
    monitor.

Migration is not reversible automatically. Do not edit 049 after it has been
applied; add a new migration instead.

## Background scheduling

`.github/workflows/scheduled-jobs.yml` runs every five minutes and calls
`/api/jobs?hq=1` after authenticating with GitHub OIDC. That call drains HQ
executions, creates due briefings and checks up to two due regulatory sources. The
same workflow then processes scheduled email. HQ failures are isolated from email
delivery.

If the scheduler is disabled, queued work and source checks stop. Nothing in the
web request path pretends to execute them.

## Tests and checks

Verified in this workspace:

- `npx tsc --noEmit` — exit 0.
- `node --test tests/*.test.mjs` — 758 tests, 758 passed, 0 failed.
  - `tests/hq.test.mjs` — 18 tests covering five directors, tool allowlists,
    $0 spend, free-provider blocking, restricted intents including external
    messages/legal publication/data export/infrastructure, command routing and
    handoffs, both migrations and navigation surfaces.
- `npm run build` — exit 0, all `/hq/*` routes compiled.
- Migration 050 parsed successfully with a PostgreSQL SQL formatter.

Not run here:

- applying 049/050 to a real Postgres database;
- any AI provider call;
- any regulatory source fetch;
- sign-in and browser interaction;
- Vercel deployment or cron execution;
- manual accessibility, penetration or legal review.

## Delivery status

| Capability | Classification | Evidence / gap |
| --- | --- | --- |
| Exactly five directors with distinct instructions | Complete and verified | Registry test, schema constraint, typecheck |
| CEO-to-director messaging and recorded handoffs | Implemented, not verified | Runtime and UI compiled; no live session |
| Commands create objectives, projects and tasks | Implemented, not verified | Deterministic parser tested; DB execution untested |
| Durable queue, leases, retries, recovery | Implemented, not verified | Code and scheduler wired; no live worker run |
| Backend approval enforcement and four decisions | Implemented, not verified | Policy guards tested and schema constrained; no live approval round trip |
| $0 paid AI, no paid fallback, quota pause | Complete and verified | Gateway guards and tests; no live provider call |
| Company Brain, versioning, corrections | Implemented, not verified | Schema and UI compiled; no DB round trip |
| Evidence-based OKR progress | Implemented, not verified | Progress formula and evidence guard; no seed objectives |
| Sales pipeline and campaigns | Implemented, not verified | Tables, API and UI; no live data |
| Support aggregates | Implemented, not verified | Reads existing table; no live DB |
| Finance from reconciled data | Implemented, not verified | Existing finance snapshot reused; no live billing data |
| Legal regulatory monitoring with evidence | Implemented, not verified | Real fetch/hash/store code; no source fetched here |
| Legal checklist, risk register, policies, privacy, vendors, accessibility | Implemented, not verified | Schema, API and UI; no DB round trip |
| Legal publication requires approval | Implemented, not verified | Approval-only transition in code; no publish action exists; no live round trip |
| Weekly/monthly compliance reports | Implemented, not verified | Generator and schedule wired; no DB |
| 2D command center independent of 3D | Implemented, not verified | Build and nav/CSS tests; not rendered in a browser here |
| 3D office reflects stored status | Implemented, not verified | Three.js compiled; no browser/WebGL check |
| Audit history immutable | Implemented, not verified | 049 trigger and migration test; not exercised on a live database |
| Cloud operation without CEO's computer | Partial | App is cloud-shaped and scheduler exists; not deployed or run here |
| Existing customer functionality intact | Complete and verified | Full 758-test suite and build pass |
| No unapproved production/financial changes | Complete and verified | No deployment, migration, Stripe or billing action was performed |

**Production deployment status:** not deployed by this work. No migration was
applied and no environment secret was created.

## Known limitations

- No licensed attorney has reviewed the seeded policies, checklist, risks or
  vendor records. They are a starting register, not a legal opinion.
- Regulatory monitoring is page-change detection over nine configured sources.
  It does not understand legal meaning, does not cover every jurisdiction, and can
  miss requirements or flag irrelevant edits.
- There is no UI to add a new regulatory source; sources are seeded. Extending
  coverage requires a migration or direct database administration.
- HQ cannot send external messages, publish policies, deploy code, change billing,
  issue refunds or export sensitive data. Approvals record a decision only.
- Finance depends on existing reconciled snapshots. If billing reconciliation is
  stale, HQ says so rather than estimating silently.
- Support metrics are aggregates; resolution-time reporting needs a completed
  ticket export that is not connected.
- No Vercel deployment status, Neon metrics, uptime monitor or GitHub deployment
  verification is connected. System Health lists these gaps.
- The 3D office is an additional view; it was not rendered in a browser here.
- Free AI quotas can end or change. HQ pauses rather than paying.
- Provider keys saved through Settings require `HQ_VAULT_KEY`; without it, use
  server environment variables.

## Operations runbook

**Queue not moving:** open System Health. Check queued/running counts, stale
leases, last worker time and last error. Confirm the GitHub workflow is enabled and
its OIDC call succeeds. Use **Run worker now** for a single manual drain.

**AI work stuck waiting:** open AI Providers & Usage. A provider with no key,
expired quota or cooldown leaves work queued. Add a free key or wait for cooldown.
Do not enable a paid provider; the gateway will reject it.

**Regulatory source failing:** open Legal & Compliance. The source shows its HTTP
status and error. A blocked or changed page is a verification failure, not a legal
conclusion. Check the official URL manually before recording applicability.

**High-risk compliance item:** the risk register flags it and the Command Center
shows an alert. Assign remediation to the responsible department, record evidence,
and obtain qualified counsel for material questions.

**Emergency stop:** Settings → Emergency stop. It halts claims and cancels active
leases. Clear it deliberately; queued work does not resume automatically until the
next worker run.

**Incorrect Company Brain record:** correct it from Settings → Company memory. The
old record is superseded, not deleted; the version increments.
