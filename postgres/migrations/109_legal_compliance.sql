-- Legal document versions, acceptance records and privacy requests.
-- Additive only: no existing table is altered and no customer data is copied.

create table if not exists private.legal_documents (
  slug text primary key,
  version text not null,
  effective_at date not null,
  body_sha256 text,
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per person, document and version. Historical acceptances are never
-- rewritten: a new version adds a row rather than replacing the old one.
create table if not exists private.legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public."user"(id) on delete cascade,
  document_slug text not null,
  version text not null,
  accepted_at timestamptz not null default now(),
  source text not null default 'signup',
  unique (user_id, document_slug, version)
);
create index if not exists legal_acceptances_user_idx on private.legal_acceptances(user_id, accepted_at desc);
create index if not exists legal_acceptances_document_idx on private.legal_acceptances(document_slug, version);

-- Privacy rights requests: durable intake so a request cannot be lost in an
-- inbox. user_id is set when the requester is signed in; email is always kept.
create table if not exists private.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."user"(id) on delete set null,
  email text not null,
  kind text not null check (kind in ('access','correction','deletion','portability','opt-out','appeal','other')),
  jurisdiction text,
  details text not null,
  status text not null default 'received' check (status in ('received','verifying','in-progress','completed','refused')),
  resolution text,
  received_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists privacy_requests_status_idx on private.privacy_requests(status, received_at desc);
create index if not exists privacy_requests_email_idx on private.privacy_requests(lower(email));

alter table private.legal_documents enable row level security;
alter table private.legal_acceptances enable row level security;
alter table private.privacy_requests enable row level security;

revoke all on private.legal_documents from public, anon, authenticated;
revoke all on private.legal_acceptances from public, anon, authenticated;
revoke all on private.privacy_requests from public, anon, authenticated;
