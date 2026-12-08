-- Slice 5: Read-only Copilot query logs and two-component Store Health snapshots
-- Canonical specification: Sanchal_Project_Blueprint.md Sections 4.D-E, 9.2, 10.6, 11.1-11.4

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.copilot_query_logs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  actor_profile_id uuid not null references public.profiles(id) on delete restrict,
  detected_language text not null
    check (detected_language in ('mr', 'hi', 'en', 'mixed')),
  intent_name text not null check (char_length(btrim(intent_name)) > 0),
  -- Minimal redacted representation only; never store raw sensitive PII
  redacted_query text not null check (char_length(btrim(redacted_query)) > 0),
  tool_name text,
  status text not null
    check (status in ('ANSWERED', 'AMBIGUOUS', 'UNSUPPORTED', 'ERROR')),
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.store_health_snapshots (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  score numeric(5, 2) check (score is null or (score >= 0 and score <= 100)),
  is_complete boolean not null default false,
  stock_readiness_score numeric(5, 2)
    check (stock_readiness_score is null or (stock_readiness_score >= 0 and stock_readiness_score <= 100)),
  expiry_exposure_score numeric(5, 2)
    check (expiry_exposure_score is null or (expiry_exposure_score >= 0 and expiry_exposure_score <= 100)),
  reasons jsonb not null default '[]'::jsonb,
  window_days integer not null default 14 check (window_days > 0 and window_days <= 365),
  calculated_at timestamptz not null default timezone('utc', now())
);

-- ---------------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------------

create index if not exists idx_copilot_query_logs_store_created
  on public.copilot_query_logs (store_id, created_at desc);

create index if not exists idx_store_health_snapshots_store_calculated
  on public.store_health_snapshots (store_id, calculated_at desc);

-- ---------------------------------------------------------------------------
-- 3. Row-Level Security (RLS)
-- ---------------------------------------------------------------------------

alter table public.copilot_query_logs enable row level security;
alter table public.store_health_snapshots enable row level security;

drop policy if exists copilot_query_logs_select_member on public.copilot_query_logs;
create policy copilot_query_logs_select_member
  on public.copilot_query_logs
  for select
  to authenticated
  using (public.is_store_member(store_id));

drop policy if exists copilot_query_logs_insert_member on public.copilot_query_logs;
create policy copilot_query_logs_insert_member
  on public.copilot_query_logs
  for insert
  to authenticated
  with check (
    public.is_store_member(store_id)
    and actor_profile_id = auth.uid()
  );

drop policy if exists store_health_snapshots_select_member on public.store_health_snapshots;
create policy store_health_snapshots_select_member
  on public.store_health_snapshots
  for select
  to authenticated
  using (public.is_store_member(store_id));

drop policy if exists store_health_snapshots_insert_member on public.store_health_snapshots;
create policy store_health_snapshots_insert_member
  on public.store_health_snapshots
  for insert
  to authenticated
  with check (public.is_store_member(store_id));
