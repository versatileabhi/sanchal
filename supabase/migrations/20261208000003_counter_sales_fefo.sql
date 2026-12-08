-- Slice 3: Quick Sale (counter_sales, counter_sale_items) and atomic FEFO batch allocation
-- Canonical specification: Sanchal_Project_Blueprint.md Sections 4.B, 5.1, 6, 9.2-9.3, 10.2

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.counter_sales (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  sale_number text not null check (char_length(btrim(sale_number)) > 0),
  status text not null default 'COMPLETED'
    check (status in ('COMPLETED', 'VOIDED')),
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  discount_total numeric(12, 2) not null default 0
    check (discount_total >= 0 and discount_total <= subtotal),
  grand_total numeric(12, 2) not null check (grand_total >= 0),
  payment_mode text not null
    check (payment_mode in ('CASH', 'UPI', 'KHATA')),
  payment_status text not null
    check (
      payment_status in (
        'CASH_RECEIVED',
        'INITIATED',
        'MERCHANT_MARKED_RECEIVED',
        'VERIFIED',
        'FAILED'
      )
    ),
  customer_id uuid,
  actor_profile_id uuid not null references public.profiles(id) on delete restrict,
  idempotency_key text not null check (char_length(btrim(idempotency_key)) > 0),
  created_at timestamptz not null default timezone('utc', now()),
  constraint counter_sales_id_store_unique unique (id, store_id),
  constraint counter_sales_store_sale_number_unique unique (store_id, sale_number),
  constraint counter_sales_store_idempotency_unique unique (store_id, idempotency_key),
  constraint counter_sales_khata_requires_customer
    check (payment_mode <> 'KHATA' or customer_id is not null)
);

create table if not exists public.counter_sale_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  counter_sale_id uuid not null,
  product_id uuid not null,
  product_name_snapshot text not null check (char_length(btrim(product_name_snapshot)) > 0),
  base_unit_label_snapshot text not null check (char_length(btrim(base_unit_label_snapshot)) > 0),
  quantity_base_units numeric(14, 3) not null check (quantity_base_units > 0),
  unit_price_snapshot numeric(12, 2) not null check (unit_price_snapshot >= 0),
  line_total numeric(12, 2) not null check (line_total >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  constraint counter_sale_items_sale_same_store_fk
    foreign key (counter_sale_id, store_id)
    references public.counter_sales(id, store_id)
    on delete cascade,
  constraint counter_sale_items_product_same_store_fk
    foreign key (product_id, store_id)
    references public.products(id, store_id)
    on delete restrict
);

-- ---------------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------------

create index if not exists idx_counter_sales_store_created
  on public.counter_sales (store_id, created_at desc);

create index if not exists idx_counter_sale_items_sale
  on public.counter_sale_items (counter_sale_id);

create index if not exists idx_counter_sale_items_store_product
  on public.counter_sale_items (store_id, product_id);

-- ---------------------------------------------------------------------------
-- 3. Reservation-aware availability helper
-- ---------------------------------------------------------------------------

create or replace function public.get_active_reserved_base_units(
  p_store_id uuid,
  p_product_id uuid
)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_reserved numeric := 0;
begin
  -- Supports product-level inventory_reservations when online orders are later added
  if to_regclass('public.inventory_reservations') is not null then
    execute '
      select coalesce(sum(r.quantity_base_units), 0)
      from public.inventory_reservations r
      where r.store_id = $1
        and r.product_id = $2
        and r.status = ''ACTIVE''
        and (r.expires_at is null or r.expires_at > timezone(''utc'', now()))
    '
    into v_reserved
    using p_store_id, p_product_id;
  end if;

  return coalesce(v_reserved, 0::numeric);
end;
$$;

revoke all on function public.get_active_reserved_base_units(uuid, uuid) from public, anon;
grant execute on function public.get_active_reserved_base_units(uuid, uuid) to authenticated;

-- Update get_store_inventory_availability to subtract active product-level reservations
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
declare
  v_ist_today date;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.is_store_member(p_store_id) then
    raise exception 'FORBIDDEN: Store membership is required';
  end if;

  v_ist_today := (timezone('Asia/Kolkata', now()))::date;

  return query
  select
    p.id as product_id,
    p.name as product_name,
    p.base_unit_label,
    p.selling_price,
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
      ) - public.get_active_reserved_base_units(p_store_id, p.id)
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

-- ---------------------------------------------------------------------------
-- 4. Atomic Quick Sale + FEFO Batch Deduction RPC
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
  v_allocations jsonb := '[]'::jsonb;
  v_created_items jsonb := '[]'::jsonb;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER', 'STAFF']) then
    raise exception 'FORBIDDEN: Active store membership is required to record a sale';
  end if;

  if p_payment_mode = 'KHATA' then
    raise exception 'KHATA_DISABLED: Khata payment mode is disabled until full credit and repayment support is enabled';
  end if;

  if p_payment_mode not in ('CASH', 'UPI') then
    raise exception 'INVALID_PAYMENT_MODE: Payment mode must be CASH or UPI';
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

  -- Serialize concurrent replays for the same store + idempotency key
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
  elsif coalesce(p_upi_marked_received, false) then
    -- Merchant-marked received is strictly distinct from provider VERIFIED
    v_payment_status := 'MERCHANT_MARKED_RECEIVED';
  else
    v_payment_status := 'INITIATED';
  end if;

  -- Insert header first with placeholder totals (updated after deterministic line calculation)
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
    null,
    v_uid,
    v_clean_idem
  );

  perform set_config('sanchal.ledger_tx', '1', true);

  -- Process requested items ordered by product_id to prevent multi-product lock deadlocks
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

    -- Lock eligible sellable batches for this product in deterministic FEFO order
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

    -- FEFO batch allocation:
    -- 1. Known valid expiry dates ascending (including DEFAULT_MANUAL if opening expiry known)
    -- 2. No-expiry DEFAULT_MANUAL batch first (oldest opening stock)
    -- 3. Other no-expiry PURCHASE batches by ascending received_at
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

  return jsonb_build_object(
    'sale', to_jsonb(v_sale),
    'items', v_created_items,
    'allocations', v_allocations,
    'idempotentReplay', false
  );
end;
$$;

revoke all on function public.create_counter_sale(
  uuid, jsonb, text, boolean, numeric, uuid, text
) from public, anon;
grant execute on function public.create_counter_sale(
  uuid, jsonb, text, boolean, numeric, uuid, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Row-Level Security (RLS)
-- ---------------------------------------------------------------------------

alter table public.counter_sales enable row level security;
alter table public.counter_sale_items enable row level security;

drop policy if exists counter_sales_select_member on public.counter_sales;
create policy counter_sales_select_member
  on public.counter_sales
  for select
  to authenticated
  using (public.is_store_member(store_id));

drop policy if exists counter_sale_items_select_member on public.counter_sale_items;
create policy counter_sale_items_select_member
  on public.counter_sale_items
  for select
  to authenticated
  using (public.is_store_member(store_id));
