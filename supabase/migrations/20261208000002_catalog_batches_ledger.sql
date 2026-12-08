-- Slice 2: Product catalogue, multilingual aliases, DEFAULT_MANUAL & PURCHASE batches, and append-only stock_ledger
-- Canonical specification: Sanchal_Project_Blueprint.md Sections 4.B, 9.1-9.3, 10.2, 12.1

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(btrim(name)) > 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint categories_id_store_unique unique (id, store_id),
  constraint categories_store_name_unique unique (store_id, name)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(btrim(name)) > 0),
  normalized_name text not null check (char_length(btrim(normalized_name)) > 0),
  brand text,
  category_id uuid,
  barcode text,
  base_unit_label text not null check (char_length(btrim(base_unit_label)) > 0),
  default_purchase_unit_label text,
  default_units_per_purchase_unit numeric(14, 3)
    check (default_units_per_purchase_unit is null or default_units_per_purchase_unit > 0),
  selling_price numeric(12, 2) not null check (selling_price >= 0),
  mrp numeric(12, 2) check (mrp is null or mrp >= 0),
  reorder_level numeric(14, 3) check (reorder_level is null or reorder_level >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint products_id_store_unique unique (id, store_id),
  constraint products_category_same_store_fk
    foreign key (category_id, store_id)
    references public.categories(id, store_id)
    on delete set null (category_id)
);

