-- Analytics Center: first-party event storage, pre-aggregated daily rollups,
-- tracked links and operational events.
--
-- Design notes:
--  * Raw events are append-only and keyed by a client-supplied uuid, so a retried
--    beacon can never double count (ON CONFLICT (event_id) DO NOTHING).
--  * Dashboards read `private.analytics_daily` and the small visitor/session day
--    tables, never an unbounded scan of the raw event table.
--  * Everything lives in `private`, has RLS enabled and is revoked from the
--    public/anon/authenticated roles, matching every other platform table.

create table if not exists private.analytics_events (
  id bigint generated always as identity primary key,
  event_id uuid not null,
  name text not null check (name ~ '^[a-z][a-z0-9_]{1,48}$'),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  source_kind text not null check (source_kind in ('client', 'server')),
  visitor_id text check (visitor_id is null or visitor_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  session_id text check (session_id is null or session_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  user_id uuid references public."user"(id) on delete set null,
  business_id uuid references public.profiles(id) on delete set null,
  path text check (path is null or length(path) <= 300),
  referrer_host text check (referrer_host is null or length(referrer_host) <= 255),
  source text check (source is null or length(source) <= 40),
  medium text check (medium is null or length(medium) <= 40),
  campaign text check (campaign is null or length(campaign) <= 80),
  device text check (device is null or device in ('desktop', 'tablet', 'mobile', 'unknown')),
  browser text check (browser is null or length(browser) <= 20),
  os text check (os is null or length(os) <= 20),
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  properties jsonb not null default '{}'::jsonb check (jsonb_typeof(properties) = 'object' and pg_column_size(properties) <= 2048),
  is_bot boolean not null default false,
  unique (event_id)
);
create index if not exists analytics_events_time on private.analytics_events(occurred_at desc);
create index if not exists analytics_events_name_time on private.analytics_events(name, occurred_at desc);
create index if not exists analytics_events_business_time on private.analytics_events(business_id, occurred_at desc);
create index if not exists analytics_events_visitor_time on private.analytics_events(visitor_id, occurred_at desc);
create index if not exists analytics_events_session_time on private.analytics_events(session_id, occurred_at desc);
create index if not exists analytics_events_bot_time on private.analytics_events(is_bot, occurred_at desc);

-- Daily event counts by one reporting dimension. `events` is safe to sum across
-- dimensions; `visitors`/`sessions` are only maintained for dimension 'total'
-- because summing distinct people across dimensions would double count.
create table if not exists private.analytics_daily (
  day date not null,
  event_name text not null,
  dimension text not null check (dimension in ('total', 'page', 'landing', 'source', 'medium', 'campaign', 'referrer', 'device', 'browser', 'os', 'country')),
  value text not null default '' check (length(value) <= 300),
  is_bot boolean not null default false,
  events integer not null default 0 check (events >= 0),
  visitors integer not null default 0 check (visitors >= 0),
  sessions integer not null default 0 check (sessions >= 0),
  primary key (day, event_name, dimension, value, is_bot)
);
create index if not exists analytics_daily_lookup on private.analytics_daily(event_name, day desc);

-- One row per visitor per day per reported dimension. Bounded by traffic and the
-- retention window; used for unique-visitor counts without scanning events.
create table if not exists private.analytics_visitor_days (
  day date not null,
  visitor_id text not null,
  event_name text not null,
  dimension text not null,
  value text not null default '',
  primary key (day, visitor_id, event_name, dimension, value)
);
create index if not exists analytics_visitor_days_lookup on private.analytics_visitor_days(event_name, day desc);

create table if not exists private.analytics_session_days (
  day date not null,
  session_id text not null,
  primary key (day, session_id)
);

-- ---------------------------------------------------------------------------
-- Tracked links
-- ---------------------------------------------------------------------------
create table if not exists private.tracked_links (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,63}$'),
  name text not null check (length(name) between 1 and 80),
  destination text not null check (destination ~ '^https://' and length(destination) <= 2048),
  source text check (source is null or length(source) <= 40),
  medium text check (medium is null or length(medium) <= 40),
  campaign text check (campaign is null or length(campaign) <= 80),
  notes text not null default '' check (length(notes) <= 500),
  enabled boolean not null default true,
  expires_at timestamptz,
  created_by uuid references public."user"(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tracked_links_created on private.tracked_links(created_at desc);

create table if not exists private.tracked_link_clicks (
  id bigint generated always as identity primary key,
  link_id uuid not null references private.tracked_links(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  visitor_id text,
  session_id text,
  referrer_host text check (referrer_host is null or length(referrer_host) <= 255),
  source text,
  medium text,
  campaign text,
  device text check (device is null or device in ('desktop', 'tablet', 'mobile', 'unknown')),
  browser text,
  os text,
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  destination text not null,
  is_bot boolean not null default false
);
create index if not exists tracked_link_clicks_link_time on private.tracked_link_clicks(link_id, occurred_at desc);
create index if not exists tracked_link_clicks_time on private.tracked_link_clicks(occurred_at desc);
create index if not exists tracked_link_clicks_visitor on private.tracked_link_clicks(visitor_id, occurred_at desc);

create table if not exists private.link_visitor_days (
  link_id uuid not null references private.tracked_links(id) on delete cascade,
  day date not null,
  visitor_id text not null,
  clicks integer not null default 1 check (clicks >= 1),
  primary key (link_id, day, visitor_id)
);

-- The link/touch a visitor most recently (and first) arrived through. Used to
-- attribute downstream registrations and bookings without guessing.
create table if not exists private.link_attribution (
  visitor_id text primary key check (visitor_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  first_link_id uuid references private.tracked_links(id) on delete set null,
  first_seen_at timestamptz not null default now(),
  last_link_id uuid references private.tracked_links(id) on delete set null,
  last_click_at timestamptz not null default now()
);

create table if not exists private.link_conversions (
  id bigint generated always as identity primary key,
  link_id uuid not null references private.tracked_links(id) on delete cascade,
  event_name text not null,
  touch text not null check (touch in ('first', 'last')),
  subject_key text not null,
  user_id uuid references public."user"(id) on delete set null,
  business_id uuid references public.profiles(id) on delete set null,
  occurred_at timestamptz not null default now(),
  unique (link_id, event_name, touch, subject_key)
);

-- ---------------------------------------------------------------------------
-- Operational events for System Health
-- ---------------------------------------------------------------------------
create table if not exists private.system_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  kind text not null check (length(kind) between 1 and 60),
  severity text not null check (severity in ('critical', 'high', 'medium', 'low')),
  route text not null default '' check (length(route) <= 200),
  status_code integer,
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 2048),
  dedupe_key text unique,
  resolved_at timestamptz
);
create index if not exists system_events_time on private.system_events(occurred_at desc);
create index if not exists system_events_severity on private.system_events(severity, occurred_at desc);

-- Retention is configurable; analytics data is never kept indefinitely.
create table if not exists private.analytics_settings (
  id boolean primary key default true check (id),
  retention_days integer not null default 90 check (retention_days between 7 and 730),
  updated_at timestamptz not null default now()
);
insert into private.analytics_settings(id) values (true) on conflict (id) do nothing;

create or replace function private.purge_analytics() returns void
language plpgsql
as $$
declare cutoff timestamptz;
begin
  select now() - make_interval(days => retention_days) into cutoff from private.analytics_settings where id;
  delete from private.analytics_events where occurred_at < cutoff;
  delete from private.tracked_link_clicks where occurred_at < cutoff;
  delete from private.analytics_visitor_days where day < cutoff::date;
  delete from private.analytics_session_days where day < cutoff::date;
  delete from private.link_visitor_days where day < cutoff::date;
  delete from private.link_attribution where last_click_at < cutoff;
  delete from private.system_events where occurred_at < cutoff and resolved_at is not null;
end;
$$;

alter table private.analytics_events enable row level security;
alter table private.analytics_daily enable row level security;
alter table private.analytics_visitor_days enable row level security;
alter table private.analytics_session_days enable row level security;
alter table private.tracked_links enable row level security;
alter table private.tracked_link_clicks enable row level security;
alter table private.link_visitor_days enable row level security;
alter table private.link_attribution enable row level security;
alter table private.link_conversions enable row level security;
alter table private.system_events enable row level security;
alter table private.analytics_settings enable row level security;

revoke all on private.analytics_events, private.analytics_daily, private.analytics_visitor_days,
  private.analytics_session_days, private.tracked_links, private.tracked_link_clicks,
  private.link_visitor_days, private.link_attribution, private.link_conversions,
  private.system_events, private.analytics_settings from public, anon, authenticated;
