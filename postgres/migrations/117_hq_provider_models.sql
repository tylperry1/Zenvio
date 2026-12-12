begin;
-- Groq model management.
--
-- Groq retired llama-3.3-70b-versatile on 16 August 2026 and HQ still pointed at
-- it, so every completion failed with HTTP 404 and was reported as a bad key.
-- The active model is now openai/gpt-oss-120b, and the model list is stored so
-- the Master Admin can change it without a code change.

create table if not exists hq.provider_models (
  provider text not null check (provider in ('gemini','groq')),
  model text not null,
  status text not null default 'unverified'
    check (status in ('available','unverified','unavailable','retired')),
  context_window integer,
  owned_by text,
  source text not null default 'catalog',
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (provider, model)
);

comment on table hq.provider_models is
  'Models discovered from the provider model list, with the provider''s own availability flag.';

revoke all on hq.provider_models from public, anon, authenticated;

-- Move any saved Groq setting off the retired identifiers.
update hq.settings
   set model_primary = 'openai/gpt-oss-120b',
       updated_at = now()
 where provider_primary = 'groq'
   and model_primary in ('llama-3.3-70b-versatile','llama-3.1-8b-instant');

update hq.settings
   set model_secondary = 'openai/gpt-oss-120b',
       updated_at = now()
 where provider_secondary = 'groq'
   and model_secondary in ('llama-3.3-70b-versatile','llama-3.1-8b-instant');

insert into hq.provider_models(provider, model, status, source)
values
  ('groq','openai/gpt-oss-120b','unverified','catalog'),
  ('groq','openai/gpt-oss-20b','unverified','catalog'),
  ('gemini','gemini-2.5-flash','unverified','catalog'),
  ('gemini','gemini-2.0-flash','unverified','catalog'),
  ('gemini','gemini-2.5-flash-lite','unverified','catalog')
on conflict (provider, model) do nothing;

insert into hq.audit_logs(actor, action, target, detail)
values (
  'system',
  'hq.provider.model.migrated',
  'groq',
  jsonb_build_object(
    'from', 'llama-3.3-70b-versatile',
    'to', 'openai/gpt-oss-120b',
    'reason', 'Groq retired the previous model on 2026-08-16'
  )
);
commit;
