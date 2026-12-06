-- Seasonal branding system: website lockups, scheduling metadata, custom themes
-- and uploaded overlays. Additive only; existing tables keep their rows.

alter table private.seasonal_themes
  add column if not exists description text not null default '',
  add column if not exists kind text not null default 'builtin',
  add column if not exists priority integer not null default 50,
  add column if not exists accent text not null default '#365cff',
  add column if not exists start_time text,
  add column if not exists end_time text,
  add column if not exists starts_on_rule text,
  add column if not exists ends_on_rule text,
  add column if not exists one_off_starts_at timestamptz,
  add column if not exists one_off_ends_at timestamptz,
  add column if not exists version integer not null default 1,
  add column if not exists updated_at timestamptz not null default now();

do $$ begin
  alter table private.seasonal_themes
    add constraint seasonal_themes_kind_check check (kind in ('builtin','custom'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table private.seasonal_themes
    add constraint seasonal_themes_priority_check check (priority between 0 and 100);
exception when duplicate_object then null; end $$;

alter table private.seasonal_branding
  add column if not exists manual_expires_at timestamptz;

alter table private.seasonal_branding_history
  add column if not exists previous_theme text,
  add column if not exists source text,
  add column if not exists theme_version integer;

-- Default calendar from the product brief. Windows stay editable in the admin.
insert into private.seasonal_themes
  (slug, label, icon_prefix, description, priority, starts_on, ends_on, starts_on_rule, ends_on_rule)
values
  ('newyear', 'New Year''s', 'newyear', 'Fireworks, gold accents and scattered confetti.', 95, '12-27', '01-05', null, null),
  ('christmas', 'Christmas', 'christmas', 'A Santa hat, snowflakes and a soft snowline.', 90, '12-01', '12-26', null, null),
  ('valentines', 'Valentine''s Day', 'valentines', 'Hearts and a blush ribbon beside the mark.', 85, '02-01', '02-14', null, null),
  ('halloween', 'Halloween', 'halloween', 'A pumpkin, a web corner and small bats.', 80, '10-15', '10-31', null, null),
  ('thanksgiving', 'Thanksgiving', 'thanksgiving', 'Amber leaves and a small harvest cluster.', 75, '11-01', '11-30', null, 'thanksgiving'),
  ('independence', 'Independence Day', 'independence', 'Stars and a red, white and blue ribbon.', 70, '07-01', '07-05', null, null),
  ('easter', 'Easter', 'easter', 'Blossom, leaf sprig and pastel eggs around Easter Sunday.', 60, '03-01', '04-30', 'easter-14', 'easter+1'),
  ('summer', 'Summer', 'summer', 'Sun rays and two pale-blue waves.', 20, '06-01', '08-31', null, null),
  ('spring', 'Spring', 'spring', 'Fresh flowers and grass along the edge.', 15, '03-01', '05-31', null, null),
  ('autumn', 'Fall / Autumn', 'autumn', 'Warm autumn leaves at the corners.', 10, '09-01', '10-31', null, null)
on conflict (slug) do update set
  label = excluded.label,
  description = excluded.description,
  priority = excluded.priority,
  starts_on = excluded.starts_on,
  ends_on = excluded.ends_on,
  starts_on_rule = excluded.starts_on_rule,
  ends_on_rule = excluded.ends_on_rule,
  updated_at = now();

create table if not exists private.seasonal_theme_assets (
  theme_slug text not null references private.seasonal_themes(slug) on delete cascade,
  kind text not null check (kind in ('icon_overlay','wordmark_overlay')),
  content_type text not null,
  width integer,
  height integer,
  bytes integer not null,
  version integer not null default 1,
  data bytea not null,
  updated_at timestamptz not null default now(),
  primary key (theme_slug, kind)
);

alter table private.seasonal_theme_assets enable row level security;
revoke all on private.seasonal_theme_assets from public, anon, authenticated;

create index if not exists seasonal_themes_enabled_idx on private.seasonal_themes(enabled, priority desc);
create index if not exists seasonal_history_created_idx on private.seasonal_branding_history(created_at desc);
