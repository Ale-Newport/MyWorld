-- The daily GitHub project synchronisation (src/server/github-sync).
--
-- Only the site's server reads and writes these tables, through DATABASE_URL (or the
-- Hyperdrive config for it), like the rest of the content store. Row Level Security is
-- enabled with NO policies and the Data API roles have no grants, so the anon /
-- publishable key can read or change nothing here.
--
-- The admin's settings for the sync are the revisioned document `github` in the
-- existing documents/revisions tables: no change is needed there.
--
-- Apply with the Supabase CLI (`supabase db push`) or paste into the SQL Editor.

-- The last successful snapshot of every public repository seen, by GitHub's stable id.
create table if not exists public.github_repos (
  id bigint primary key,
  full_name text not null,
  meta text not null,
  details text,
  slug text,
  linked_to text,
  first_seen_at bigint not null,
  updated_at bigint not null,
  gone_at bigint
);

-- One row per run: when, why, how it ended, what it found and what went wrong.
create table if not exists public.github_sync_runs (
  id text primary key,
  trigger text not null,
  actor_name text,
  started_at bigint not null,
  finished_at bigint,
  status text not null,
  published text,
  summary text,
  error text
);
create index if not exists github_sync_runs_started on public.github_sync_runs(started_at desc);

-- Small named values: the run lease (`lock`) and the sync's state (`state`).
create table if not exists public.github_sync_state (
  name text primary key,
  value text not null,
  expires_at bigint,
  updated_at bigint not null
);

-- Deny the Data API everything: no policies, and no grants to its roles.
do $$
declare t text;
begin
  foreach t in array array['github_repos', 'github_sync_runs', 'github_sync_state'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
