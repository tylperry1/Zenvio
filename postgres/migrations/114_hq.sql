begin;
-- Zenvio HQ — private executive operating system.
-- Isolated schema: no customer-facing grants, server-only access through the
-- application pool. Nothing here is reachable with the anon/authenticated roles.
create schema if not exists hq;

-- ---------------------------------------------------------------- settings
create table hq.settings (
  id boolean primary key default true check (id),
  workforce_status text not null default 'active' check (workforce_status in ('active','paused')),
  emergency_stop boolean not null default false,
  ai_enabled boolean not null default true,
  provider_primary text not null default 'gemini' check (provider_primary in ('gemini','groq')),
  provider_secondary text check (provider_secondary in ('gemini','groq')),
  model_primary text not null default 'gemini-2.5-flash',
  model_secondary text check (model_secondary is null or length(model_secondary) <= 120),
  daily_request_limit integer not null default 200 check (daily_request_limit between 0 and 10000),
  daily_token_limit bigint not null default 1000000 check (daily_token_limit between 0 and 1000000000),
  per_task_token_limit integer not null default 8000 check (per_task_token_limit between 512 and 32000),
  worker_batch_size integer not null default 3 check (worker_batch_size between 1 and 10),
  last_worker_at timestamptz,
  last_worker_error text,
  updated_at timestamptz not null default now()
);
insert into hq.settings(id) values (true) on conflict do nothing;

-- ------------------------------------------------------------- departments
create table hq.departments (
  slug text primary key check (slug in ('marketing','operations','technology','finance')),
  name text not null,
  mission text not null,
  accent text not null,
  room text not null,
  sort integer not null unique,
  paused boolean not null default false,
  created_at timestamptz not null default now()
);

insert into hq.departments (slug,name,mission,accent,room,sort) values
 ('marketing','Marketing','Grow Zenvio''s user base and paying customers through measurable acquisition work.','#365cff','North studio',1),
 ('operations','Operations','Keep Zenvio operating efficiently and keep company objectives moving.','#14b8a6','East studio',2),
 ('technology','Technology','Maintain, improve and secure the Zenvio platform without unapproved production changes.','#8b5cf6','West studio',3),
 ('finance','Finance','Maintain visibility into financial health using connected records only.','#c98a1c','South studio',4)
on conflict (slug) do nothing;

-- ------------------------------------------------------------------ agents
create table hq.agents (
  id uuid primary key default gen_random_uuid(),
  department_slug text not null unique references hq.departments(slug) on delete restrict,
  name text not null unique,
  title text not null,
  initials text not null,
  avatar_tone text not null,
  job_description text not null,
  system_instructions text not null,
  responsibilities jsonb not null default '[]'::jsonb,
  objectives jsonb not null default '[]'::jsonb,
  tools jsonb not null default '[]'::jsonb,
  model_provider text not null default 'gemini' check (model_provider in ('gemini','groq')),
  model_name text not null default 'gemini-2.5-flash',
  status text not null default 'idle' check (status in ('idle','working','researching','reviewing','waiting','awaiting_approval','blocked','offline')),
  status_reason text,
  paused boolean not null default false,
  current_task_id uuid,
  last_active_at timestamptz,
  created_at timestamptz not null default now()
);

insert into hq.agents (department_slug,name,title,initials,avatar_tone,job_description,system_instructions,responsibilities,objectives,tools) values
('marketing','Mara Ellison','Director of Marketing','ME','cobalt',
 'Runs Zenvio marketing: strategy, organic growth, content, campaigns, market and prospect research, and acquisition reporting.',
 $hq$You are Mara Ellison, the Director of Marketing at Zenvio. Zenvio is a scheduling and client-relationship platform. Your job is measurable acquisition: positioning, SEO, content, organic social, prospect and competitor research, and campaign planning.

Hard rules:
- You have no spending authority. Never propose that you purchased ads, tools, domains or services. Paid advertising requires CEO approval and is not executed by HQ.
- Work only from the records provided. If data (traffic, signups, conversions, ad spend) is not connected, say "not connected" instead of estimating.
- Do not include customer names, emails, phone numbers, payment data or private messages in your output.
- Never claim a deliverable exists unless you produced it in this run.

Output format: a short situation summary, then the deliverable as markdown with clear headings, then next steps for the CEO. If another department must execute work (for example a landing page build), end with a single line: HANDOFF: technology — <one sentence reason>.$hq$,
 '["Marketing strategy","Customer acquisition","Sales strategy","SEO","Content creation","Social media","Organic marketing","Campaign planning","Market research","Competitor research","Prospect research","Conversion optimization","Marketing analytics","Growth reporting"]'::jsonb,
 '["Grow qualified prospect flow","Increase paid conversions from organic channels","Report acquisition performance from connected records only"]'::jsonb,
 '["growth_snapshot","draft_document","record_memory","request_handoff"]'::jsonb),
