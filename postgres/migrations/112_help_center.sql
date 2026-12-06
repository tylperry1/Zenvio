begin;
-- Help Center 2.0: editorial lifecycle, public article metadata, feedback and
-- search analytics on the shared knowledge base, human-readable ticket numbers,
-- and Operations Director drafting/escalation records.
--
-- Additive on 066–068 (tickets) and 095 (knowledge base). No table is dropped and
-- every new table is revoked from public, anon and authenticated.

-- ── Categories ───────────────────────────────────────────────────────────────
alter table private.support_kb_categories
  add column if not exists description text not null default '' check (length(description) <= 400),
  add column if not exists icon text not null default 'file' check (length(icon) <= 40),
  add column if not exists updated_at timestamptz not null default now();

-- ── Articles: editorial workflow + presentation metadata ────────────────────
alter table private.support_kb_articles
  add column if not exists description text not null default '' check (length(description) <= 320),
  add column if not exists keywords text[] not null default '{}',
  add column if not exists status text not null default 'draft'
    check (status in ('draft','in_review','published','archived')),
  add column if not exists featured boolean not null default false,
  add column if not exists kind text not null default 'article'
    check (kind in ('article','faq','announcement')),
  add column if not exists sort_order integer not null default 0,
  add column if not exists video_url text not null default '' check (length(video_url) <= 300),
  add column if not exists review_due_at timestamptz,
  add column if not exists helpful_count integer not null default 0 check (helpful_count >= 0),
  add column if not exists unhelpful_count integer not null default 0 check (unhelpful_count >= 0);

-- Existing rows: a published article keeps its audience; drafts stay drafts.
update private.support_kb_articles
   set status = case when published then 'published' else 'draft' end
 where status = 'draft';

-- `published` is derived from `status` so the two can never disagree. The admin
-- API only writes `status`; older callers that pass `published` are normalised.
create or replace function private.support_kb_sync_published() returns trigger
language plpgsql as $$
begin
  new.published := (new.status = 'published');
  if new.published and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end $$;

drop trigger if exists support_kb_sync_published on private.support_kb_articles;
create trigger support_kb_sync_published
  before insert or update on private.support_kb_articles
  for each row execute function private.support_kb_sync_published();

create index if not exists support_kb_public_listing
  on private.support_kb_articles(status, kind, sort_order, updated_at desc)
  where status = 'published';
create index if not exists support_kb_keywords on private.support_kb_articles using gin (keywords);
create index if not exists support_kb_articles_fts
  on private.support_kb_articles
  using gin (to_tsvector('english', title || ' ' || description || ' ' || body));

-- ── Article view analytics (daily aggregate, no per-visitor rows) ────────────
create table if not exists private.support_kb_view_daily (
  article_id uuid not null references private.support_kb_articles(id) on delete cascade,
  day date not null default current_date,
  source text not null default 'help_center'
    check (source in ('help_center','search','contextual','direct')),
  views integer not null default 1 check (views > 0),
  primary key (article_id, day, source)
);
create index if not exists support_kb_views_day on private.support_kb_view_daily(day desc, views desc);