create table if not exists public.product_aliases (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id uuid not null,
  alias_text text not null check (char_length(btrim(alias_text)) > 0),
  normalised_alias text not null check (char_length(btrim(normalised_alias)) > 0),
  language text not null default 'mixed'
    check (language in ('mr', 'hi', 'en', 'mixed')),
  source text not null default 'MERCHANT'
    check (source in ('MERCHANT', 'OBSERVED', 'AI_SUGGESTED')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint product_aliases_product_same_store_fk
    foreign key (product_id, store_id)
    references public.products(id, store_id)
    on delete cascade,
  constraint product_aliases_unique_per_product unique (product_id, normalised_alias)
);

create table if not exists public.inventory_batches (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id uuid not null,
  batch_kind text not null check (batch_kind in ('DEFAULT_MANUAL', 'PURCHASE')),
  is_default_batch boolean not null default false,
  batch_code text,
  manufactured_at date,
  expiry_date date,
  source_purchase_id uuid,
  quantity_received_base_units numeric(14, 3) not null default 0
    check (quantity_received_base_units >= 0),
  -- Cached projection maintained strictly alongside stock_ledger inserts; never store quantity_available
  quantity_on_hand numeric(14, 3) not null default 0
    check (quantity_on_hand >= 0),
  purchase_cost_per_base_unit numeric(12, 4)
    check (purchase_cost_per_base_unit is null or purchase_cost_per_base_unit >= 0),
  mrp numeric(12, 2) check (mrp is null or mrp >= 0),
  received_at timestamptz not null default timezone('utc', now()),
  status text not null default 'ACTIVE'
    check (status in ('ACTIVE', 'DEPLETED', 'EXPIRED', 'RECALLED')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint inventory_batches_default_kind_match
    check ((batch_kind = 'DEFAULT_MANUAL') = is_default_batch),
  constraint inventory_batches_product_same_store_fk
    foreign key (product_id, store_id)
    references public.products(id, store_id)
    on delete cascade,
  constraint inventory_batches_id_store_product_unique
    unique (id, store_id, product_id)
);

create table if not exists public.stock_ledger (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id uuid not null,
  batch_id uuid not null,
  movement_type text not null
    check (
      movement_type in (
        'OPENING',
        'PURCHASE',
        'COUNTER_SALE',
        'ONLINE_SALE',
        'RETURN',
        'ADJUSTMENT',
        'DAMAGED',
        'EXPIRED'
      )
    ),
  quantity_delta_base_units numeric(14, 3) not null
    check (quantity_delta_base_units <> 0),
  unit_cost numeric(12, 4) check (unit_cost is null or unit_cost >= 0),
  reference_type text,
  reference_id uuid,
  reason text,
  actor_profile_id uuid not null references public.profiles(id) on delete restrict,
  idempotency_key text,
  created_at timestamptz not null default timezone('utc', now()),
  constraint stock_ledger_batch_same_store_product_fk
    foreign key (batch_id, store_id, product_id)
    references public.inventory_batches(id, store_id, product_id)
    on delete restrict
);

-- ---------------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------------

create index if not exists idx_categories_store_sort
  on public.categories (store_id, sort_order, name);

create index if not exists idx_products_store_active_name
  on public.products (store_id, is_active, normalized_name);

create unique index if not exists idx_products_store_barcode_unique
  on public.products (store_id, barcode)
  where barcode is not null;

create index if not exists idx_product_aliases_store_normalised
  on public.product_aliases (store_id, normalised_alias);

create unique index if not exists idx_inventory_batches_one_default_per_product
  on public.inventory_batches (product_id)
  where is_default_batch = true;

create index if not exists idx_inventory_batches_fefo_lookup
  on public.inventory_batches (store_id, product_id, status, expiry_date, received_at);

create index if not exists idx_stock_ledger_store_product_created
  on public.stock_ledger (store_id, product_id, created_at desc);

create index if not exists idx_stock_ledger_batch_created
  on public.stock_ledger (batch_id, created_at desc);

create unique index if not exists idx_stock_ledger_store_idempotency
  on public.stock_ledger (store_id, idempotency_key)
  where idempotency_key is not null;

-- ---------------------------------------------------------------------------
-- 3. Triggers & Integrity Guards
-- ---------------------------------------------------------------------------

drop trigger if exists trg_categories_set_updated_at on public.categories;
create trigger trg_categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

drop trigger if exists trg_products_set_updated_at on public.products;
create trigger trg_products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

drop trigger if exists trg_product_aliases_set_updated_at on public.product_aliases;
create trigger trg_product_aliases_set_updated_at
  before update on public.product_aliases
  for each row execute function public.set_updated_at();

drop trigger if exists trg_inventory_batches_set_updated_at on public.inventory_batches;
create trigger trg_inventory_batches_set_updated_at
  before update on public.inventory_batches
  for each row execute function public.set_updated_at();

-- Append-only guard for stock_ledger
create or replace function public.prevent_stock_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'IMMUTABLE_LEDGER: stock_ledger rows are append-only and cannot be updated or deleted';
end;
$$;

drop trigger if exists trg_stock_ledger_immutable on public.stock_ledger;
create trigger trg_stock_ledger_immutable
  before update or delete on public.stock_ledger
  for each row execute function public.prevent_stock_ledger_mutation();

-- Prevent direct edits to inventory_batches.quantity_on_hand outside ledger-coupled transactions
create or replace function public.guard_batch_quantity_projection()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.quantity_on_hand is distinct from old.quantity_on_hand
     and current_setting('sanchal.ledger_tx', true) is distinct from '1' then
    raise exception 'DIRECT_PROJECTION_FORBIDDEN: inventory_batches.quantity_on_hand can only change alongside stock_ledger inserts';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_inventory_batches_guard_projection on public.inventory_batches;
create trigger trg_inventory_batches_guard_projection
  before update on public.inventory_batches
  for each row execute function public.guard_batch_quantity_projection();

-- ---------------------------------------------------------------------------
-- 4. Derived Availability View (never stored on products)
-- ---------------------------------------------------------------------------

create or replace view public.product_availability_v
with (security_invoker = true)
as
select
  p.store_id,
  p.id as product_id,
  coalesce(
    sum(
      case
        when b.status = 'ACTIVE'
         and (b.expiry_date is null or b.expiry_date >= current_date)
        then b.quantity_on_hand
        else 0::numeric
      end
    ),
    0::numeric
  ) as quantity_available_base_units
from public.products p
left join public.inventory_batches b
  on b.product_id = p.id
 and b.store_id = p.store_id
group by p.store_id, p.id;

-- ---------------------------------------------------------------------------
-- 5. Guarded Transactional RPCs (SECURITY DEFINER + search_path = '')
-- ---------------------------------------------------------------------------

create or replace function public.create_product_with_default_batch(
  p_store_id uuid,
  p_name text,
  p_base_unit_label text,
  p_selling_price numeric,
  p_brand text default null,
  p_category_id uuid default null,
  p_barcode text default null,
  p_default_purchase_unit_label text default null,
  p_default_units_per_purchase_unit numeric default null,
  p_mrp numeric default null,
  p_reorder_level numeric default null,
  p_opening_quantity numeric default 0,
  p_opening_expiry_date date default null,
  p_aliases text[] default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_clean_name text;
  v_norm_name text;
  v_clean_unit text;
  v_opening_qty numeric(14, 3);
  v_product public.products;
  v_batch public.inventory_batches;
  v_ledger public.stock_ledger;
  v_alias text;
  v_norm_alias text;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER']) then
    raise exception 'FORBIDDEN: Only active store owners or managers can create products';
  end if;

  v_clean_name := btrim(coalesce(p_name, ''));
  if char_length(v_clean_name) = 0 then
    raise exception 'INVALID_PRODUCT_NAME: Product name is required';
  end if;
  v_norm_name := lower(regexp_replace(v_clean_name, '\s+', ' ', 'g'));

  v_clean_unit := lower(btrim(coalesce(p_base_unit_label, '')));
  if char_length(v_clean_unit) = 0 then
    raise exception 'INVALID_BASE_UNIT: Canonical base unit label is required';
  end if;

  if p_selling_price is null or p_selling_price < 0 then
    raise exception 'INVALID_PRICE: Selling price must be zero or positive';
  end if;

  v_opening_qty := coalesce(p_opening_quantity, 0);
  if v_opening_qty < 0 then
    raise exception 'INVALID_QUANTITY: Opening stock cannot be negative';
  end if;

  if p_category_id is not null and not exists (
    select 1 from public.categories c
    where c.id = p_category_id and c.store_id = p_store_id
  ) then
    raise exception 'INVALID_CATEGORY: Category does not belong to this store';
  end if;

  insert into public.products (
    store_id,
    name,
    normalized_name,
    brand,
    category_id,
    barcode,
    base_unit_label,
    default_purchase_unit_label,
    default_units_per_purchase_unit,
    selling_price,
    mrp,
    reorder_level
  )
  values (
    p_store_id,
    v_clean_name,
    v_norm_name,
    nullif(btrim(coalesce(p_brand, '')), ''),
    p_category_id,
    nullif(btrim(coalesce(p_barcode, '')), ''),
    v_clean_unit,
    nullif(lower(btrim(coalesce(p_default_purchase_unit_label, ''))), ''),
    p_default_units_per_purchase_unit,
    p_selling_price,
    p_mrp,
    p_reorder_level
  )
  returning * into v_product;

  -- Every product starts with a zero-quantity DEFAULT_MANUAL batch
  insert into public.inventory_batches (
    store_id,
    product_id,
    batch_kind,
    is_default_batch,
    expiry_date,
    quantity_received_base_units,
    quantity_on_hand,
    mrp,
    status
  )
  values (
    p_store_id,
    v_product.id,
    'DEFAULT_MANUAL',
    true,
    p_opening_expiry_date,
    0,
    0,
    p_mrp,
    'ACTIVE'
  )
  returning * into v_batch;

  if v_opening_qty > 0 then
    perform set_config('sanchal.ledger_tx', '1', true);

    insert into public.stock_ledger (
      store_id,
      product_id,
      batch_id,
      movement_type,
      quantity_delta_base_units,
      reference_type,
      reference_id,
      reason,
      actor_profile_id,
      idempotency_key
    )
    values (
      p_store_id,
      v_product.id,
      v_batch.id,
      'OPENING',
      v_opening_qty,
      'PRODUCT_OPENING',
      v_product.id,
      'Opening stock entered at product creation',
      v_uid,
      nullif(btrim(coalesce(p_idempotency_key, '')), '')
    )
    returning * into v_ledger;

    update public.inventory_batches
    set
      quantity_received_base_units = quantity_received_base_units + v_opening_qty,
      quantity_on_hand = quantity_on_hand + v_opening_qty
    where id = v_batch.id
    returning * into v_batch;
  end if;

  if p_aliases is not null then
    foreach v_alias in array p_aliases loop
      v_alias := btrim(coalesce(v_alias, ''));
      if char_length(v_alias) > 0 then
        v_norm_alias := lower(regexp_replace(v_alias, '\s+', ' ', 'g'));
        insert into public.product_aliases (
          store_id,
          product_id,
          alias_text,
          normalised_alias,
          language,
          source
        )
        values (
          p_store_id,
          v_product.id,
          v_alias,
          v_norm_alias,
          'mixed',
          'MERCHANT'
        )
        on conflict (product_id, normalised_alias) do nothing;
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'product', to_jsonb(v_product),
    'defaultBatch', to_jsonb(v_batch),
    'openingLedgerEntry', case when v_ledger.id is not null then to_jsonb(v_ledger) else null end
  );
end;
$$;

revoke all on function public.create_product_with_default_batch(
  uuid, text, text, numeric, text, uuid, text, text, numeric, numeric, numeric, numeric, date, text[], text
) from public, anon;
grant execute on function public.create_product_with_default_batch(
  uuid, text, text, numeric, text, uuid, text, text, numeric, numeric, numeric, numeric, date, text[], text
) to authenticated;

create or replace function public.record_inventory_adjustment(
  p_store_id uuid,
  p_product_id uuid,
  p_movement_type text,
  p_quantity_delta_base_units numeric,
  p_reason text,
  p_batch_id uuid default null,
  p_opening_expiry_date date default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_clean_reason text;
  v_clean_idem text;
  v_existing_ledger public.stock_ledger;
  v_batch public.inventory_batches;
  v_ledger public.stock_ledger;
  v_next_qty numeric(14, 3);
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER', 'STAFF']) then
    raise exception 'FORBIDDEN: Active store membership is required to adjust stock';
  end if;

  if p_movement_type not in ('OPENING', 'ADJUSTMENT', 'DAMAGED', 'EXPIRED', 'RETURN') then
    raise exception 'INVALID_MOVEMENT_TYPE: Unsupported manual adjustment movement type';
  end if;

  if p_quantity_delta_base_units is null or p_quantity_delta_base_units = 0 then
    raise exception 'INVALID_QUANTITY_DELTA: Adjustment quantity must be non-zero';
  end if;

  v_clean_reason := btrim(coalesce(p_reason, ''));
  if char_length(v_clean_reason) < 3 then
    raise exception 'REASON_REQUIRED: Mandatory adjustment reason is required';
  end if;

  v_clean_idem := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  if v_clean_idem is not null then
    select *
    into v_existing_ledger
    from public.stock_ledger sl
    where sl.store_id = p_store_id
      and sl.idempotency_key = v_clean_idem;

    if found then
      select *
      into v_batch
      from public.inventory_batches ib
      where ib.id = v_existing_ledger.batch_id;

      return jsonb_build_object(
        'ledgerEntry', to_jsonb(v_existing_ledger),
        'batch', to_jsonb(v_batch),
        'idempotentReplay', true
      );
    end if;
  end if;

  -- Lock target batch row (defaulting to DEFAULT_MANUAL when p_batch_id is null)
  if p_batch_id is not null then
    select *
    into v_batch
    from public.inventory_batches ib
    where ib.id = p_batch_id
      and ib.store_id = p_store_id
      and ib.product_id = p_product_id
    for update;
  else
    select *
    into v_batch
    from public.inventory_batches ib
    where ib.store_id = p_store_id
      and ib.product_id = p_product_id
      and ib.is_default_batch = true
    for update;
  end if;

  if not found then
    raise exception 'BATCH_NOT_FOUND: Target batch does not exist for this store product';
  end if;

  v_next_qty := v_batch.quantity_on_hand + p_quantity_delta_base_units;
  if v_next_qty < 0 then
    raise exception 'INSUFFICIENT_BATCH_STOCK: Adjustment would make batch quantity_on_hand negative';
  end if;

  perform set_config('sanchal.ledger_tx', '1', true);

  insert into public.stock_ledger (
    store_id,
    product_id,
    batch_id,
    movement_type,
    quantity_delta_base_units,
    reference_type,
    reason,
    actor_profile_id,
    idempotency_key
  )
  values (
    p_store_id,
    p_product_id,
    v_batch.id,
    p_movement_type,
    p_quantity_delta_base_units,
    'MANUAL_ADJUSTMENT',
    v_clean_reason,
    v_uid,
    v_clean_idem
  )
  returning * into v_ledger;

  update public.inventory_batches
  set
    quantity_on_hand = v_next_qty,
    quantity_received_base_units = case
      when p_movement_type = 'OPENING' and p_quantity_delta_base_units > 0
      then quantity_received_base_units + p_quantity_delta_base_units
      else quantity_received_base_units
    end,
    expiry_date = case
      when is_default_batch
       and p_movement_type = 'OPENING'
       and p_opening_expiry_date is not null
       and expiry_date is null
      then p_opening_expiry_date
      else expiry_date
    end,
    status = case
      when p_movement_type = 'EXPIRED' and v_next_qty = 0 and not is_default_batch then 'EXPIRED'
      when v_next_qty = 0 and not is_default_batch then 'DEPLETED'
      when v_next_qty > 0 and status = 'DEPLETED' then 'ACTIVE'
      else status
    end
  where id = v_batch.id
  returning * into v_batch;

  return jsonb_build_object(
    'ledgerEntry', to_jsonb(v_ledger),
    'batch', to_jsonb(v_batch),
    'idempotentReplay', false
  );
end;
$$;

revoke all on function public.record_inventory_adjustment(
  uuid, uuid, text, numeric, text, uuid, date, text
) from public, anon;
grant execute on function public.record_inventory_adjustment(
  uuid, uuid, text, numeric, text, uuid, date, text
) to authenticated;

create or replace function public.get_store_inventory_availability(
  p_store_id uuid,
  p_product_id uuid default null
)
returns table (
  product_id uuid,
  product_name text,
  base_unit_label text,
  selling_price numeric,
  reorder_level numeric,
  quantity_available_base_units numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.is_store_member(p_store_id) then
    raise exception 'FORBIDDEN: Store membership is required';
  end if;

  return query
  select
    p.id as product_id,
    p.name as product_name,
    p.base_unit_label,
    p.selling_price,
    p.reorder_level,
    coalesce(
      sum(
        case
          when b.status = 'ACTIVE'
           and (b.expiry_date is null or b.expiry_date >= current_date)
          then b.quantity_on_hand
          else 0::numeric
        end
      ),
      0::numeric
    ) as quantity_available_base_units
  from public.products p
  left join public.inventory_batches b
    on b.product_id = p.id
   and b.store_id = p.store_id
  where p.store_id = p_store_id
    and p.is_active = true
    and (p_product_id is null or p.id = p_product_id)
  group by p.id, p.name, p.base_unit_label, p.selling_price, p.reorder_level
  order by p.name asc;
end;
$$;

revoke all on function public.get_store_inventory_availability(uuid, uuid) from public, anon;
grant execute on function public.get_store_inventory_availability(uuid, uuid) to authenticated;

create or replace function public.reconcile_store_batches(p_store_id uuid)
returns table (
  batch_id uuid,
  product_id uuid,
  projected_on_hand numeric,
  ledger_sum numeric,
  discrepancy numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER']) then
    raise exception 'FORBIDDEN: Store owner or manager role required';
  end if;

  return query
  select
    b.id as batch_id,
    b.product_id,
    b.quantity_on_hand as projected_on_hand,
    coalesce(sum(sl.quantity_delta_base_units), 0::numeric) as ledger_sum,
    b.quantity_on_hand - coalesce(sum(sl.quantity_delta_base_units), 0::numeric) as discrepancy
  from public.inventory_batches b
  left join public.stock_ledger sl
    on sl.batch_id = b.id
   and sl.store_id = b.store_id
  where b.store_id = p_store_id
  group by b.id, b.product_id, b.quantity_on_hand
  having b.quantity_on_hand <> coalesce(sum(sl.quantity_delta_base_units), 0::numeric);
end;
$$;

revoke all on function public.reconcile_store_batches(uuid) from public, anon;
grant execute on function public.reconcile_store_batches(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Row-Level Security (RLS)
-- ---------------------------------------------------------------------------

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_aliases enable row level security;
alter table public.inventory_batches enable row level security;
alter table public.stock_ledger enable row level security;

-- categories
drop policy if exists categories_select_member on public.categories;
create policy categories_select_member
  on public.categories
  for select
  to authenticated
  using (public.is_store_member(store_id));

drop policy if exists categories_insert_manager on public.categories;
create policy categories_insert_manager
  on public.categories
  for insert
  to authenticated
  with check (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

drop policy if exists categories_update_manager on public.categories;
create policy categories_update_manager
  on public.categories
  for update
  to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']))
  with check (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

-- products: reads for active store members; creation goes through create_product_with_default_batch so default batch is guaranteed
drop policy if exists products_select_member on public.products;
create policy products_select_member
  on public.products
  for select
  to authenticated
  using (public.is_store_member(store_id));

drop policy if exists products_update_manager on public.products;
create policy products_update_manager
  on public.products
  for update
  to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']))
  with check (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

-- product_aliases
drop policy if exists product_aliases_select_member on public.product_aliases;
create policy product_aliases_select_member
  on public.product_aliases
  for select
  to authenticated
  using (public.is_store_member(store_id));

drop policy if exists product_aliases_insert_manager on public.product_aliases;
create policy product_aliases_insert_manager
  on public.product_aliases
  for insert
  to authenticated
  with check (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

drop policy if exists product_aliases_delete_manager on public.product_aliases;
create policy product_aliases_delete_manager
  on public.product_aliases
  for delete
  to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

-- inventory_batches: read-only via RLS; all mutations happen inside guarded ledger RPCs
drop policy if exists inventory_batches_select_member on public.inventory_batches;
create policy inventory_batches_select_member
  on public.inventory_batches
  for select
  to authenticated
  using (public.is_store_member(store_id));

-- stock_ledger: read-only via RLS; inserts happen inside guarded ledger RPCs; updates/deletes are blocked by policy + trigger
drop policy if exists stock_ledger_select_member on public.stock_ledger;
create policy stock_ledger_select_member
  on public.stock_ledger
  for select
  to authenticated
  using (public.is_store_member(store_id));