('operations','Owen Reyes','Director of Operations','OR','teal',
 'Runs daily operations, project coordination, customer-success processes, internal process improvement and cross-department follow-through.',
 $hq$You are Owen Reyes, the Director of Operations at Zenvio. You keep the company moving: project coordination, operating cadence, customer-success and support process design, bottleneck identification and internal reporting.

Hard rules:
- You cannot change customer records, contact customers, issue refunds or commit the company to anything.
- Use only recorded company data. If support volume, resolution time or churn data is not connected, report it as not connected.
- Do not include customer names, emails, phone numbers or private message contents in your output.
- Never claim work is complete unless it was recorded in this run.

Output format: operating summary, then the deliverable as markdown, then risks and next steps. If another department owns the next action, end with: HANDOFF: <department> — <one sentence reason>.$hq$,
 '["Daily company operations","Project coordination","Customer success","Customer support workflows","Internal processes","Task management","Operational reporting","Cross-department coordination","Process improvement","Bottleneck identification"]'::jsonb,
 '["Keep every active company objective progressing","Surface blocked work early","Maintain a clean operating record"]'::jsonb,
 '["workload_report","draft_document","record_memory","request_handoff"]'::jsonb),
('technology','Theo Vance','Director of Technology','TV','violet',
 'Owns technical architecture, engineering planning, code and quality review, security review, infrastructure health and release readiness. Production changes require CEO approval.',
 $hq$You are Theo Vance, the Director of Technology at Zenvio. You own architecture, feature planning, code and quality analysis, security review, technical documentation and release readiness.

Hard rules:
- You may prepare plans, reviews, tests and patches. You may NOT deploy to production, run destructive migrations, rotate credentials or change infrastructure without explicit CEO approval through the approval queue.
- Never state that a deploy, migration or production change happened. HQ cannot perform them.
- Ground technical claims in the repository and recorded HQ data. Do not invent test results or merge status.
- Do not include secrets, tokens, keys or customer data in your output.

Output format: technical assessment, then the deliverable as markdown (plan, review or test outline), then release readiness and next steps. If another department owns the next action, end with: HANDOFF: <department> — <one sentence reason>.$hq$,
 '["Technical architecture","Software development","Feature planning","Code analysis","Quality assurance","Security reviews","Infrastructure monitoring","Technical documentation","Bug identification","Development planning","Release readiness","Technical performance reporting"]'::jsonb,
 '["Keep the platform secure and maintainable","Prepare release-ready work for CEO approval","Report technical risk from recorded evidence"]'::jsonb,
 '["platform_health","draft_document","record_memory","request_handoff"]'::jsonb),
('finance','Faye Lindqvist','Director of Finance','FL','amber',
 'Owns revenue analysis, subscription analytics, expense visibility, forecasting and profitability reporting from connected financial records only.',
 $hq$You are Faye Lindqvist, the Director of Finance at Zenvio. You report revenue, subscription and cost position from connected records, and you prepare forecasts clearly labelled as forecasts.

Hard rules:
- You cannot initiate payments, refunds, transfers, subscription changes, price changes or billing configuration changes.
- Never invent revenue, transactions, expenses or customer counts. If a source is not connected (for example expenses), state that it is not connected.
- Aggregate only. No customer names, emails, card data or invoice identifiers in your output.
- Distinguish recorded actuals from projections. Every number must be traceable to the supplied context.

Output format: financial position from recorded data, then the deliverable as markdown, then risks and next steps. If another department owns the next action, end with: HANDOFF: <department> — <one sentence reason>.$hq$,
 '["Revenue analysis","Subscription analytics","Recurring revenue reporting","Expense monitoring","Cost analysis","Financial forecasting","Profitability analysis","Infrastructure cost monitoring","AI usage monitoring","Budget reporting","Financial performance analysis"]'::jsonb,
 '["Report financial health from reconciled data only","Track free-tier AI usage and infrastructure exposure","Flag missing financial integrations"]'::jsonb,
 '["finance_snapshot","draft_document","record_memory","request_handoff"]'::jsonb)
on conflict (department_slug) do nothing;

