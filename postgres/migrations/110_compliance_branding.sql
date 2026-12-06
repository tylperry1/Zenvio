-- Compliance Center, accessibility findings and seasonal PWA branding.
-- Additive only. No existing table is altered and no customer data is touched.

create table if not exists private.compliance_items (
  id text primary key,
  category text not null check (category in ('legal','privacy','consent','accessibility','security','communications','billing','requests','incidents','subprocessors','evidence')),
  title text not null,
  status text not null default 'not_assessed' check (status in ('not_assessed','needs_attention','in_progress','ready_for_legal_review','reviewed')),
  owner text,
  last_reviewed_at timestamptz,
  next_review_at timestamptz,
  notes text,
  updated_at timestamptz not null default now()
);

create table if not exists private.compliance_evidence (
  id uuid primary key default gen_random_uuid(),
  item_id text references private.compliance_items(id) on delete cascade,
  label text not null,
  reference text not null,
  created_at timestamptz not null default now()
);

create table if not exists private.incidents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  severity text not null default 'low' check (severity in ('low','medium','high','critical')),
  status text not null default 'open' check (status in ('open','investigating','contained','resolved')),
  summary text not null,
  notification_required boolean not null default false,
  notified_at timestamptz,
  started_at timestamptz not null default now(),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists private.accessibility_findings (
  id uuid primary key default gen_random_uuid(),
  area text not null,
  wcag text not null,
  severity text not null default 'medium' check (severity in ('low','medium','high','critical')),
  description text not null,
  status text not null default 'open' check (status in ('open','in_progress','fixed','wont_fix','not_applicable')),
  evidence text,
  detected_by text not null default 'manual',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists private.seasonal_themes (
  slug text primary key,
  label text not null,
  icon_prefix text not null,
  starts_on text,
  ends_on text,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists private.seasonal_branding (
  id smallint primary key default 1 check (id = 1),
  mode text not null default 'off' check (mode in ('off','scheduled','manual')),
  active_theme text references private.seasonal_themes(slug) on delete set null,
  manual_theme text references private.seasonal_themes(slug) on delete set null,
  timezone text not null default 'America/New_York',
  updated_at timestamptz not null default now()
);

create table if not exists private.seasonal_branding_history (
  id uuid primary key default gen_random_uuid(),
  theme text not null,
  action text not null,
  actor_id uuid references public."user"(id) on delete set null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);

insert into private.seasonal_themes(slug, label, icon_prefix, starts_on, ends_on) values
  ('christmas', 'Christmas', 'christmas', '12-01', '12-26'),
  ('halloween', 'Halloween', 'halloween', '10-01', '10-31'),
  ('valentines', 'Valentine''s Day', 'valentines', '02-01', '02-15'),
  ('newyear', 'New Year''s', 'newyear', '12-27', '01-05'),
  ('independence', 'Independence Day', 'independence', '07-01', '07-07'),
  ('spring', 'Easter / Spring', 'spring', '03-01', '05-31'),
  ('autumn', 'Fall / Autumn', 'autumn', '09-15', '11-10')
on conflict (slug) do nothing;

insert into private.seasonal_branding(id) values (1) on conflict (id) do nothing;

alter table private.compliance_items enable row level security;
alter table private.compliance_evidence enable row level security;
alter table private.incidents enable row level security;
alter table private.accessibility_findings enable row level security;
alter table private.seasonal_themes enable row level security;
alter table private.seasonal_branding enable row level security;
alter table private.seasonal_branding_history enable row level security;

revoke all on private.compliance_items from public, anon, authenticated;
revoke all on private.compliance_evidence from public, anon, authenticated;
revoke all on private.incidents from public, anon, authenticated;
revoke all on private.accessibility_findings from public, anon, authenticated;
revoke all on private.seasonal_themes from public, anon, authenticated;
revoke all on private.seasonal_branding from public, anon, authenticated;
revoke all on private.seasonal_branding_history from public, anon, authenticated;

create index if not exists compliance_items_category_idx on private.compliance_items(category);
create index if not exists incidents_open_idx on private.incidents(status, started_at desc);
create index if not exists accessibility_findings_status_idx on private.accessibility_findings(status, severity);
