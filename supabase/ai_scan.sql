-- AI Photo Scan: place to keep the Anthropic API key (added in Master → AI Photo Scan).
-- Run once in Supabase → SQL Editor. Row-level security is ON with NO policy, so the browser (anon / logged-in
-- users) can never read or write this table; only the `scan-photo` Edge Function can, using the service role.
create table if not exists public.app_secrets (
  name text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