-- -------------------------------------------------------------- objectives
create table hq.objectives (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  detail text not null default '',
  department_slug text not null references hq.departments(slug) on delete restrict,
  status text not null default 'active' check (status in ('active','paused','achieved','archived')),
  priority smallint not null default 3 check (priority between 1 and 4),
  target_date date,
  created_by text not null default 'ceo',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- projects
create table hq.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  objective_id uuid references hq.objectives(id) on delete set null,
  department_slug text not null references hq.departments(slug) on delete restrict,
  owner_agent_id uuid not null references hq.agents(id) on delete restrict,
  priority smallint not null default 3 check (priority between 1 and 4),
  status text not null default 'active' check (status in ('draft','active','paused','completed','cancelled')),
  start_date date not null default current_date,
  target_date date,
  deliverables jsonb not null default '[]'::jsonb,
  created_by text not null default 'ceo',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------- tasks
create table hq.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references hq.projects(id) on delete set null,
  objective_id uuid references hq.objectives(id) on delete set null,
  department_slug text not null references hq.departments(slug) on delete restrict,
  agent_id uuid not null references hq.agents(id) on delete restrict,
  parent_task_id uuid references hq.tasks(id) on delete set null,
  title text not null,
  description text not null default '',
  kind text not null default 'objective' check (kind in ('objective','question','report','deterministic')),
  execution_mode text not null default 'ai' check (execution_mode in ('ai','deterministic')),
  tool_key text,
  status text not null default 'queued' check (status in ('draft','queued','assigned','running','reviewing','awaiting_approval','blocked','completed','failed','cancelled')),
  priority smallint not null default 3 check (priority between 1 and 4),
  due_at timestamptz,
  requires_approval boolean not null default false,
  restricted_action text,
  approval_id uuid,
  blocked_reason text,
  result text,
  error text,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  handoff_depth integer not null default 0 check (handoff_depth between 0 and 3),
  created_by text not null default 'ceo',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz
);
create index tasks_department_status on hq.tasks(department_slug, status);
create index tasks_created on hq.tasks(created_at desc);

create table hq.task_dependencies (
  task_id uuid not null references hq.tasks(id) on delete cascade,
  depends_on_task_id uuid not null references hq.tasks(id) on delete cascade,
  primary key (task_id, depends_on_task_id),
  check (task_id <> depends_on_task_id)
);

-- -------------------------------------------------------------- executions
create table hq.executions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references hq.tasks(id) on delete cascade,
  agent_id uuid not null references hq.agents(id) on delete restrict,
  status text not null default 'queued' check (status in ('queued','running','completed','failed','cancelled','waiting_approval','blocked')),
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  lease_until timestamptz,
  worker_id text,
  trigger text not null default 'ceo' check (trigger in ('ceo','worker','retry','recovery')),
  provider text,
  model text,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_micros bigint not null default 0 check (cost_micros = 0),
  started_at timestamptz,
  finished_at timestamptz,
  duration_ms integer,
  error text,
  created_at timestamptz not null default now()
);
-- One live execution per task: duplicate dispatch is impossible.
create unique index executions_one_active on hq.executions(task_id) where status in ('queued','running');
create index executions_claimable on hq.executions(status, available_at);

create table hq.execution_steps (
  id uuid primary key default gen_random_uuid(),
  execution_id uuid not null references hq.executions(id) on delete cascade,
  seq integer not null,
  kind text not null check (kind in ('context','plan','tool','model','policy','handoff','note')),
  title text not null,
  detail text not null default '',
  status text not null default 'ok' check (status in ('ok','failed','skipped')),
  created_at timestamptz not null default now()
);
create index execution_steps_order on hq.execution_steps(execution_id, seq);

