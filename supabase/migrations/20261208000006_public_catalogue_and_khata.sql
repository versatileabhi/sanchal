-- Slice 6: Sanitised Public QR Catalogue RPCs, Complete Minimal Khata, and KHATA Quick Sale linkage
-- Canonical specification: Sanchal_Project_Blueprint.md Sections 4.F, 4.H, 9.2-9.3, 10.4-10.5, 10.7

-- ---------------------------------------------------------------------------
-- 1. Customers & Append-Only Khata Tables
-- ---------------------------------------------------------------------------

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) > 0),
  phone text,
  consent_recorded boolean not null default false,
  consent_recorded_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint customers_id_store_unique unique (id, store_id)
);

create unique index if not exists idx_customers_store_phone_unique
  on public.customers (store_id, phone)
  where phone is not null;

create index if not exists idx_customers_store_name
  on public.customers (store_id, display_name);

drop trigger if exists trg_customers_set_updated_at on public.customers;
create trigger trg_customers_set_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

create table if not exists public.khata_entries (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  customer_id uuid not null,
  entry_type text not null check (entry_type in ('CREDIT_GIVEN', 'PAYMENT_RECEIVED')),
  amount numeric(12, 2) not null check (amount > 0),
  reference_order_id uuid,
  reference_counter_sale_id uuid,
  payment_method text check (payment_method is null or payment_method in ('CASH', 'UPI', 'OTHER')),
  note text,
  actor_profile_id uuid not null references public.profiles(id) on delete restrict,
  idempotency_key text,
  created_at timestamptz not null default timezone('utc', now()),
  constraint khata_entries_customer_same_store_fk
    foreign key (customer_id, store_id)
    references public.customers(id, store_id)
    on delete restrict,
  constraint khata_entries_counter_sale_same_store_fk
    foreign key (reference_counter_sale_id, store_id)
    references public.counter_sales(id, store_id)
    on delete restrict
);

create unique index if not exists idx_khata_entries_unique_counter_sale
  on public.khata_entries (reference_counter_sale_id)
  where reference_counter_sale_id is not null;

create unique index if not exists idx_khata_entries_unique_order
  on public.khata_entries (reference_order_id)
  where reference_order_id is not null;