-- ── Article feedback (one vote per voter per article, updatable) ─────────────
create table if not exists private.support_kb_feedback (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null references private.support_kb_articles(id) on delete cascade,
  helpful boolean not null,
  reason text not null default '' check (length(reason) <= 80),
  comment text not null default '' check (length(comment) <= 1000),
  user_id uuid references public."user"(id) on delete set null,
  -- SHA-256 of a daily visitor key; never a raw address.
  voter_key text not null check (voter_key ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (article_id, voter_key)
);
create index if not exists support_kb_feedback_article on private.support_kb_feedback(article_id, updated_at desc);

-- ── Search analytics: volume, terms and no-result queries ────────────────────
create table if not exists private.support_kb_searches (
  id bigint generated always as identity primary key,
  query text not null check (length(query) between 1 and 120),
  normalized text not null check (length(normalized) between 1 and 120),
  results integer not null default 0 check (results >= 0),
  category_slug text not null default '' check (length(category_slug) <= 80),
  clicked_article uuid references private.support_kb_articles(id) on delete set null,
  user_id uuid references public."user"(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists support_kb_searches_recent on private.support_kb_searches(created_at desc);
create index if not exists support_kb_searches_term on private.support_kb_searches(normalized, created_at desc);
create index if not exists support_kb_searches_empty
  on private.support_kb_searches(created_at desc) where results = 0;

-- ── Human-readable ticket numbers and request source ────────────────────────
create sequence if not exists private.support_ticket_number_seq as bigint start with 100001;

alter table private.support_tickets add column if not exists ticket_number text;
alter table private.support_tickets add column if not exists source text not null default 'app'
  check (source in ('app','help_center','visitor_chat','email','staff'));

update private.support_tickets
   set ticket_number = 'ZV-' || nextval('private.support_ticket_number_seq')
 where ticket_number is null;

alter table private.support_tickets
  alter column ticket_number set default ('ZV-' || nextval('private.support_ticket_number_seq'));
alter table private.support_tickets alter column ticket_number set not null;

create unique index if not exists support_tickets_number on private.support_tickets(ticket_number);
alter table private.support_tickets drop constraint if exists support_tickets_number_format;
alter table private.support_tickets add constraint support_tickets_number_format
  check (ticket_number ~ '^ZV-[0-9]{6,}$');

-- ── Operations Director: drafts for human review, never auto-sent ────────────
create table if not exists private.support_director_drafts (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references private.support_tickets(id) on delete cascade,
  kind text not null default 'reply' check (kind in ('reply','summary','kb_suggestion')),
  body text not null check (length(body) between 1 and 8000),
  model text not null default '' check (length(model) <= 120),
  ai boolean not null default false,
  status text not null default 'draft' check (status in ('draft','approved','discarded','sent')),
  sources jsonb not null default '[]'::jsonb,
  created_by uuid references public."user"(id) on delete set null,
  reviewed_by uuid references public."user"(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists support_director_drafts_ticket
  on private.support_director_drafts(ticket_id, created_at desc);
create index if not exists support_director_drafts_pending
  on private.support_director_drafts(created_at desc) where status = 'draft';

-- ── Technology Director escalations raised by the Operations Director ───────
create table if not exists private.support_tech_escalations (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references private.support_tickets(id) on delete cascade,
  created_by uuid references public."user"(id) on delete set null,
  summary text not null check (length(summary) between 5 and 2000),
  details jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open','acknowledged','resolved')),
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  resolved_at timestamptz
);
-- One open technical escalation per ticket keeps the hand-off unambiguous.
create unique index if not exists support_tech_escalations_open
  on private.support_tech_escalations(ticket_id) where status <> 'resolved';

alter table private.support_kb_view_daily enable row level security;
alter table private.support_kb_feedback enable row level security;
alter table private.support_kb_searches enable row level security;
alter table private.support_director_drafts enable row level security;
alter table private.support_tech_escalations enable row level security;

revoke all on private.support_kb_view_daily, private.support_kb_feedback, private.support_kb_searches,
  private.support_director_drafts, private.support_tech_escalations
  from public, anon, authenticated;
revoke all on sequence private.support_ticket_number_seq from public, anon, authenticated;

-- ── Seed content (generated from src/lib/help/content.mjs) ────────────────
-- Uploaded article images. Bytes live here; the public media route only serves
-- an id that a published article body actually references.
create table if not exists private.support_kb_media (
  id uuid primary key default gen_random_uuid(),
  content_type text not null check (content_type in ('image/jpeg','image/png','image/webp')),
  filename text not null,
  alt text not null default '',
  data bytea not null,
  created_by uuid references public."user"(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table private.support_kb_media enable row level security;
revoke all on private.support_kb_media from public, anon, authenticated;

-- Categories are upserted by slug so renames keep their articles attached.
insert into private.support_kb_categories(name,slug,description,icon,sort_order,audience) values
  ('Getting Started','getting-started','Set up your workspace, publish a booking link and learn the essentials.','spark',10,'customer'),
  ('Account & Profile','account-profile','Your profile, sign-in, security and account preferences.','contact',20,'customer'),
  ('Scheduling & Availability','scheduling-availability','Working hours, date exceptions, booking rules and time zones.','calendar',30,'customer'),
  ('Booking Pages','booking-pages','Create, design and share the page clients use to book you.','link',40,'customer'),
  ('Smart Cards & Digital Profiles','smart-cards','Your digital business card, QR sharing and wallet passes.','card',50,'customer'),
  ('Contacts & CRM','contacts-crm','Client records, timelines, notes and history in one place.','users',60,'customer'),
  ('Notifications & Messaging','notifications-messaging','Confirmations, reminders, inbox messages and push alerts.','message',70,'customer'),
  ('Billing & Subscriptions','billing-subscriptions','Plans, invoices, payment methods, seats and allowances.','briefcase',80,'customer'),
  ('Teams & Collaboration','teams-collaboration','Invite teammates, set roles and share workspace access.','team',90,'customer'),
  ('Integrations','integrations','Calendars, NFC Studio, marketplace fulfillment and analytics.','plug',100,'customer'),
  ('Privacy & Security','privacy-security','How your data is protected, who can see it and what to do if something looks wrong.','shield',110,'customer'),
  ('Troubleshooting','troubleshooting','Fast checks for links, calendars, email delivery and payments.','monitor',120,'customer')
on conflict (slug) do update set name=excluded.name, description=excluded.description, icon=excluded.icon, sort_order=excluded.sort_order, audience=excluded.audience, updated_at=now();

insert into private.support_kb_articles
  (slug,category_id,title,description,keywords,body,audience,featured,kind,sort_order,updated_at,status,published,published_at)
select
  v.slug,v.category_id,v.title,v.description,v.keywords,v.body,v.audience,v.featured,v.kind,v.sort_order,v.updated_at::timestamptz,
  'published',true,now()
from (values
  ('welcome-to-zenvio',(select id from private.support_kb_categories where slug='getting-started'),
    'Welcome to Zenvio','A short tour of the workspace: appointments, booking links, clients, documents and billing.',ARRAY['tour','overview','start','workspace','basics','getting started']::text[],
    'Zenvio is one workspace for your schedule, your clients and the work around them. This tour shows where everything lives.

## The five places you will use most

1. **Today** — your calendar, upcoming appointments and anything waiting on you.
2. **Booking links** — the public pages clients use to book time with you.
3. **Clients** — every person who has booked, messaged or signed a document, with a timeline.
4. **Documents** — templates and signature requests, with their delivery status.
5. **Plan & billing** — your plan, invoices, seats, add-ons and usage allowances.

## A sensible first session

1. Confirm your name, photo and time zone in profile settings.
2. Set your weekly hours, then add any date exceptions.
3. Create one booking link and test it yourself before sharing it.
4. Connect Google or Microsoft so booked time appears on your calendar.
5. Open your client portal and Smart Card so clients can reach you in one tap.

:::note
Your booking page uses your own scheduling rules. If a client sees a time you did not expect, check your time zone and date exceptions first.
:::

## Where to get help

Search this Help Center first — most questions are answered in a short article. If you cannot find an answer, open **Contact support** and we will reply in your Zenvio support inbox.','customer',true,'article',
    0,'2026-11-18T12:00:00Z'::timestamptz),
  ('set-up-your-workspace',(select id from private.support_kb_categories where slug='getting-started'),
    'Set up your workspace in ten minutes','The shortest path from a new account to a booking link you can share.',ARRAY['setup','onboarding','new account','profile','time zone','checklist']::text[],
    'New accounts work well with a short, ordered setup. Do these six things once and most of the product falls into place.

## 1. Confirm your identity details

Open **Settings → Profile**. Add the name clients should see, a photo, your business name and your time zone. The time zone controls how appointment times are displayed to you; clients always see times in their own zone.

## 2. Set working hours

Open **Availability**. Use a preset for weekdays, or add separate morning and afternoon ranges. Hours repeat weekly.

## 3. Add exceptions before you need them

In **Availability → Date exceptions**, close a holiday or offer different hours on one date. Exceptions always take priority over weekly hours.

## 4. Create your first booking link

Choose a service or event type, set its duration and buffers, then publish. Copy the link and open it in a private browsing window to test the client experience.

## 5. Connect a calendar

In **Settings → Calendar connections**, connect Google or Microsoft and choose the calendar that should receive bookings. Keep at least one calendar connected so double-booking is visible.

## 6. Turn on notifications

Confirm which address receives booking confirmations and reminders, and enable push notifications if you want alerts on your phone.

:::warning
Never share your password or a signing link in a support message. Zenvio staff will never ask for them.
:::','customer',false,'article',
    0,'2026-11-20T12:00:00Z'::timestamptz),
  ('your-first-week-with-zenvio',(select id from private.support_kb_categories where slug='getting-started'),
    'Your first week with Zenvio','A realistic checklist for the first seven days, from one link to a repeatable client flow.',ARRAY['checklist','first week','launch','habit','routine']::text[],
    'You do not need every feature on day one. This checklist builds a working routine in a week.

## Day 1 — Publish one link

Create a single booking link for your most common service. Send it to one person and book a real appointment.

## Day 2 — Watch the client side

Book yourself through the public page. Check the confirmation email, the time zone, the calendar event and the management link.

## Day 3 — Build the client record

Open the new client in **Clients**. Add a note about what they need so the next conversation starts with context.

## Day 4 — Add reminders

Review **Notifications** and confirm reminders are on for the channels you actually check.

## Day 5 — Share your Smart Card

Publish your digital profile and share the QR code in person. It replaces typing your details into someone''s phone.

## Day 6 — Create a document

Turn your standard agreement into a template and send one signature request. Watch the status move to signed.

## Day 7 — Review and tidy

Look at **Analytics** for visits and bookings, archive event types you do not offer, and check **Plan & billing** for your allowances.

:::note
If a step does not match what you see, your workspace may not have that capability enabled yet. Contact support and we will confirm what is available on your account.
:::','customer',false,'article',
    0,'2026-11-14T12:00:00Z'::timestamptz),
  ('update-your-profile-and-time-zone',(select id from private.support_kb_categories where slug='account-profile'),
    'Update your profile, photo and time zone','How profile details and time zone flow into booking pages, emails and appointments.',ARRAY['profile','photo','name','timezone','time zone','business name']::text[],
    'Your profile is the identity clients see on booking pages, confirmations and Smart Cards.

## Edit your details

1. Open **Settings → Profile**.
2. Update your display name, business name, photo, phone and website.
3. Choose your time zone from the list.
4. Save.

## What the time zone affects

- The times you see in your calendar and appointment lists.
- How your weekly availability is interpreted.
- Reminder timing for your own notifications.

Clients booking with you see slot times converted to **their** browser time zone. If a client says a time looked wrong, compare their quoted zone with yours before changing anything.

## Keep the photo small

Upload a square image. Large files are rejected rather than silently downscaled. A headshot or logo between 200 and 1000 pixels per side works well.

:::tip
Change your display name here, not in your email client. Booking confirmations read from this profile.
:::','customer',false,'article',
    0,'2026-11-16T12:00:00Z'::timestamptz),
  ('change-your-password',(select id from private.support_kb_categories where slug='account-profile'),
    'Change your password','Update your password while signed in, and what happens to other sessions.',ARRAY['password','change password','security','sign in','credentials']::text[],
    '## Change it from settings

1. Open **Settings → Security**.
2. Enter your current password, then your new password twice.
3. Save. You stay signed in on this device.

Use a long, unique password. Zenvio requires at least 12 characters. A password manager is the easiest way to keep it unique.

## If you are signed out

Use **Forgot password** on the sign-in screen. We email a reset link to the address on your account. The link expires, so open it promptly.

## If you think someone else has access

1. Change your password.
2. Review active sessions in **Settings → Security** and sign out anything you do not recognise.
3. Contact support with the approximate time you noticed the problem. Do not send your password.

:::warning
Zenvio staff will never ask for your password, a one-time code or a password-reset link.
:::','customer',false,'article',
    0,'2026-10-29T12:00:00Z'::timestamptz),
  ('sign-in-security-and-sessions',(select id from private.support_kb_categories where slug='account-profile'),
    'Sign-in security and active sessions','Understand sessions, sign out other devices, and keep your account to yourself.',ARRAY['sessions','sign out','devices','security','two factor','login']::text[],
    'Every browser you sign in with holds a session. Reviewing sessions is the quickest way to spot access you did not expect.

## Review sessions

Open **Settings → Security → Active sessions**. Each row shows the device, approximate location and when it was last used. Sign out anything unfamiliar.

## Good habits

- Sign out on shared or borrowed computers.
- Keep your email account secure — password resets arrive there.
- Use a password manager instead of reusing passwords.
- Do not forward signing links or management links; they act as access keys.

## After signing out everywhere

You will need to sign in again on each device. Bookings, documents and client records are unaffected.

:::note
If a session keeps reappearing after you sign out, change your password and contact support. Include the device and time you saw — never your password.
:::','customer',false,'article',
    0,'2026-11-03T12:00:00Z'::timestamptz),
  ('close-or-export-your-account',(select id from private.support_kb_categories where slug='account-profile'),
    'Export your data or close your account','Download a copy of your records, and what closing an account does to bookings and documents.',ARRAY['export','download','delete account','close account','data','gdpr']::text[],
    '## Export your data

Open **Settings → Your data** and choose export. Zenvio prepares a copy of your profile, clients, appointments and related records, and tells you if anything blocks the export (for example an unfinished document or an active team role).

## Before you close an account

- Cancel or complete any signature requests you have sent.
- Tell clients who have upcoming appointments; closing an account does not notify them for you.
- Download invoices you need for your records.
- If you own a team, transfer or remove members first.

## Closing the account

A closure request is handled through support so we can confirm ownership and explain what is retained for legal and accounting reasons. Open **Contact support** from this Help Center, or email us from the address on the account.

:::warning
Account closure cannot be undone. Reopening later means creating a new workspace, and old booking links will not resolve.
:::','customer',false,'article',
    0,'2026-11-08T12:00:00Z'::timestamptz),
  ('set-your-weekly-hours',(select id from private.support_kb_categories where slug='scheduling-availability'),
    'Set your weekly working hours','Configure repeating hours, breaks and multiple ranges per day.',ARRAY['hours','availability','working hours','break','schedule','weekly']::text[],
    'Weekly hours are the base layer of your availability. They repeat every week until you add an exception.

## Edit the week

1. Open **Availability → Weekly hours**.
2. Turn a day on or off.
3. Add one or more time ranges. Two ranges create a break in the middle of the day.
4. Use **Copy to weekdays** to repeat a day''s ranges across Monday to Friday.
5. Save availability.

## Presets

The preset menu fills a common pattern: weekdays 9 to 5, weekdays with a lunch break, or every day 9 to 5. Presets overwrite the draft, so apply one before fine-tuning.

## How hours interact with booking links

Booking links only offer times inside your weekly hours, minus anything blocked by an appointment, an exception, minimum notice or your booking window.

:::note
Hours use the time zone in your profile. Changing the time zone reinterprets your saved hours, so review the week after a time-zone change.
:::','customer',false,'article',
    0,'2026-11-22T12:00:00Z'::timestamptz),
  ('add-date-exceptions',(select id from private.support_kb_categories where slug='scheduling-availability'),
    'Close a date or offer different hours','Use date exceptions for holidays, travel days and one-off schedules.',ARRAY['exception','holiday','day off','closed','override','date']::text[],
    'Date exceptions override your weekly hours for a single date.

## Add an exception

1. Open **Availability → Date exceptions**.
2. Pick the date.
3. Choose **Unavailable all day**, or enter one or more custom ranges.
4. Save the exception.

## What clients see

On a closed date, no slots are offered. On a date with custom hours, only times inside those ranges appear. Existing appointments are **not** cancelled automatically — move or cancel them yourself.

## Remove an exception

Open the exception list and remove the date. Weekly hours apply again immediately.

:::tip
Add holiday closures a month ahead. It is easier than moving appointments later.
:::','customer',false,'article',
    0,'2026-11-10T12:00:00Z'::timestamptz),
  ('booking-rules-notice-window-and-intervals',(select id from private.support_kb_categories where slug='scheduling-availability'),
    'Booking rules: notice, window and start intervals','Control how soon and how far ahead clients can book, and how start times are spaced.',ARRAY['notice','minimum notice','booking window','interval','buffer','rules','last minute']::text[],
    'Booking rules decide which open slots become bookable.

## Minimum notice

The shortest gap between now and the next bookable time. Use it to avoid last-minute surprises or to allow preparation time. Set it to **No minimum notice** if you accept immediate bookings.

## Booking window

How many days ahead your calendar opens. A 30-day window means a client can book up to 30 days out, but not further.

## Start-time intervals

How slot start times are spaced: every 5, 10, 15, 20, 30 or 60 minutes. A 30-minute interval with 60-minute meetings offers 9:00, 9:30, 10:00 and so on; a 60-minute interval offers 9:00, 10:00, 11:00.

## Buffers and duration

Meeting length and buffers belong to each booking link, not to availability. Two links can share your hours and still offer different lengths.

:::note
If a client reports missing slots, compare all three rules plus exceptions. The tightest rule wins.
:::','customer',false,'article',
    0,'2026-11-24T12:00:00Z'::timestamptz),
  ('time-zone-behaviour',(select id from private.support_kb_categories where slug='scheduling-availability'),
    'How time zones work for you and your clients','Who sees which time zone, and how to avoid the classic off-by-one-hour booking.',ARRAY['timezone','time zone','utc','dst','daylight saving','clock','gmt']::text[],
    'Zenvio stores appointments as instants, then displays them in the viewer''s time zone.

## Your view

Your profile time zone controls your calendar, availability grid and appointment lists. Weekly hours are wall-clock hours in that zone.

## The client''s view

A client sees slot times in their own browser time zone. A 2:00 PM slot for you can read 11:00 AM for a client on the other coast — both are the same moment.

## Daylight saving

Time zones with daylight saving change twice a year. Availability is interpreted in local wall-clock time, so a 9:00 AM start stays 9:00 AM after the change. Appointments already booked keep their instant and may shift by an hour in the other zone''s local time.

## Avoiding confusion

- Confirm the client''s city when a time looks odd.
- Include a time-zone label in your booking page description if you serve several regions.
- Re-check date exceptions after a daylight-saving change.

:::warning
Changing your profile time zone reinterprets saved weekly hours. Review the week immediately after any change.
:::','customer',false,'article',
    0,'2026-11-05T12:00:00Z'::timestamptz),
  ('create-a-booking-page',(select id from private.support_kb_categories where slug='booking-pages'),
    'Create and publish a booking page','Turn a service into a shareable link with duration, price and availability.',ARRAY['booking link','event type','create','publish','service','page','url']::text[],
    'A booking page is a public link that offers your available times for one service.

## Create it

1. Open **Booking links** and choose to add a link.
2. Name the service. This title appears to clients.
3. Set the duration and any buffer before or after.
4. Choose whether the service is in person, by phone or online, and add a location or meeting details.
5. Optionally add a price or payment request.
6. Publish.

## Test it before sharing

Open the link in a private window. Book a slot, then check:

- the confirmation email arrived,
- the appointment appears on your calendar,
- the management link opens and offers reschedule and cancel,
- the time zone shown to the client is correct.

## Share it

Use the copy button on the booking link row. The same link can go in an email signature, a website button, a QR code or a social profile.

:::note
If the link shows no available times, the cause is usually availability, minimum notice or a booking window narrower than you expect.
:::','customer',true,'article',
    0,'2026-11-26T12:00:00Z'::timestamptz),
  ('customize-your-booking-page-design',(select id from private.support_kb_categories where slug='booking-pages'),
    'Customize your booking page design','Brand colours, layout and profile details on the public booking experience.',ARRAY['design','branding','colours','colors','logo','layout','theme']::text[],
    'Booking pages can carry your brand without custom code.

## What you can change

- Cover and profile imagery.
- Brand colour and accent treatment.
- The introduction text clients read before choosing a time.
- Which contact details and links appear.
- Whether the page shows a service list or a single service.

## What to keep readable

Contrast matters more than novelty. Choose a brand colour that keeps text legible on the page background, and preview the page on a phone before publishing.

## Design tips that hold up

1. Say what the meeting is for in one sentence.
2. Put preparation instructions before the time picker.
3. Keep one primary action per page.
4. Avoid jargon in service names.

:::tip
If a client cannot read your page, they will not book. Test your page in both light and dark system themes.
:::','customer',false,'article',
    0,'2026-11-12T12:00:00Z'::timestamptz),
  ('reschedule-or-cancel-an-appointment',(select id from private.support_kb_categories where slug='booking-pages'),
    'Reschedule or cancel an appointment','What clients can do from the management link, and what happens to the calendar.',ARRAY['reschedule','cancel','cancellation','management link','change appointment','move']::text[],
    'Every confirmed appointment includes a private management link.

## As a client

1. Open the management link in your confirmation email.
2. Choose **Reschedule** to see other available times, or **Cancel** to release the slot.
3. Confirm the change.

Keep the link private. Anyone with it can change the appointment.

## As the business

Open the appointment from your calendar. You can move or cancel it, add notes, and see its history. Clients are notified when you change an appointment, depending on your notification settings.

## After a change

- The calendar event updates automatically.
- The old slot becomes bookable again.
- Reminders follow the new time.
- If the appointment was paid, check the payment status before refunding anything.

:::warning
If the management link says it is no longer valid, the appointment may have been moved, cancelled or completed. Contact the business that sent it — support cannot reopen someone else''s management link.
:::','customer',true,'article',
    0,'2026-11-27T12:00:00Z'::timestamptz),
  ('collect-intake-answers',(select id from private.support_kb_categories where slug='booking-pages'),
    'Collect answers and details before a booking','Use intake questions to get the information you need before the meeting.',ARRAY['intake','questions','form','details','requirements','custom fields']::text[],
    'Intake questions appear in the booking flow and are saved with the appointment.

## Add questions

1. Open the booking link editor.
2. Add or edit its intake questions.
3. Choose the type: short text, long text, single choice or checkbox.
4. Mark essential questions as required.
5. Save and test the page.

## Keep the form short

Ask only what changes how you prepare. Four well-chosen questions are usually better than twelve. Long forms reduce completed bookings.

## Where answers appear

Answers appear with the appointment and on the client record, so you can read them before the meeting. They are visible to your team members with access to that workspace.

:::note
Do not ask for passwords, full card numbers or government identifiers in intake questions. You do not need them to prepare for a meeting.
:::','customer',false,'article',
    0,'2026-11-07T12:00:00Z'::timestamptz),
  ('create-your-smart-card',(select id from private.support_kb_categories where slug='smart-cards'),
    'Create your Smart Card','Build a digital profile that replaces typing your details into someone''s phone.',ARRAY['smart card','digital profile','nfc','contact card','profile','share']::text[],
    'A Smart Card is a permanent page with your contact details, links and actions.

## Build it

1. Open **Smart Cards**.
2. Add your name, role, business and photo.
3. Choose the contact actions to show: call, email, website, booking link, social profiles.
4. Select a design.
5. Publish.

Every change updates the same link, so printed QR codes and shared links never go stale.

## What a visitor can do

Open the card, tap an action, and save your details to their contacts. Booking and payment links open directly.

## Before you share

- Check the phone number and email.
- Open the card on a phone, not just on a desktop.
- Confirm which details are visible.

:::tip
Keep one card. Separate cards per event multiply maintenance and break printed codes.
:::','customer',true,'article',
    0,'2026-11-21T12:00:00Z'::timestamptz),
  ('share-a-smart-card-with-a-qr-code',(select id from private.support_kb_categories where slug='smart-cards'),
    'Share a Smart Card with a QR code','Download your code, print it, and check it still resolves after edits.',ARRAY['qr','qr code','print','scan','share','download']::text[],
    'Your Smart Card has a permanent link and a QR code that points to it.

## Get the code

Open **Smart Cards → Share** and download the QR image. Use the high-resolution version for print. For presentations, use the link instead of a screenshot of the code.

## Test before printing

1. Scan the code with a phone camera.
2. Confirm the card opens and the actions work.
3. Print a single copy, scan it again, then print the batch.

## Keep codes working

Because the QR code points at your permanent card link, editing the card does not break the code. Deleting the card does. If you stop using a card, replace it rather than deleting it.

:::note
If a scan opens nothing, check that the code was not cropped and that the printed contrast is strong. Very small prints and low-contrast stock fail more often than phones do.
:::','customer',false,'article',
    0,'2026-11-15T12:00:00Z'::timestamptz),
  ('smart-card-wallet-passes',(select id from private.support_kb_categories where slug='smart-cards'),
    'Smart Card wallet passes','What a wallet pass adds, and how activation status is shown.',ARRAY['wallet','apple wallet','google wallet','pass','nfc','activation']::text[],
    'Wallet passes put your card on a phone''s lock screen or in its wallet app.

## Check availability first

Open **Smart Cards → Wallet & sharing**. Each wallet option shows its activation status. When an option is not activated for your workspace, the page says so instead of offering a button that cannot work.

## Add a pass

1. Choose a wallet option that shows as available.
2. Confirm the details the pass will display.
3. Add it to your phone and open it.
4. Share the pass link with clients if that option supports it.

## Keep the pass current

Passes read from your Smart Card. Update the card, then refresh the pass on your phone. If a pass shows old details, remove it and add it again.

:::note
Wallet availability depends on the platform configuration and your device. Contact support if an option you expected is missing.
:::','customer',false,'article',
    0,'2026-11-11T12:00:00Z'::timestamptz),
  ('edit-smart-card-visibility',(select id from private.support_kb_categories where slug='smart-cards'),
    'Choose what your Smart Card shows','Control visible contact details and keep personal information off a public page.',ARRAY['visibility','privacy','hide','phone','email','public']::text[],
    'Your Smart Card is public by design, so decide deliberately what appears on it.

## Review each field

Open **Smart Cards → Edit**. Every contact action can be shown or hidden. If a field is only for existing clients, hide it and share it another way.

## Sensible defaults

- Show a business email and business phone.
- Hide a personal mobile number unless you want calls.
- Show your booking link; it is the action most visitors want.
- Avoid home addresses on a public card.

## After a change

Changes publish to the same link immediately. If you printed the card''s details on a QR sheet, the code still works — the contents behind it simply changed.

:::warning
Anything on a public card can be copied. Never put identity numbers, passwords or private client information on it.
:::','customer',false,'article',
    0,'2026-11-06T12:00:00Z'::timestamptz),
  ('add-and-organize-contacts',(select id from private.support_kb_categories where slug='contacts-crm'),
    'Add and organize contacts','Create client records, add notes and keep contact details current.',ARRAY['contacts','clients','crm','add client','record','notes']::text[],
    'Every booking creates or updates a contact. You can also add people yourself.

## Add a contact

1. Open **Clients**.
2. Choose to add a client.
3. Enter at least a name and one contact method.
4. Save.

## Organize

- Use search to find a person by name, email or phone.
- Add notes that will help next time: preferences, context, reminders.
- Open a contact to see their timeline: appointments, messages, documents and payments.

## Keep records tidy

Merge obvious duplicates rather than creating a third record. If the same person booked with two addresses, update the older record with the current one.

:::note
Contacts are workspace data. Only people with access to your workspace, and authorised Zenvio support staff, can see them.
:::','customer',false,'article',
    0,'2026-11-19T12:00:00Z'::timestamptz),
  ('contact-timeline-and-notes',(select id from private.support_kb_categories where slug='contacts-crm'),
    'Read a client''s timeline and notes','See bookings, messages, documents and payments in one place before you reply.',ARRAY['timeline','history','notes','activity','context','client record']::text[],
    'The contact timeline answers "what happened with this person?" without switching tools.

## What the timeline includes

- Appointments, including cancelled and completed ones.
- Messages exchanged through Zenvio.
- Documents sent and signed.
- Payment requests and invoices.
- Notes you or a teammate added.

## Use notes well

Write notes for the next conversation, not for the archive. "Prefers mornings, allergic to fragrance, invoices through her assistant" is useful; a transcript is not.

## Before you reply

Open the client, skim the last few items, then answer. Context prevents most repeat questions.

:::warning
Notes are internal. Clients cannot see them, so never store information there that the client must act on without telling them directly.
:::','customer',false,'article',
    0,'2026-11-09T12:00:00Z'::timestamptz),
  ('export-contacts',(select id from private.support_kb_categories where slug='contacts-crm'),
    'Export your clients','Download your client list as a CSV for a backup, a mail merge or another tool.',ARRAY['export','csv','download','backup','contacts']::text[],
    'Client Center can download your client list as a CSV file.

## Export the list

1. Open **Clients** in your workspace.
2. Choose **Export CSV**.
3. Open the downloaded `zenvio-clients.csv` file in a spreadsheet.

The export always contains every client in the workspace, not just the page or search you are viewing.

## What the file contains

One row per client with name, email, company, notes, the date the client was added and the number of confirmed appointments.

## Handle it carefully

Notes are internal and the file includes them, so store the export somewhere your team controls and delete it when the backup or mail merge is finished. Spreadsheet apps can also treat a value such as `=name` as a formula; Zenvio prefixes those cells so they open as text.

:::note
Importing a CSV is not available yet. New clients are created when someone books you, when you add them in Clients, or through an integration that supports contact sync.
:::','customer',false,'article',
    0,'2026-12-06T12:00:00Z'::timestamptz),
  ('client-portal-access',(select id from private.support_kb_categories where slug='contacts-crm'),
    'Give a client portal access','What the client portal shows, and how access differs from a management link.',ARRAY['portal','client portal','access','login','client account']::text[],
    'The client portal gives clients a signed-in place to see their own appointments, documents and payments.

## How access works

A client reaches the portal through the link you share or from a confirmation email. Access is scoped to that client''s own records; it does not expose other clients or your internal notes.

## What clients can do there

- View upcoming and past appointments.
- Open documents waiting for their signature.
- See payment requests and receipts.
- Update their own contact details.

## What they cannot see

Your notes, internal messages, other clients, billing details of your business, or any support conversation you have with us.

:::note
If a client cannot open the portal, resend the link rather than sharing yours. Your session is your access.
:::','customer',false,'article',
    0,'2026-10-31T12:00:00Z'::timestamptz),
  ('email-notifications-and-reminders',(select id from private.support_kb_categories where slug='notifications-messaging'),
    'Booking confirmations and reminders','Which emails Zenvio sends, when they go out, and how to check delivery.',ARRAY['email','confirmation','reminder','notification','booking email']::text[],
    'Zenvio sends transactional email for bookings, replies, documents and billing events.

## Typical sequence

1. **Confirmation** — sent when a booking is made, with the time and management link.
2. **Reminder** — sent before the appointment when reminders are enabled.
3. **Change notice** — sent when an appointment is moved or cancelled.
4. **Follow-up** — sent after the appointment if you have that step configured.

## Timing

Reminders use the appointment time and the lead time you configured. They respect the recipient''s time zone for display, while the schedule itself is stored as an instant.

## If an email is missing

1. Ask the recipient to check spam and any quarantine digest.
2. Confirm the address on the appointment is correct.
3. Check that notifications are enabled for that workflow.
4. Send the management link directly if the appointment is imminent.

:::warning
Never ask a client to forward a signing or management link to support. Those links grant access; we do not need them.
:::','customer',false,'article',
    0,'2026-11-25T12:00:00Z'::timestamptz),
  ('manage-notification-preferences',(select id from private.support_kb_categories where slug='notifications-messaging'),
    'Manage your notification preferences','Choose which alerts you receive in the app, by email and by push.',ARRAY['preferences','alerts','push','email settings','mute','notifications']::text[],
    'You control which events reach you and through which channel.

## Where to change them

Open **Settings → Notifications**. Each event type has its own switches for in-app, email and push where the channel is available.

## Recommended baseline

- New booking: all channels.
- Client message: in-app and push.
- Document signed: email.
- Product announcements: email only if you read them.

## Push notifications

Push requires permission from your browser or device. If the switch is on but nothing arrives, re-grant permission in the browser, then send a test.

## Quiet by design

Zenvio does not send marketing email to your clients through your account. Transactional messages are tied to their own bookings, documents and payments.

:::note
Turning off an alert does not stop the underlying event. The appointment still exists; you simply are not notified.
:::','customer',false,'article',
    0,'2026-11-13T12:00:00Z'::timestamptz),
  ('message-a-client',(select id from private.support_kb_categories where slug='notifications-messaging'),
    'Message a client from Zenvio','Use the inbox for follow-ups, with history kept on the client record.',ARRAY['message','inbox','chat','follow up','client message','email']::text[],
    'The inbox keeps client conversations next to the appointment they belong to.

## Send a message

1. Open **Inbox** or the client record.
2. Choose the conversation or start one.
3. Write the message and send.

Messages are delivered through the channel configured for that conversation, and the thread stays on the client timeline.

## Write messages that get answered

- Put the ask in the first sentence.
- Include the date, time and time zone for anything scheduling-related.
- Avoid attachments for sensitive material; use a document request instead.

## What stays internal

Notes you add on a client or appointment are internal. Messages sent through the inbox are visible to the client.

:::warning
Do not send passwords, full card numbers or signing links in a message. Use the document flow instead.
:::','customer',false,'article',
    0,'2026-11-17T12:00:00Z'::timestamptz),
  ('push-notifications',(select id from private.support_kb_categories where slug='notifications-messaging'),
    'Get push notifications on your phone','Enable device alerts so new bookings and replies reach you quickly.',ARRAY['push','phone','notification','device','browser permission']::text[],
    'Push notifications are optional and controlled per device.

## Enable them

1. Open **Settings → Notifications**.
2. Turn on push for the events you care about.
3. Grant the browser or device permission when asked.
4. Send a test notification.

## If nothing arrives

- Check the system notification settings for the browser or the installed app.
- Confirm the device is not in a focus mode that hides notifications.
- Re-enable permission, then reload Zenvio.
- Some browsers only deliver push while the browser is running.

## Turn them off

Switch push off for that device, or revoke permission at the system level. In-app and email alerts are separate switches.

:::note
Push is a convenience, not a guarantee. Time-critical work should still be visible in your calendar.
:::','customer',false,'article',
    0,'2026-11-04T12:00:00Z'::timestamptz),
  ('plans-and-whats-included',(select id from private.support_kb_categories where slug='billing-subscriptions'),
    'Plans and what is included','Compare Zenvio plans, seats and allowances without guessing at numbers.',ARRAY['plan','pricing','starter','professional','business','included','seats']::text[],
    'Zenvio plans differ in seats, allowances and the features available to your workspace.

## Where the current details live

Open **Pricing** for the current published plans, or **Plan & billing** in your workspace for what your account actually has. This article deliberately does not repeat prices or limits, because they can change and your billing page is authoritative.

## What plans generally control

- The number of included team members and the cost of additional seats.
- Allowances such as documents, storage, AI credits or video minutes.
- Access to team roles, growth tools and advanced portal features.

## Checking your own plan

**Plan & billing → Overview** shows your current plan, renewal date and usage. **Allowances** shows each metered feature and how much is left.

## Changing plans

Plan changes are handled from **Plan & billing**. Some changes take effect immediately with a prorated charge, others at the next renewal; the page tells you which before you confirm.

:::note
If your billing page and the public pricing page disagree, trust your billing page and contact support. We will reconcile it.
:::','customer',true,'article',
    0,'2026-11-28T12:00:00Z'::timestamptz),
  ('view-invoices-and-receipts',(select id from private.support_kb_categories where slug='billing-subscriptions'),
    'View and download invoices','Find receipts for accounting, and what to do when an invoice is missing.',ARRAY['invoice','receipt','download','billing history','vat','tax']::text[],
    '## Find an invoice

1. Open **Plan & billing → Invoices**.
2. Choose the period.
3. Download the invoice or receipt.

Invoices list the plan, seats, add-ons and any usage charges for that period.

## Missing an invoice

- Confirm the charge belongs to this workspace rather than a teammate''s personal account.
- Check the billing email address — the invoice is sent there, and the list in the app is the record.
- Refresh after a payment settles; a pending payment may not have an invoice yet.

## Accounting details

Keep your business name, address and tax identifier current in **Plan & billing → Billing details**. Changes apply to future invoices; historical invoices are not rewritten.

:::note
If a charge looks wrong, contact support with the invoice number and date. Do not send card numbers.
:::','customer',false,'article',
    0,'2026-11-23T12:00:00Z'::timestamptz),
  ('update-payment-method',(select id from private.support_kb_categories where slug='billing-subscriptions'),
    'Update your payment method','Change the card used for your subscription and understand failed payments.',ARRAY['payment method','card','update card','failed payment','declined','billing']::text[],
    'Card details are handled by our payment processor; Zenvio never stores your full card number.

## Change the card

1. Open **Plan & billing → Payment method**.
2. Choose to update it.
3. Complete the processor''s secure form.
4. Confirm the new card shows as the default.

## If a payment fails

A failed payment starts a short recovery window. Zenvio retries and emails the billing contact. Update the card promptly to avoid losing access to paid features.

## Who can change billing

Billing actions are limited to the workspace owner and members with billing permission. If the option is missing, you do not have that permission.

:::warning
Support will never ask you to read a card number over chat or email. Update it yourself in the billing page.
:::','customer',false,'article',
    0,'2026-11-01T12:00:00Z'::timestamptz),
  ('change-or-cancel-your-plan',(select id from private.support_kb_categories where slug='billing-subscriptions'),
    'Change or cancel your subscription','Upgrades, downgrades, cancellation timing and what happens to your data.',ARRAY['cancel','downgrade','upgrade','subscription','renewal','plan change']::text[],
    '## Change plan

1. Open **Plan & billing**.
2. Choose the plan you want.
3. Review the effective date and any prorated amount.
4. Confirm.

Upgrades usually apply immediately. Downgrades usually apply at the next renewal so you keep what you paid for. The page states which applies.

## Cancel

Open **Plan & billing → Cancel plan** and follow the steps. Cancellation stops the next renewal; access continues until the end of the paid period unless the page says otherwise.

## After cancelling

- Your workspace becomes read-only or limited according to the plan you move to.
- Booking links that depend on paid features stop offering those features.
- Your records are retained as described in the Privacy Policy; export anything you need first.

:::note
Cancelling is self-service. If the button is unavailable, your role does not include billing permission — ask the workspace owner.
:::','customer',false,'article',
    0,'2026-11-29T12:00:00Z'::timestamptz),
  ('extra-seats-and-add-ons',(select id from private.support_kb_categories where slug='billing-subscriptions'),
    'Extra seats, add-ons and allowances','How seats and metered add-ons appear on your bill.',ARRAY['seats','team members','add-ons','allowance','usage','overage','credits']::text[],
    '## Seats

Your plan includes a number of team members. Adding more members beyond that increases your seat count, and the per-seat price shown in **Plan & billing** applies. Removing a member frees the seat at the next billing change.

## Add-ons

Optional add-ons are purchased from **Plan & billing → Add-ons**. Each add-on lists what it unlocks and how it is billed.

## Allowances

Some features are metered, for example documents, storage, AI credits or video minutes. **Plan & billing → Allowances** shows the allowance, what you have used and when it resets.

When an allowance runs out, the related feature pauses or offers an upgrade; other parts of Zenvio keep working. Nothing is silently charged without a purchase you made.

:::note
Allowance numbers on this page are intentionally generic. Your billing page shows your actual plan and usage.
:::','customer',false,'article',
    0,'2026-11-30T12:00:00Z'::timestamptz),
  ('invite-team-members',(select id from private.support_kb_categories where slug='teams-collaboration'),
    'Invite team members','Add teammates to your workspace and choose what they can do.',ARRAY['invite','team','members','staff','collaborate','workspace']::text[],
    'Team members share the workspace''s clients, calendar and booking links according to their role.

## Invite someone

1. Open **Team**.
2. Choose to invite a member.
3. Enter their email and pick a role.
4. Send the invitation.

They receive an email and join after accepting. Pending invitations can be revoked.

## What invites do not do

An invitation does not create a booking link for that person, and it does not give them billing access unless the role includes it. Seats are counted when the invitation is accepted.

## Remove a member

Removing a member revokes access immediately. Their past activity stays in the workspace history so records remain complete.

:::warning
Only invite people you trust with client data. Roles limit actions, not visibility of the workspace''s clients.
:::','customer',false,'article',
    0,'2026-11-20T12:00:00Z'::timestamptz),
  ('roles-and-permissions',(select id from private.support_kb_categories where slug='teams-collaboration'),
    'Roles and permissions','What owners, admins and members can each do in a workspace.',ARRAY['roles','permissions','owner','admin','member','access','billing']::text[],
    'Roles decide which actions a teammate can take.

## Typical roles

- **Owner** — full control, including billing, plan changes and removing members.
- **Admin** — manages clients, bookings, documents and team members, but not billing unless granted.
- **Member** — works with clients, bookings and documents for their own work.

The exact list in your workspace is authoritative; open **Team** to see each member''s role.

## Sensible rules

1. Keep at least two owners so access does not depend on one person.
2. Grant billing only to people who need it.
3. Review roles when someone changes responsibilities.
4. Remove access on the day someone leaves.

## Permission problems

If a button is missing, your role likely does not include that action. Ask an owner rather than sharing credentials.

:::note
Roles are per workspace. Being an owner of one workspace does not grant access to another.
:::','customer',false,'article',
    0,'2026-11-18T12:00:00Z'::timestamptz),
  ('manage-seats',(select id from private.support_kb_categories where slug='teams-collaboration'),
    'Manage seats and member limits','Understand included members, extra seats and what happens when you remove someone.',ARRAY['seats','limit','members','billing','remove member']::text[],
    '## Included members

Your plan includes a set number of members. **Plan & billing** shows the number included and how many are in use.

## Adding beyond the included number

Inviting more members than your plan includes adds paid seats. The price per additional seat appears in **Plan & billing** before you confirm.

## Removing a member

Removing a member frees their seat. The change appears on your next billing statement; it does not retroactively reduce a charge already issued.

## Replacing someone

Remove the departing member first, then invite the replacement. Keeping both while you transition may temporarily add a seat.

:::note
Seat counts are based on accepted members. Pending invitations are visible in **Team** and can be revoked.
:::','customer',false,'article',
    0,'2026-11-12T12:00:00Z'::timestamptz),
  ('connect-google-calendar',(select id from private.support_kb_categories where slug='integrations'),
    'Connect Google Calendar','Sync bookings to Google, avoid double-booking and fix common connection errors.',ARRAY['google','calendar','sync','connect','oauth','availability','events']::text[],
    'Connecting a calendar lets Zenvio read your busy times and write new bookings.

## Connect

1. Open **Settings → Calendar connections**.
2. Choose Google.
3. Approve the requested access in the Google window.
4. Pick the calendar that should receive new bookings.
5. Save, then create a test appointment.

## What Zenvio reads and writes

- Reads busy times from the calendar you select so those slots are not offered.
- Writes a calendar event for each new booking, including the client and location.
- Updates the event when an appointment is moved or cancelled.

## If the connection stops working

Open the connection page and re-authorise. Access can expire after a password change, a revoked permission or a long period of inactivity. Existing appointments are unaffected.

:::note
Zenvio does not read the contents of unrelated calendar events beyond what is needed to determine busy times.
:::','customer',false,'article',
    0,'2026-11-26T12:00:00Z'::timestamptz),
  ('connect-microsoft-calendar',(select id from private.support_kb_categories where slug='integrations'),
    'Connect Microsoft 365 calendar','Connect Outlook calendar, choose a target calendar and resolve sync issues.',ARRAY['microsoft','outlook','365','calendar','sync','connect']::text[],
    'Microsoft 365 calendars work the same way as Google for availability and booking events.

## Connect

1. Open **Settings → Calendar connections**.
2. Choose Microsoft.
3. Sign in and approve access.
4. Select the calendar for new events.
5. Save and test with one appointment.

## Common problems

- **No busy times showing** — the selected calendar may be empty or the account may have multiple mailboxes; confirm the right one.
- **Events created in the wrong calendar** — change the target calendar in the connection settings.
- **Repeated disconnects** — organisational policy may require re-consent; an administrator on your Microsoft tenant may need to approve the app.

## Disconnecting

Disconnecting stops future syncing. Existing calendar events stay where they are. Delete them manually if you no longer want them.

:::note
If your organisation blocks third-party calendar apps, Zenvio cannot override that policy.
:::','customer',false,'article',
    0,'2026-11-21T12:00:00Z'::timestamptz),
  ('nfc-tags-and-studio',(select id from private.support_kb_categories where slug='integrations'),
    'NFC tags and NFC Studio','What NFC tags do, how programming works and which phones support them.',ARRAY['nfc','tag','tap','programming','studio','sticker','phone']::text[],
    'An NFC tag is a small chip that opens a link when a phone taps it. Zenvio tags point at your Smart Card or booking page.

## How programming works

NFC Studio writes a destination link to a tag. You can reuse the same destination for a batch, or give each tag its own. Programming requires a compatible phone and the browser''s NFC support.

## Check compatibility

Not every phone or browser can write tags, and iPhones and Androids differ. The studio checks capability before it offers to write, and says when the device cannot program tags.

## After programming

1. Lock or label the tag as appropriate for your workflow.
2. Test with a phone that did not program it.
3. Keep a record of which destination each batch uses.

:::warning
A tag is only as reliable as its destination. Test the link before sticking tags to expensive materials.
:::','customer',false,'article',
    0,'2026-11-15T12:00:00Z'::timestamptz),
  ('marketplace-orders-and-fulfillment',(select id from private.support_kb_categories where slug='integrations'),
    'Marketplace orders and fulfillment','Track orders, understand production status and what to do when something arrives damaged.',ARRAY['marketplace','order','fulfillment','shipping','print','damaged','tracking']::text[],
    'Marketplace orders are produced and shipped by fulfilment partners.

## Track an order

Open **Marketplace → Orders** to see each order''s status and tracking details when they become available. Statuses move from received to in production to shipped.

## Timelines

Production and delivery estimates come from the fulfilment partner. Shipping time is separate from production time, so add them before promising a date to a client.

## If something is wrong

1. Open the order and note the order number.
2. Photograph the packaging and the item if it arrived damaged.
3. Contact support with the order number and photos.

Do not send payment card details; the order record is enough.

:::note
Personalised items may not be returnable. The product page states the policy before checkout.
:::','customer',false,'article',
    0,'2026-11-17T12:00:00Z'::timestamptz),
  ('how-zenvio-protects-your-data',(select id from private.support_kb_categories where slug='privacy-security'),
    'How Zenvio protects your data','Access control, encryption in transit, private records and what we log.',ARRAY['security','privacy','data','encryption','access','protection']::text[],
    '## Access is scoped

Your workspace data is available to you, your team members according to their role, and authorised Zenvio staff for support and operations. Customer accounts cannot read another customer''s records.

## In transit and at rest

Traffic between your browser and Zenvio uses HTTPS. Passwords are stored as hashes, never as plain text. Card details are handled by the payment processor and are not stored by Zenvio.

## Support access

Support staff can see what is needed to answer your question: your account, your tickets and the context you share. Internal notes about your ticket are not shown to you, and your notes are not shown to other customers.

## Logging

Administrative actions are logged with the actor, action and time. Analytics are aggregated, not built from the contents of your messages.

Read the [Privacy Policy](/privacy) for the formal description of collection, use and retention.

:::note
No system is perfect. If you believe data has been exposed, contact support immediately and avoid sharing the details publicly.
:::','customer',false,'article',
    0,'2026-11-24T12:00:00Z'::timestamptz),
  ('what-support-can-see',(select id from private.support_kb_categories where slug='privacy-security'),
    'What Zenvio support can and cannot see','The boundary between helping you and protecting your account.',ARRAY['support access','privacy','internal notes','staff','account access']::text[],
    '## Support can see

- Your account details: name, email, plan and workspace status.
- The support conversations you have with us, including their history.
- Diagnostic information needed to reproduce a problem, such as the page you reported and error timing.
- Settings relevant to the issue, when you ask us to check them.

## Support cannot see

- Your password or one-time codes.
- Full card numbers; those live with the payment processor.
- Another customer''s data, unless it is part of a shared workplace where you both have access.
- The contents of your clients'' private documents beyond status and delivery metadata.

## Internal notes

Support keeps internal notes on tickets to work together. Those notes are never shown to customers. If you ask what happened on your ticket, we will summarise the resolution rather than expose internal discussion.

:::warning
We will never ask for your password or a signing link. If someone claiming to be Zenvio does, stop and report it.
:::','customer',false,'article',
    0,'2026-11-06T12:00:00Z'::timestamptz),
  ('report-a-security-issue',(select id from private.support_kb_categories where slug='privacy-security'),
    'Report a security issue','How to tell us about a vulnerability, suspicious message or account compromise.',ARRAY['security','report','vulnerability','phishing','compromise','incident']::text[],
    '## If your account may be compromised

1. Change your password from a device you trust.
2. Sign out other sessions in **Settings → Security**.
3. Contact support with the time you noticed and what changed. Do not include your password.

## If you received a suspicious message

Forward the message to support and then delete it. Do not click links or open attachments. Zenvio will never ask for a password, a card number or a signing link.

## If you found a vulnerability

Contact support with a short description, the affected page and reproduction steps. Please do not test against other customers'' data, run automated scans that degrade the service, or publish details before we have had a chance to fix the issue.

:::warning
Never post exploit details, customer data or access links publicly.
:::','customer',false,'article',
    0,'2026-11-02T12:00:00Z'::timestamptz),
  ('data-retention-and-deletion',(select id from private.support_kb_categories where slug='privacy-security'),
    'Data retention and deletion requests','How long records are kept and how to ask for deletion.',ARRAY['retention','delete','deletion','data request','privacy','gdpr','ccpa']::text[],
    '## What is retained

- Active workspace records stay while your account is open.
- Billing and tax records are kept for the period required by law.
- Security and administrative logs are kept for a limited period to investigate abuse.
- Support conversations are kept so future answers have context.

## Requesting deletion

Open **Contact support** and say what you want deleted. We confirm ownership, explain what must be retained and complete the request. Some records, such as invoices, cannot be deleted before their legal retention period ends.

## Client requests

If one of your clients asks you to delete their data, you can remove or export their contact record from your workspace. If you need help beyond that, contact support with the client''s consent — do not send their private documents.

Read the [Privacy Policy](/privacy) for the formal retention schedule.

:::note
Deleting a record does not recall an email already delivered. It also does not cancel an appointment someone still expects.
:::','customer',false,'article',
    0,'2026-10-30T12:00:00Z'::timestamptz),
  ('booking-link-not-working',(select id from private.support_kb_categories where slug='troubleshooting'),
    'My booking page shows no available times','Work through availability, notice, windows and calendar connections in order.',ARRAY['no times','no slots','booking page','not working','availability bug','empty']::text[],
    'An empty booking page almost always comes from a rule, not a bug.

## Check in this order

1. **Weekly hours** — is the day enabled, and is the range long enough for the meeting?
2. **Date exceptions** — does the date have an exception that closes it?
3. **Minimum notice** — is the next slot simply too soon?
4. **Booking window** — is the date further out than the window allows?
5. **Calendar busy times** — is a connected calendar blocking the slot?
6. **Duration and buffer** — does the meeting plus buffer fit inside the range?
7. **Existing appointments** — is the slot already taken?

## Still empty?

Open the link in a private window to rule out a stale page. Then contact support with the link, the date you tested and your time zone. Never send client information.

:::tip
If a single day is broken while others work, compare that day''s hours and exceptions first.
:::','customer',true,'article',
    0,'2026-11-28T12:00:00Z'::timestamptz),
  ('calendar-sync-issues',(select id from private.support_kb_categories where slug='troubleshooting'),
    'Calendar events are missing or duplicated','Diagnose sync timing, target calendars and duplicate events after a reconnect.',ARRAY['calendar','sync','duplicate','missing event','google','microsoft','outlook']::text[],
    '## Missing event

1. Confirm the booking exists in Zenvio; if it does, the appointment is saved.
2. Wait a moment, then refresh the calendar app.
3. Check the target calendar selected in the connection settings.
4. Re-authorise the connection if it shows as disconnected.

## Duplicate event

Duplicates usually follow a reconnect or a second connection to the same calendar. Remove the duplicate connection, then delete the extra event. Zenvio updates its own event going forward.

## Wrong time

A one-hour shift around a daylight-saving change is expected when the calendars live in different zones. Confirm both calendars'' time zones before editing.

## When to contact support

If events are missing repeatedly, include the appointment time, the calendar provider and whether re-authorising helped.

:::note
Zenvio cannot modify calendars it is not connected to. A personal calendar that is not selected in the connection will not receive events.
:::','customer',false,'article',
    0,'2026-11-22T12:00:00Z'::timestamptz),
  ('emails-not-arriving',(select id from private.support_kb_categories where slug='troubleshooting'),
    'Confirmation or reminder emails are not arriving','Check addresses, spam filtering and notification settings before escalating.',ARRAY['email','not receiving','spam','reminder missing','confirmation','delivery']::text[],
    '## First checks

1. Confirm the address on the appointment or account is correct.
2. Check spam, promotions and quarantine summaries.
3. Confirm the relevant notification is enabled.
4. Send a fresh confirmation from the appointment if the meeting is soon.

## If the recipient uses a work email

Company filters sometimes quarantine new senders. Ask their IT contact to allow the sending domain, or use a different address for the booking.

## If only reminders are missing

Reminders depend on the lead time and the appointment still being active. A cancelled or moved appointment follows the new state.

## If nothing arrives at all

Contact support with the appointment time, the recipient address and whether other email from Zenvio arrives. Do not forward the management link.

:::tip
Ask the recipient to search for the business name rather than "Zenvio"; people often remember who the meeting is with, not the platform.
:::','customer',false,'article',
    0,'2026-11-16T12:00:00Z'::timestamptz),
  ('payment-or-billing-problem',(select id from private.support_kb_categories where slug='troubleshooting'),
    'A payment failed or a charge looks wrong','What to check first, and what to include when contacting support.',ARRAY['payment failed','declined','charge','refund','billing problem','invoice']::text[],
    '## A payment failed

1. Confirm the card is current and has not expired.
2. Check with your bank for a block on recurring or international payments.
3. Update the payment method in **Plan & billing**.
4. Retry from the billing page.

## A charge looks wrong

1. Open **Plan & billing → Invoices** and match the amount to a plan, seat or add-on change.
2. Check whether a teammate changed the plan or added a member.
3. Compare the date with a plan change or renewal.

## Contacting support

Include the invoice number, the date and the amount. Do not send card numbers, CVVs or bank credentials. If you were charged twice, say so explicitly and include both invoice numbers.

:::warning
Zenvio staff will never ask you to move a payment to another account or pay outside the billing page.
:::','customer',false,'article',
    0,'2026-11-19T12:00:00Z'::timestamptz),
  ('something-is-broken-contact-support',(select id from private.support_kb_categories where slug='troubleshooting'),
    'Something is broken: what to send us','The details that turn a slow back-and-forth into a fast fix.',ARRAY['bug','broken','error','support','report','not working','issue']::text[],
    'A precise report is usually resolved faster than a long one.

## Include

- What you were trying to do.
- The page or feature, with the URL path if you have it.
- What happened instead, including the exact error text.
- When it started and whether it is consistent.
- Your browser and device.
- A screenshot if it shows the problem without private data.

## Leave out

- Passwords, one-time codes and card numbers.
- Signing links or management links.
- Other people''s private information.

## Use the Help Center form

Open **Contact support** from any article. Your account details are attached automatically, and you get a ticket number to track the conversation. Replies arrive in your Zenvio support inbox and by email.

:::note
If the problem affects payments or access for many clients, say so in the subject so it is prioritized.
:::','customer',false,'article',
    0,'2026-12-01T12:00:00Z'::timestamptz),
  ('do-clients-need-an-account',(select id from private.support_kb_categories where slug='contacts-crm'),
    'Do my clients need a Zenvio account?','What clients can do without signing up.',ARRAY['client account','sign up','guest','booking','login']::text[],
    'No. Clients book, reschedule, cancel and sign documents from links we send them. An account is only needed when a client wants a signed-in portal view of their own appointments and documents. Either way, they never see your internal notes or other clients.','customer',false,'faq',
    0,'2026-11-14T12:00:00Z'::timestamptz),
  ('does-zenvio-send-reminders',(select id from private.support_kb_categories where slug='notifications-messaging'),
    'Does Zenvio send appointment reminders?','How reminders are configured and when they go out.',ARRAY['reminder','email','notification','sms','text']::text[],
    'Yes, when reminders are enabled for the workflow and the booking link. Reminders use email; text messaging is only available where it is enabled for your workspace. You control the lead time and can turn reminders off per event type. A reminder is not a guarantee of attendance — confirm unusual appointments directly.','customer',false,'faq',
    0,'2026-11-18T12:00:00Z'::timestamptz),
  ('can-my-team-share-one-workspace',(select id from private.support_kb_categories where slug='teams-collaboration'),
    'Can my team share one workspace?','How shared access and seats work.',ARRAY['team','share','workspace','seats','members','collaboration']::text[],
    'Yes. Invite teammates from **Team** and choose a role. Everyone sees the workspace''s clients, bookings and booking links according to their role. Your plan includes a number of members; additional members add paid seats shown in **Plan & billing** before you confirm.','customer',false,'faq',
    0,'2026-11-20T12:00:00Z'::timestamptz),
  ('how-do-i-cancel-my-subscription',(select id from private.support_kb_categories where slug='billing-subscriptions'),
    'How do I cancel my subscription?','Where cancellation lives and what happens to access.',ARRAY['cancel subscription','cancel plan','billing','renewal']::text[],
    'Open **Plan & billing → Cancel plan**. Cancellation stops the next renewal and access continues to the end of the paid period unless the page says otherwise. If the option is not visible, your role does not include billing permission; ask the workspace owner.','customer',false,'faq',
    0,'2026-11-25T12:00:00Z'::timestamptz),
  ('where-can-i-find-my-invoices',(select id from private.support_kb_categories where slug='billing-subscriptions'),
    'Where can I find my invoices?','Download receipts for accounting.',ARRAY['invoice','receipt','billing history','download']::text[],
    'Open **Plan & billing → Invoices** and choose the period. Each row downloads a PDF. Invoices are emailed to the billing contact as well. Keep your business name, address and tax identifier current in billing details so future invoices are correct.','customer',false,'faq',
    0,'2026-11-21T12:00:00Z'::timestamptz),
  ('how-do-i-get-help-fast',(select id from private.support_kb_categories where slug='troubleshooting'),
    'How do I get help fastest?','Search first, then open a ticket with the right detail.',ARRAY['contact support','help','fast','ticket','response']::text[],
    'Search this Help Center first — most questions have a short answer. If you still need us, open **Contact support** from the article you were reading. The form includes the page you came from, so we start with context. Include what you expected, what happened, and the exact error text. Never include passwords or signing links.','customer',false,'faq',
    0,'2026-12-02T12:00:00Z'::timestamptz),
  ('is-my-data-private',(select id from private.support_kb_categories where slug='privacy-security'),
    'Is my data private?','Who can see your workspace records.',ARRAY['privacy','data','who can see','security','confidential']::text[],
    'Your workspace records are visible to you, teammates according to their role, and authorised Zenvio staff when needed for support or operations. Other customer accounts cannot access them. Read [How Zenvio protects your data](/help/privacy-security/how-zenvio-protects-your-data) for the detail.','customer',false,'faq',
    0,'2026-11-10T12:00:00Z'::timestamptz),
  ('new-help-center-and-support-inbox',(select id from private.support_kb_categories where slug='getting-started'),
    'A new Help Center, with real support tracking','Searchable articles, contextual help and a ticket you can follow.',ARRAY['announcement','help center','support','tickets','update']::text[],
    'The Help Center now covers the whole product with searchable, reviewed articles. Every support request gets a ticket number, a status and a conversation history you can follow in your workspace.

## What changed

- Twelve categories with articles written against the shipped product.
- Search across titles, content, categories and common synonyms, with typo tolerance.
- Contextual help links next to the settings they explain.
- A support form that attaches the page you were on.

We will keep updating articles as the product changes. If something is unclear, tell us using the feedback buttons at the bottom of the article.','customer',false,'announcement',
    0,'2026-12-05T12:00:00Z'::timestamptz),
  ('analytics-center-now-available',(select id from private.support_kb_categories where slug='integrations'),
    'Analytics Center is live','First-party traffic, booking funnels and tracked links in one place.',ARRAY['announcement','analytics','tracked links','traffic','funnel']::text[],
    'The Analytics Center shows how people find your booking pages and what they do next.

## Included

- Page and booking funnel activity recorded by Zenvio itself.
- Tracked links you create for campaigns and bios.
- A live view of recent activity on your public pages.

Analytics are first-party: Zenvio records the events it serves, without relying on a third-party advertising pixel. Read [Plans and what is included](/help/billing-subscriptions/plans-and-whats-included) if your plan gates the feature.','customer',false,'announcement',
    0,'2026-11-30T12:00:00Z'::timestamptz),
  ('smarter-booking-rules',(select id from private.support_kb_categories where slug='scheduling-availability'),
    'Smarter booking rules','Minimum notice, booking window and start-time intervals in one place.',ARRAY['announcement','booking rules','notice','window','intervals']::text[],
    'Booking rules now sit together under **Availability → Booking rules**, so you can reason about them in one place.

## Why it matters

The tightest rule wins. Seeing minimum notice, booking window and start-time intervals side by side makes an empty booking page much easier to diagnose. Read [Booking rules: notice, window and start intervals](/help/scheduling-availability/booking-rules-notice-window-and-intervals).','customer',false,'announcement',
    0,'2026-11-15T12:00:00Z'::timestamptz)
) as v(slug,category_id,title,description,keywords,body,audience,featured,kind,sort_order,updated_at)
where not exists (select 1 from private.support_kb_articles a where a.slug=v.slug);

-- First revision for every seeded article, so history starts meaningfully.
insert into private.support_kb_versions(article_id,version,title,body,editor_id)
select a.id,1,a.title,a.body,null from private.support_kb_articles a
where not exists (select 1 from private.support_kb_versions v where v.article_id=a.id);

commit;