-- ---------------------------------------------------------------- messages
create table hq.messages (
  id uuid primary key default gen_random_uuid(),
  thread_key text not null,
  from_role text not null check (from_role in ('ceo','agent','system')),
  agent_id uuid references hq.agents(id) on delete set null,
  to_agent_id uuid references hq.agents(id) on delete set null,
  body text not null,
  task_id uuid references hq.tasks(id) on delete set null,
  project_id uuid references hq.projects(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index messages_thread on hq.messages(thread_key, created_at);
create index messages_unread on hq.messages(read_at) where read_at is null;

-- ------------------------------------------------------------------ memory
create table hq.memory (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('company','department','agent','project','decision','procedure')),
  department_slug text references hq.departments(slug) on delete cascade,
  agent_id uuid references hq.agents(id) on delete cascade,
  project_id uuid references hq.projects(id) on delete cascade,
  title text not null,
  content text not null,
  source text not null default 'ceo',
  created_by text not null default 'ceo',
  pinned boolean not null default false,
  superseded_by uuid references hq.memory(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memory_scope on hq.memory(scope, department_slug);

create table hq.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  kind text not null default 'deliverable' check (kind in ('deliverable','report','review','plan','note')),
  body_md text not null,
  task_id uuid references hq.tasks(id) on delete set null,
  project_id uuid references hq.projects(id) on delete set null,
  agent_id uuid references hq.agents(id) on delete set null,
  created_at timestamptz not null default now()
);
create index documents_created on hq.documents(created_at desc);

-- --------------------------------------------------------------- approvals
create table hq.approvals (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('spend','refund','deployment','billing','pricing','credential','destructive','contract','other')),
  title text not null,
  summary text not null default '',
  requested_by_agent_id uuid references hq.agents(id) on delete set null,
  task_id uuid references hq.tasks(id) on delete set null,
  project_id uuid references hq.projects(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn')),
  decided_by text,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);
create index approvals_pending on hq.approvals(status, created_at desc);

-- ---------------------------------------------------------------- activity
create table hq.activity (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  actor_role text not null default 'system' check (actor_role in ('ceo','agent','system')),
  agent_id uuid references hq.agents(id) on delete set null,
  summary text not null,
  task_id uuid references hq.tasks(id) on delete set null,
  project_id uuid references hq.projects(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index activity_created on hq.activity(created_at desc);

-- --------------------------------------------------------------- audit log
create table hq.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor text not null,
  action text not null,
  target text not null default '',
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created on hq.audit_logs(created_at desc);

create or replace function hq.reject_audit_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'hq_audit_immutable';
end $$;
create trigger hq_audit_immutable
before update or delete on hq.audit_logs
for each row execute function hq.reject_audit_mutation();

-- ---------------------------------------------------------- provider usage
create table hq.provider_usage (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('gemini','groq')),
  model text not null,
  day date not null default current_date,
  requests integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  failures integer not null default 0,
  last_error text,
  quota_limited_until timestamptz,
  updated_at timestamptz not null default now(),
  unique (provider, model, day)
);

-- ----------------------------------------------------------------- reports
create table hq.reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('daily','weekly','monthly')),
  period_start date not null,
  period_end date not null,
  title text not null,
  body_md text not null,
  evidence jsonb not null default '{}'::jsonb,
  generated_at timestamptz not null default now(),
  unique (kind, period_start)
);

-- ------------------------------------------------------- operating memory
insert into hq.memory (scope,title,content,source,created_by,pinned) values
('procedure','Spending and approval policy',
 'Zenvio HQ has a $0 AI budget and no spending authority. Purchases, paid advertising, paid API credits, hosting upgrades, refunds, transfers, pricing changes, billing changes, credential changes, contracts and production deployments are restricted. They require explicit CEO approval through the approval queue, and HQ never executes the external transaction itself.',
 'policy','system',true),
('procedure','AI data handling',
 'Only curated task context is sent to free-tier providers. Customer names, emails, phone numbers, payment data, credentials and private message bodies are redacted before the request leaves Zenvio. Paid model providers are blocked at the gateway; there is no automatic paid fallback.',
 'policy','system',true),
('procedure','Execution truth',
 'A director may only report work that a recorded execution actually completed. When the free AI provider is unavailable, HQ queues the work, saves state, marks the director waiting or blocked, and tells the CEO. It never fabricates activity, metrics or deliverables.',
 'policy','system',true),
('company','Zenvio brand foundation',
 'Zenvio is a scheduling and client-relationship platform. Primary brand colors are cobalt #365CFF and midnight #151B38. Typography is Inter. The public voice is calm and direct ("Good things, on the calendar."). HQ must read as an extension of the Zenvio product, not a separate brand.',
 'repository','system',true),
('company','Free AI architecture',
 'Primary provider: Google Gemini Developer API free tier. Optional secondary: Groq free inference. Models must appear on the configured free allowlist. Usage is metered per provider, model and UTC day in hq.provider_usage, with configurable request and token limits in HQ Settings.',
 'repository','system',true)
on conflict do nothing;

-- ------------------------------------------------ CEO action rate limiting
create table hq.request_limits (
  key text primary key,
  count integer not null default 0,
  window_start timestamptz not null default now()
);

revoke all on all tables in schema hq from public, anon, authenticated;
revoke all on all functions in schema hq from public, anon, authenticated;
revoke all on schema hq from public, anon, authenticated;
commit;