create unique index if not exists idx_khata_entries_store_idempotency
  on public.khata_entries (store_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_khata_entries_customer_created
  on public.khata_entries (store_id, customer_id, created_at desc);

-- Append-only guard for khata_entries (allows demo reset strictly for [DEMO] fixture)
create or replace function public.prevent_khata_entry_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('sanchal.demo_reset', true) = '1' then
    return old;
  end if;
  raise exception 'IMMUTABLE_KHATA: khata_entries are append-only and cannot be updated or deleted';
end;
$$;

create or replace function public.prevent_stock_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('sanchal.demo_reset', true) = '1' then
    return old;
  end if;
  raise exception 'IMMUTABLE_LEDGER: stock_ledger rows are append-only and cannot be updated or deleted';
end;
$$;

create or replace function public.reset_demo_store(p_slug text default 'demo-laxmi-kirana')
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
begin
  if p_slug <> 'demo-laxmi-kirana' then
    raise exception 'DEMO_RESET_ONLY: reset_demo_store only operates on demo-laxmi-kirana';
  end if;

  select s.id
  into v_store_id
  from public.stores s
  where s.slug = 'demo-laxmi-kirana'
    and s.name like '[DEMO]%'
  limit 1;

  if v_store_id is null then
    return false;
  end if;

  perform set_config('sanchal.demo_reset', '1', true);
  perform set_config('sanchal.ledger_tx', '1', true);

  delete from public.khata_entries where store_id = v_store_id;
  delete from public.stock_ledger where store_id = v_store_id;
  delete from public.counter_sales where store_id = v_store_id;
  delete from public.customers where store_id = v_store_id;
  delete from public.inventory_batches where store_id = v_store_id;
  delete from public.purchase_invoices where store_id = v_store_id;
  delete from public.purchases where store_id = v_store_id;
  delete from public.stores where id = v_store_id;

  return true;
end;
$$;

revoke all on function public.reset_demo_store(text) from public, anon, authenticated;
grant execute on function public.reset_demo_store(text) to service_role;

drop trigger if exists trg_khata_entries_immutable on public.khata_entries;
create trigger trg_khata_entries_immutable
  before update or delete on public.khata_entries
  for each row execute function public.prevent_khata_entry_mutation();

-- Enforce same-store customer_id on counter_sales and support KHATA_RECORDED payment status
do $$
begin
  if not exists (
    select 1
    from information_schema.table_constraints
    where constraint_schema = 'public'
      and table_name = 'counter_sales'
      and constraint_name = 'counter_sales_customer_same_store_fk'
  ) then
    alter table public.counter_sales
      add constraint counter_sales_customer_same_store_fk
      foreign key (customer_id, store_id)
      references public.customers(id, store_id)
      on delete restrict;
  end if;
end $$;

alter table public.counter_sales
  drop constraint if exists counter_sales_payment_status_check;

alter table public.counter_sales
  add constraint counter_sales_payment_status_check
  check (
    payment_status in (
      'CASH_RECEIVED',
      'INITIATED',
      'MERCHANT_MARKED_RECEIVED',
      'VERIFIED',
      'KHATA_RECORDED',
      'FAILED'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Update create_counter_sale to atomically support complete minimal Khata
-- ---------------------------------------------------------------------------

create or replace function public.create_counter_sale(
  p_store_id uuid,
  p_items jsonb,
  p_payment_mode text,
  p_upi_marked_received boolean default false,
  p_discount_total numeric default 0,
  p_customer_id uuid default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_clean_idem text;
  v_ist_today date;
  v_existing_sale public.counter_sales;
  v_existing_items jsonb;
  v_sale_id uuid;
  v_sale_number text;
  v_payment_status text;
  v_subtotal numeric(12, 2) := 0;
  v_discount numeric(12, 2);
  v_grand_total numeric(12, 2);
  v_item_input jsonb;
  v_product_id uuid;
  v_qty_requested numeric(14, 3);
  v_product public.products;
  v_eligible_on_hand numeric(14, 3);
  v_reserved numeric(14, 3);
  v_available numeric(14, 3);
  v_remaining numeric(14, 3);
  v_take numeric(14, 3);
  v_line_total numeric(12, 2);
  v_item_id uuid;
  v_batch record;
  v_sale public.counter_sales;
  v_ledger_row public.stock_ledger;
  v_khata_row public.khata_entries;
  v_allocations jsonb := '[]'::jsonb;
  v_created_items jsonb := '[]'::jsonb;
  v_customer public.customers;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER', 'STAFF']) then
    raise exception 'FORBIDDEN: Active store membership is required to record a sale';
  end if;

  if p_payment_mode not in ('CASH', 'UPI', 'KHATA') then
    raise exception 'INVALID_PAYMENT_MODE: Payment mode must be CASH, UPI, or KHATA';
  end if;

  if p_payment_mode = 'KHATA' then
    if p_customer_id is null then
      raise exception 'CUSTOMER_REQUIRED_FOR_KHATA: Select a same-store customer for KHATA sales';
    end if;

    select *
    into v_customer
    from public.customers c
    where c.id = p_customer_id
      and c.store_id = p_store_id
    for update;

    if not found then
      raise exception 'CUSTOMER_NOT_FOUND: Selected customer does not belong to this store';
    end if;
  end if;

  v_clean_idem := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  if v_clean_idem is null then
    raise exception 'IDEMPOTENCY_KEY_REQUIRED: An idempotency key is required for Quick Sale';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'INVALID_ITEMS: At least one sale line item is required';
  end if;

  v_discount := coalesce(p_discount_total, 0);
  if v_discount < 0 then
    raise exception 'INVALID_DISCOUNT: Discount total cannot be negative';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_store_id::text || ':sale:' || v_clean_idem));

  select *
  into v_existing_sale
  from public.counter_sales cs
  where cs.store_id = p_store_id
    and cs.idempotency_key = v_clean_idem;

  if found then
    select coalesce(jsonb_agg(to_jsonb(csi) order by csi.created_at asc), '[]'::jsonb)
    into v_existing_items
    from public.counter_sale_items csi
    where csi.counter_sale_id = v_existing_sale.id;

    return jsonb_build_object(
      'sale', to_jsonb(v_existing_sale),
      'items', v_existing_items,
      'allocations', '[]'::jsonb,
      'idempotentReplay', true
    );
  end if;

  v_ist_today := (timezone('Asia/Kolkata', now()))::date;
  v_sale_id := gen_random_uuid();
  v_sale_number := 'QS-' || to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD') || '-' || upper(substr(replace(v_sale_id::text, '-', ''), 1, 6));

  if p_payment_mode = 'CASH' then
    v_payment_status := 'CASH_RECEIVED';
  elsif p_payment_mode = 'KHATA' then
    v_payment_status := 'KHATA_RECORDED';
  elsif coalesce(p_upi_marked_received, false) then
    v_payment_status := 'MERCHANT_MARKED_RECEIVED';
  else
    v_payment_status := 'INITIATED';
  end if;

  insert into public.counter_sales (
    id,
    store_id,
    sale_number,
    status,
    subtotal,
    discount_total,
    grand_total,
    payment_mode,
    payment_status,
    customer_id,
    actor_profile_id,
    idempotency_key
  )
  values (
    v_sale_id,
    p_store_id,
    v_sale_number,
    'COMPLETED',
    0,
    0,
    0,
    p_payment_mode,
    v_payment_status,
    case when p_payment_mode = 'KHATA' then p_customer_id else null end,
    v_uid,
    v_clean_idem
  );

  perform set_config('sanchal.ledger_tx', '1', true);

  for v_item_input in
    select value
    from jsonb_array_elements(p_items) as elem(value)
    order by (value ->> 'productId') asc
  loop
    v_product_id := nullif(v_item_input ->> 'productId', '')::uuid;
    v_qty_requested := (v_item_input ->> 'quantityBaseUnits')::numeric(14, 3);

    if v_product_id is null or v_qty_requested is null or v_qty_requested <= 0 then
      raise exception 'INVALID_ITEM_QUANTITY: Each item requires a valid productId and positive quantityBaseUnits';
    end if;

    select *
    into v_product
    from public.products p
    where p.id = v_product_id
      and p.store_id = p_store_id
      and p.is_active = true
    for update;

    if not found then
      raise exception 'PRODUCT_NOT_FOUND: Product not found or inactive in this store';
    end if;

    select coalesce(sum(b.quantity_on_hand), 0)
    into v_eligible_on_hand
    from public.inventory_batches b
    where b.store_id = p_store_id
      and b.product_id = v_product.id
      and b.status = 'ACTIVE'
      and (b.expiry_date is null or b.expiry_date >= v_ist_today)
      and b.quantity_on_hand > 0;

    v_reserved := public.get_active_reserved_base_units(p_store_id, v_product.id);
    v_available := greatest(0::numeric, v_eligible_on_hand - v_reserved);

    if v_available < v_qty_requested then
      raise exception 'INSUFFICIENT_STOCK: Requested % % of %, but only % available',
        v_qty_requested, v_product.base_unit_label, v_product.name, v_available;
    end if;

    v_line_total := round(v_qty_requested * v_product.selling_price, 2);
    v_subtotal := v_subtotal + v_line_total;
    v_item_id := gen_random_uuid();

    insert into public.counter_sale_items (
      id,
      store_id,
      counter_sale_id,
      product_id,
      product_name_snapshot,
      base_unit_label_snapshot,
      quantity_base_units,
      unit_price_snapshot,
      line_total
    )
    values (
      v_item_id,
      p_store_id,
      v_sale_id,
      v_product.id,
      v_product.name,
      v_product.base_unit_label,
      v_qty_requested,
      v_product.selling_price,
      v_line_total
    );

    v_created_items := v_created_items || jsonb_build_object(
      'id', v_item_id,
      'productId', v_product.id,
      'productName', v_product.name,
      'baseUnitLabel', v_product.base_unit_label,
      'quantityBaseUnits', v_qty_requested,
      'unitPrice', v_product.selling_price,
      'lineTotal', v_line_total
    );

    v_remaining := v_qty_requested;

    for v_batch in
      select *
      from public.inventory_batches b
      where b.store_id = p_store_id
        and b.product_id = v_product.id
        and b.status = 'ACTIVE'
        and (b.expiry_date is null or b.expiry_date >= v_ist_today)
        and b.quantity_on_hand > 0
      order by
        (b.expiry_date is null) asc,
        b.expiry_date asc nulls last,
        b.is_default_batch desc,
        b.received_at asc,
        b.id asc
      for update
    loop
      exit when v_remaining <= 0;

      v_take := least(v_remaining, v_batch.quantity_on_hand);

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
        'COUNTER_SALE',
        -v_take,
        'COUNTER_SALE_ITEM',
        v_item_id,
        'Quick Sale ' || v_sale_number,
        v_uid,
        v_clean_idem || ':' || v_item_id::text || ':' || v_batch.id::text
      )
      returning * into v_ledger_row;

      update public.inventory_batches
      set
        quantity_on_hand = quantity_on_hand - v_take,
        status = case
          when (quantity_on_hand - v_take) = 0 and not is_default_batch then 'DEPLETED'
          else status
        end
      where id = v_batch.id;

      v_allocations := v_allocations || jsonb_build_object(
        'batchId', v_batch.id,
        'batchKind', v_batch.batch_kind,
        'expiryDate', v_batch.expiry_date,
        'quantityDeductedBaseUnits', v_take,
        'ledgerEntryId', v_ledger_row.id
      );

      v_remaining := v_remaining - v_take;
    end loop;

    if v_remaining > 0 then
      raise exception 'INSUFFICIENT_STOCK: Concurrent sale reduced stock for %', v_product.name;
    end if;
  end loop;

  if v_discount > v_subtotal then
    raise exception 'INVALID_DISCOUNT: Discount cannot exceed sale subtotal';
  end if;

  v_grand_total := v_subtotal - v_discount;

  update public.counter_sales
  set
    subtotal = v_subtotal,
    discount_total = v_discount,
    grand_total = v_grand_total
  where id = v_sale_id
  returning * into v_sale;

  -- Atomic CREDIT_GIVEN entry in the same transaction when payment_mode = 'KHATA'
  if p_payment_mode = 'KHATA' then
    if v_grand_total <= 0 then
      raise exception 'INVALID_KHATA_AMOUNT: Khata credit sale total must be greater than zero';
    end if;

    insert into public.khata_entries (
      store_id,
      customer_id,
      entry_type,
      amount,
      reference_counter_sale_id,
      note,
      actor_profile_id,
      idempotency_key
    )
    values (
      p_store_id,
      p_customer_id,
      'CREDIT_GIVEN',
      v_grand_total,
      v_sale_id,
      'Counter sale ' || v_sale_number,
      v_uid,
      'sale:' || v_clean_idem
    )
    returning * into v_khata_row;
  end if;

  return jsonb_build_object(
    'sale', to_jsonb(v_sale),
    'items', v_created_items,
    'allocations', v_allocations,
    'khataEntry', case when v_khata_row.id is not null then to_jsonb(v_khata_row) else null end,
    'idempotentReplay', false
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Minimal Khata Repayment RPC (locks customer row & rejects overpayment)
-- ---------------------------------------------------------------------------

create or replace function public.record_khata_payment(
  p_store_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_payment_method text default 'CASH',
  p_note text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_clean_idem text;
  v_customer public.customers;
  v_existing public.khata_entries;
  v_balance_before numeric(12, 2);
  v_balance_after numeric(12, 2);
  v_entry public.khata_entries;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER', 'STAFF']) then
    raise exception 'FORBIDDEN: Active store membership is required to record Khata repayments';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'INVALID_AMOUNT: Repayment amount must be greater than zero';
  end if;

  if coalesce(p_payment_method, 'CASH') not in ('CASH', 'UPI', 'OTHER') then
    raise exception 'INVALID_PAYMENT_METHOD: Repayment method must be CASH, UPI, or OTHER';
  end if;

  v_clean_idem := nullif(btrim(coalesce(p_idempotency_key, '')), '');

  -- Lock customer row first so concurrent repayments serialize cleanly
  select *
  into v_customer
  from public.customers c
  where c.id = p_customer_id
    and c.store_id = p_store_id
  for update;

  if not found then
    raise exception 'CUSTOMER_NOT_FOUND: Customer does not belong to this store';
  end if;

  if v_clean_idem is not null then
    select *
    into v_existing
    from public.khata_entries ke
    where ke.store_id = p_store_id
      and ke.idempotency_key = v_clean_idem;

    if found then
      select coalesce(sum(case when entry_type = 'CREDIT_GIVEN' then amount else -amount end), 0)
      into v_balance_after
      from public.khata_entries ke
      where ke.store_id = p_store_id
        and ke.customer_id = p_customer_id;

      return jsonb_build_object(
        'entry', to_jsonb(v_existing),
        'balanceBefore', v_balance_after,
        'balanceAfter', v_balance_after,
        'idempotentReplay', true
      );
    end if;
  end if;

  select coalesce(sum(case when entry_type = 'CREDIT_GIVEN' then amount else -amount end), 0)
  into v_balance_before
  from public.khata_entries ke
  where ke.store_id = p_store_id
    and ke.customer_id = p_customer_id;

  if p_amount > v_balance_before then
    raise exception 'OVERPAYMENT_REJECTED: Repayment (%) exceeds current outstanding balance (%)', p_amount, v_balance_before;
  end if;

  insert into public.khata_entries (
    store_id,
    customer_id,
    entry_type,
    amount,
    payment_method,
    note,
    actor_profile_id,
    idempotency_key
  )
  values (
    p_store_id,
    p_customer_id,
    'PAYMENT_RECEIVED',
    round(p_amount, 2),
    coalesce(p_payment_method, 'CASH'),
    nullif(btrim(coalesce(p_note, '')), ''),
    v_uid,
    v_clean_idem
  )
  returning * into v_entry;

  v_balance_after := round(v_balance_before - round(p_amount, 2), 2);

  return jsonb_build_object(
    'entry', to_jsonb(v_entry),
    'balanceBefore', v_balance_before,
    'balanceAfter', v_balance_after,
    'idempotentReplay', false
  );
end;
$$;

revoke all on function public.record_khata_payment(uuid, uuid, numeric, text, text, text) from public, anon;
grant execute on function public.record_khata_payment(uuid, uuid, numeric, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Sanitised Public Catalogue RPCs (no costs, batches, expiry, or Khata!)
-- ---------------------------------------------------------------------------

create or replace function public.get_public_store_by_slug(p_slug text)
returns table (
  slug text,
  name text,
  phone text,
  address_text text,
  currency text,
  timezone text,
  is_open boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.slug,
    s.name,
    s.phone,
    s.address_text,
    s.currency,
    s.timezone,
    s.is_open
  from public.stores s
  where s.slug = lower(btrim(coalesce(p_slug, '')))
    and s.is_public = true
  limit 1;
$$;

revoke all on function public.get_public_store_by_slug(text) from public;
grant execute on function public.get_public_store_by_slug(text) to anon, authenticated;

create or replace function public.get_public_store_products(
  p_slug text,
  p_query text default null,
  p_category_id uuid default null
)
returns table (
  product_id uuid,
  product_name text,
  brand text,
  category_id uuid,
  category_name text,
  base_unit_label text,
  selling_price numeric,
  mrp numeric,
  availability_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_ist_today date;
  v_clean_query text;
begin
  select s.id
  into v_store_id
  from public.stores s
  where s.slug = lower(btrim(coalesce(p_slug, '')))
    and s.is_public = true
  limit 1;

  if v_store_id is null then
    return;
  end if;

  v_ist_today := (timezone('Asia/Kolkata', now()))::date;
  v_clean_query := nullif(lower(btrim(coalesce(p_query, ''))), '');

  return query
  with derived as (
    select
      p.id as product_id,
      p.name as product_name,
      p.brand,
      p.category_id,
      c.name as category_name,
      p.base_unit_label,
      p.selling_price,
      p.mrp,
      p.reorder_level,
      greatest(
        0::numeric,
        coalesce(
          sum(
            case
              when b.status = 'ACTIVE'
               and (b.expiry_date is null or b.expiry_date >= v_ist_today)
              then b.quantity_on_hand
              else 0::numeric
            end
          ),
          0::numeric
        ) - public.get_active_reserved_base_units(v_store_id, p.id)
      ) as qty_available
    from public.products p
    left join public.categories c
      on c.id = p.category_id
     and c.store_id = p.store_id
    left join public.inventory_batches b
      on b.product_id = p.id
     and b.store_id = p.store_id
    where p.store_id = v_store_id
      and p.is_active = true
      and (p_category_id is null or p.category_id = p_category_id)
      and (
        v_clean_query is null
        or p.normalized_name like '%' || v_clean_query || '%'
        or coalesce(lower(p.brand), '') like '%' || v_clean_query || '%'
      )
    group by
      p.id,
      p.name,
      p.brand,
      p.category_id,
      c.name,
      p.base_unit_label,
      p.selling_price,
      p.mrp,
      p.reorder_level
  )
  select
    d.product_id,
    d.product_name,
    d.brand,
    d.category_id,
    d.category_name,
    d.base_unit_label,
    d.selling_price,
    d.mrp,
    case
      when d.qty_available <= 0 then 'OUT_OF_STOCK'
      when d.reorder_level is not null and d.qty_available <= d.reorder_level then 'LOW_STOCK'
      else 'IN_STOCK'
    end as availability_status
  from derived d
  order by d.product_name asc;
end;
$$;

revoke all on function public.get_public_store_products(text, text, uuid) from public;
grant execute on function public.get_public_store_products(text, text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Row-Level Security (RLS) for Customers & Khata (never public!)
-- ---------------------------------------------------------------------------

alter table public.customers enable row level security;
alter table public.khata_entries enable row level security;

drop policy if exists customers_select_member on public.customers;
create policy customers_select_member
  on public.customers
  for select
  to authenticated
  using (public.is_store_member(store_id));

drop policy if exists customers_insert_member on public.customers;
create policy customers_insert_member
  on public.customers
  for insert
  to authenticated
  with check (public.has_store_role(store_id, array['OWNER', 'MANAGER', 'STAFF']));

drop policy if exists customers_update_manager on public.customers;
create policy customers_update_manager
  on public.customers
  for update
  to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']))
  with check (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

drop policy if exists khata_entries_select_member on public.khata_entries;
create policy khata_entries_select_member
  on public.khata_entries
  for select
  to authenticated
  using (public.is_store_member(store_id));
