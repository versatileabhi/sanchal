-- Slice 1: Identity, single-store tenancy, language preference, and user-scoped RLS
-- Canonical specification: Sanchal_Project_Blueprint.md Sections 8.1, 9.1-9.2, 10.7, 12.1

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) > 0),
  phone text,
  preferred_language text not null default 'en'
    check (preferred_language in ('mr', 'hi', 'en')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  name text not null check (char_length(btrim(name)) > 0),
  owner_profile_id uuid not null references public.profiles(id) on delete restrict,
  phone text,
  address_text text,
  upi_vpa text,
  currency text not null default 'INR' check (currency = 'INR'),
  timezone text not null default 'Asia/Kolkata',
  is_open boolean not null default true,
  is_public boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.store_members (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('OWNER', 'MANAGER', 'STAFF')),
  status text not null default 'INVITED'
    check (status in ('INVITED', 'ACTIVE', 'REVOKED')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint store_members_store_profile_unique unique (store_id, profile_id)
);

-- ---------------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------------

create index if not exists idx_stores_owner_profile_id
  on public.stores (owner_profile_id);

create index if not exists idx_store_members_profile_status
  on public.store_members (profile_id, status);

create index if not exists idx_store_members_store_role_status
  on public.store_members (store_id, role, status);

-- ---------------------------------------------------------------------------
-- 3. Trigger helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists trg_profiles_set_updated_at on public.profiles;
create trigger trg_profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_stores_set_updated_at on public.stores;
create trigger trg_stores_set_updated_at
  before update on public.stores
  for each row execute function public.set_updated_at();

drop trigger if exists trg_store_members_set_updated_at on public.store_members;
create trigger trg_store_members_set_updated_at
  before update on public.store_members
  for each row execute function public.set_updated_at();

create or replace function public.prevent_store_owner_reassignment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.owner_profile_id is distinct from old.owner_profile_id then
    raise exception 'OWNER_IMMUTABLE: owner_profile_id cannot be reassigned';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_stores_prevent_owner_reassignment on public.stores;
create trigger trg_stores_prevent_owner_reassignment
  before update on public.stores
  for each row execute function public.prevent_store_owner_reassignment();

-- Auto-create profile row when a Supabase Auth user is created
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lang text;
  v_name text;
begin
  v_lang := coalesce(new.raw_user_meta_data ->> 'preferred_language', 'en');
  if v_lang not in ('mr', 'hi', 'en') then
    v_lang := 'en';
  end if;

  v_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');
  if v_name is null then
    v_name := coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Merchant');
  end if;

  insert into public.profiles (id, display_name, phone, preferred_language)
  values (new.id, v_name, new.phone, v_lang)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- 4. Guarded SECURITY DEFINER membership & onboarding RPCs
-- ---------------------------------------------------------------------------

create or replace function public.is_store_member(target_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.store_members sm
      where sm.store_id = target_store_id
        and sm.profile_id = auth.uid()
        and sm.status = 'ACTIVE'
    );
$$;

revoke all on function public.is_store_member(uuid) from public, anon;
grant execute on function public.is_store_member(uuid) to authenticated;

create or replace function public.has_store_role(
  target_store_id uuid,
  allowed_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.store_members sm
      where sm.store_id = target_store_id
        and sm.profile_id = auth.uid()
        and sm.status = 'ACTIVE'
        and sm.role = any(allowed_roles)
    );
$$;

revoke all on function public.has_store_role(uuid, text[]) from public, anon;
grant execute on function public.has_store_role(uuid, text[]) to authenticated;

create or replace function public.create_store_with_owner(
  p_name text,
  p_slug text,
  p_owner_display_name text default null,
  p_preferred_language text default 'en',
  p_phone text default null,
  p_address_text text default null,
  p_upi_vpa text default null
)
returns public.stores
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_clean_name text;
  v_clean_slug text;
  v_clean_display_name text;
  v_lang text;
  v_store public.stores;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  v_clean_name := btrim(coalesce(p_name, ''));
  if char_length(v_clean_name) = 0 then
    raise exception 'INVALID_STORE_NAME: Store name is required';
  end if;

  v_clean_slug := lower(btrim(coalesce(p_slug, '')));
  if v_clean_slug !~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' then
    raise exception 'INVALID_STORE_SLUG: Slug must be 3-64 lowercase alphanumeric or hyphen characters';
  end if;

  v_lang := coalesce(nullif(btrim(p_preferred_language), ''), 'en');
  if v_lang not in ('mr', 'hi', 'en') then
    raise exception 'INVALID_LANGUAGE: Preferred language must be mr, hi, or en';
  end if;

  -- Lock profile row if present to serialize concurrent onboarding requests for the same user
  perform 1 from public.profiles where id = v_uid for update;

  if exists (
    select 1
    from public.store_members sm
    where sm.profile_id = v_uid
      and sm.status = 'ACTIVE'
  ) then
    raise exception 'STORE_LIMIT_REACHED: Merchant already belongs to an active store';
  end if;

  v_clean_display_name := nullif(btrim(coalesce(p_owner_display_name, '')), '');

  insert into public.profiles (id, display_name, preferred_language)
  values (
    v_uid,
    coalesce(v_clean_display_name, 'Merchant'),
    v_lang
  )
  on conflict (id) do update
    set
      display_name = coalesce(v_clean_display_name, public.profiles.display_name),
      preferred_language = excluded.preferred_language,
      updated_at = timezone('utc', now());

  insert into public.stores (
    slug,
    name,
    owner_profile_id,
    phone,
    address_text,
    upi_vpa
  )
  values (
    v_clean_slug,
    v_clean_name,
    v_uid,
    nullif(btrim(coalesce(p_phone, '')), ''),
    nullif(btrim(coalesce(p_address_text, '')), ''),
    nullif(btrim(coalesce(p_upi_vpa, '')), '')
  )
  returning * into v_store;

  insert into public.store_members (
    store_id,
    profile_id,
    role,
    status
  )
  values (
    v_store.id,
    v_uid,
    'OWNER',
    'ACTIVE'
  );

  return v_store;
end;
$$;

revoke all on function public.create_store_with_owner(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.create_store_with_owner(text, text, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Row-Level Security (RLS)
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.store_members enable row level security;

-- profiles: strictly self-scoped in Slice 1
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- stores: only active members can read; only OWNER/MANAGER can update; creation goes through create_store_with_owner
drop policy if exists stores_select_member on public.stores;
create policy stores_select_member
  on public.stores
  for select
  to authenticated
  using (public.is_store_member(id));

drop policy if exists stores_update_manager on public.stores;
create policy stores_update_manager
  on public.stores
  for update
  to authenticated
  using (public.has_store_role(id, array['OWNER', 'MANAGER']))
  with check (public.has_store_role(id, array['OWNER', 'MANAGER']));

-- store_members: users can see their own memberships; OWNER/MANAGER can see store roster; only OWNER can invite/manage non-OWNER rows
drop policy if exists store_members_select_own_or_manager on public.store_members;
create policy store_members_select_own_or_manager
  on public.store_members
  for select
  to authenticated
  using (
    profile_id = auth.uid()
    or public.has_store_role(store_id, array['OWNER', 'MANAGER'])
  );

drop policy if exists store_members_insert_owner on public.store_members;
create policy store_members_insert_owner
  on public.store_members
  for insert
  to authenticated
  with check (
    public.has_store_role(store_id, array['OWNER'])
    and role in ('MANAGER', 'STAFF')
  );

drop policy if exists store_members_update_owner on public.store_members;
create policy store_members_update_owner
  on public.store_members
  for update
  to authenticated
  using (public.has_store_role(store_id, array['OWNER']))
  with check (
    public.has_store_role(store_id, array['OWNER'])
    and role in ('MANAGER', 'STAFF')
  );
