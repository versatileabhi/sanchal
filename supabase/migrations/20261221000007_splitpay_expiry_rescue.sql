-- Slice 7: SplitPay (mixed payment allocations), Expiry Rescue (batch_clearance_offers),
-- and immutable discount/clearance snapshots on counter_sales & counter_sale_items.

-- ---------------------------------------------------------------------------
-- 1. Extend counter_sales & counter_sale_items for SplitPay & Clearance
-- ---------------------------------------------------------------------------

alter table public.counter_sales
  drop constraint if exists counter_sales_payment_mode_check;

alter table public.counter_sales
  add constraint counter_sales_payment_mode_check
  check (payment_mode in ('CASH', 'UPI', 'KHATA', 'SPLIT'));

alter table public.counter_sales
  drop constraint if exists counter_sales_khata_requires_customer;

alter table public.counter_sales
  add column if not exists payment_allocations jsonb not null default '[]'::jsonb,
  add column if not exists original_subtotal numeric(12, 2),
  add column if not exists clearance_discount_total numeric(12, 2) not null default 0;

alter table public.counter_sale_items
  add column if not exists original_unit_price_snapshot numeric(12, 2),
  add column if not exists discount_amount numeric(12, 2) not null default 0,
  add column if not exists clearance_offer_id uuid,
  add column if not exists batch_id uuid;

create table if not exists public.counter_sale_payments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  counter_sale_id uuid not null,
  payment_mode text not null check (payment_mode in ('CASH', 'UPI', 'KHATA')),
  amount numeric(12, 2) not null check (amount > 0),
  amount_paise bigint not null check (amount_paise > 0),
  payment_status text not null check (
    payment_status in (
      'CASH_RECEIVED',
      'INITIATED',
      'MERCHANT_MARKED_RECEIVED',
      'VERIFIED',
      'KHATA_RECORDED',
      'FAILED'
    )
  ),
  customer_id uuid,
  created_at timestamptz not null default timezone('utc', now()),
  constraint counter_sale_payments_sale_fk
    foreign key (counter_sale_id, store_id)
    references public.counter_sales(id, store_id)
    on delete cascade,
  constraint counter_sale_payments_customer_fk
    foreign key (customer_id, store_id)
    references public.customers(id, store_id)
    on delete restrict,
  constraint counter_sale_payments_unique_mode_per_sale
    unique (counter_sale_id, payment_mode)
);

create index if not exists idx_counter_sale_payments_sale
  on public.counter_sale_payments (store_id, counter_sale_id);

alter table public.counter_sale_payments enable row level security;

drop policy if exists counter_sale_payments_select_member on public.counter_sale_payments;
create policy counter_sale_payments_select_member
  on public.counter_sale_payments
  for select
  to authenticated
  using (public.is_store_member(store_id));

-- ---------------------------------------------------------------------------
-- 2. Expiry Rescue: Merchant-Approved Batch Clearance Offers
-- ---------------------------------------------------------------------------

create table if not exists public.batch_clearance_offers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id uuid not null,
  batch_id uuid not null,
  discount_percent numeric(5, 2) not null check (discount_percent > 0 and discount_percent <= 80),
  original_unit_price numeric(12, 2) not null check (original_unit_price >= 0),
  clearance_unit_price numeric(12, 2) not null check (clearance_unit_price >= 0),
  max_quantity_base_units numeric(14, 3),
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'PAUSED', 'EXPIRED', 'DEPLETED')),
  expires_on date,
  approved_by_profile_id uuid not null references public.profiles(id) on delete restrict,
  approved_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint batch_clearance_offers_product_fk
    foreign key (product_id, store_id)
    references public.products(id, store_id)
    on delete cascade,
  constraint batch_clearance_offers_batch_fk
    foreign key (batch_id, store_id)
    references public.inventory_batches(id, store_id)
    on delete cascade
);

create unique index if not exists idx_batch_clearance_active_unique
  on public.batch_clearance_offers (store_id, batch_id)
  where status = 'ACTIVE';

create index if not exists idx_batch_clearance_store_status
  on public.batch_clearance_offers (store_id, status);

drop trigger if exists trg_batch_clearance_offers_updated_at on public.batch_clearance_offers;
create trigger trg_batch_clearance_offers_updated_at
  before update on public.batch_clearance_offers
  for each row execute function public.set_updated_at();

alter table public.batch_clearance_offers enable row level security;

drop policy if exists batch_clearance_offers_select_member on public.batch_clearance_offers;
create policy batch_clearance_offers_select_member
  on public.batch_clearance_offers
  for select
  to authenticated
  using (public.is_store_member(store_id));

drop policy if exists batch_clearance_offers_write_manager on public.batch_clearance_offers;
create policy batch_clearance_offers_write_manager
  on public.batch_clearance_offers
  for all
  to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']))
  with check (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

-- ---------------------------------------------------------------------------
-- 3. Update create_counter_sale RPC for SplitPay + Batch Clearance Revalidation
-- ---------------------------------------------------------------------------

create or replace function public.create_counter_sale(
  p_store_id uuid,
  p_items jsonb,
  p_payment_mode text,
  p_upi_marked_received boolean default false,
  p_discount_total numeric default 0,
  p_customer_id uuid default null,
  p_idempotency_key text default null,
  p_payment_allocations jsonb default null,
  p_clearance_offers jsonb default null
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
  v_original_subtotal numeric(12, 2) := 0;
  v_subtotal numeric(12, 2) := 0;
  v_clearance_discount_total numeric(12, 2) := 0;
  v_discount numeric(12, 2);
  v_grand_total numeric(12, 2);
  v_grand_paise bigint;
  v_item_input jsonb;
  v_product_id uuid;
  v_requested_batch_id uuid;
  v_clearance_offer_id uuid;
  v_qty_requested numeric(14, 3);
  v_product public.products;
  v_offer public.batch_clearance_offers;
  v_effective_unit_price numeric(12, 2);
  v_item_discount numeric(12, 2);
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
  v_alloc jsonb;
  v_alloc_mode text;
  v_alloc_paise bigint;
  v_alloc_amount numeric(12, 2);
  v_alloc_upi_marked boolean;
  v_alloc_status text;
  v_alloc_sum_paise bigint := 0;
  v_khata_paise bigint := 0;
  v_upi_paise bigint := 0;
  v_upi_confirmed boolean := false;
  v_normalized_allocations jsonb := '[]'::jsonb;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER', 'STAFF']) then
    raise exception 'FORBIDDEN: Active store membership is required to record a sale';
  end if;

  if p_payment_mode not in ('CASH', 'UPI', 'KHATA', 'SPLIT') then
    raise exception 'INVALID_PAYMENT_MODE: Payment mode must be CASH, UPI, KHATA, or SPLIT';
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

  -- Validate single KHATA customer up front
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

  -- Pre-validate SplitPay allocations when payment_mode = 'SPLIT'
  if p_payment_mode = 'SPLIT' then
    if p_payment_allocations is null or jsonb_typeof(p_payment_allocations) <> 'array' or jsonb_array_length(p_payment_allocations) = 0 then
      raise exception 'INVALID_SPLIT_ALLOCATIONS: SplitPay requires non-empty payment allocations';
    end if;

    for v_alloc in select value from jsonb_array_elements(p_payment_allocations) as elem(value)
    loop
      v_alloc_mode := v_alloc ->> 'paymentMode';
      v_alloc_paise := coalesce((v_alloc ->> 'amountPaise')::bigint, 0);
      v_alloc_upi_marked := coalesce((v_alloc ->> 'upiMarkedReceived')::boolean, false);

      if v_alloc_mode not in ('CASH', 'UPI', 'KHATA') then
        raise exception 'INVALID_SPLIT_ALLOCATIONS: Unsupported split payment mode %', v_alloc_mode;
      end if;
      if v_alloc_paise <= 0 then
        raise exception 'INVALID_SPLIT_ALLOCATIONS: Allocation amountPaise must be strictly positive';
      end if;

      v_alloc_sum_paise := v_alloc_sum_paise + v_alloc_paise;
      if v_alloc_mode = 'KHATA' then
        v_khata_paise := v_khata_paise + v_alloc_paise;
      elsif v_alloc_mode = 'UPI' then
        v_upi_paise := v_upi_paise + v_alloc_paise;
        v_upi_confirmed := v_alloc_upi_marked;
      end if;
    end loop;

    if v_upi_paise > 0 and not v_upi_confirmed then
      raise exception 'UPI_CONFIRMATION_REQUIRED: Confirm UPI allocation receipt (MERCHANT_MARKED_RECEIVED) before finalizing SplitPay';
    end if;

    if v_khata_paise > 0 then
      if p_customer_id is null then
        raise exception 'CUSTOMER_REQUIRED_FOR_KHATA: Select a same-store customer for SplitPay Khata allocation';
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
  end if;

  v_ist_today := (timezone('Asia/Kolkata', now()))::date;
  v_sale_id := gen_random_uuid();
  v_sale_number := 'QS-' || to_char(timezone('Asia/Kolkata', now()), 'YYYYMMDD') || '-' || upper(substr(replace(v_sale_id::text, '-', ''), 1, 6));

  if p_payment_mode = 'CASH' then
    v_payment_status := 'CASH_RECEIVED';
  elsif p_payment_mode = 'KHATA' then
    v_payment_status := 'KHATA_RECORDED';
  elsif p_payment_mode = 'SPLIT' then
    if v_upi_paise > 0 then
      v_payment_status := 'MERCHANT_MARKED_RECEIVED';
    elsif v_khata_paise > 0 then
      v_payment_status := 'KHATA_RECORDED';
    else
      v_payment_status := 'CASH_RECEIVED';
    end if;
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
    case when p_payment_mode = 'KHATA' or (p_payment_mode = 'SPLIT' and v_khata_paise > 0) then p_customer_id else null end,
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
    v_clearance_offer_id := nullif(v_item_input ->> 'clearanceOfferId', '')::uuid;
    v_requested_batch_id := nullif(v_item_input ->> 'batchId', '')::uuid;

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

    v_effective_unit_price := v_product.selling_price;
    v_item_discount := 0;

    -- Revalidate batch-specific Expiry Rescue clearance offer if provided
    if v_clearance_offer_id is not null then
      select *
      into v_offer
      from public.batch_clearance_offers o
      where o.id = v_clearance_offer_id
        and o.store_id = p_store_id
        and o.product_id = v_product.id
        and o.status = 'ACTIVE'
      for update;

      if not found then
        raise exception 'CLEARANCE_OFFER_INVALID: Batch clearance offer is inactive or does not match product';
      end if;

      v_requested_batch_id := v_offer.batch_id;
      v_effective_unit_price := v_offer.clearance_unit_price;
      v_item_discount := round((v_product.selling_price - v_offer.clearance_unit_price) * v_qty_requested, 2);
      if v_item_discount < 0 then
        v_item_discount := 0;
      end if;
    end if;

    if v_requested_batch_id is not null then
      select coalesce(sum(b.quantity_on_hand), 0)
      into v_eligible_on_hand
      from public.inventory_batches b
      where b.store_id = p_store_id
        and b.product_id = v_product.id
        and b.id = v_requested_batch_id
        and b.status = 'ACTIVE'
        and (b.expiry_date is null or b.expiry_date >= v_ist_today)
        and b.quantity_on_hand > 0;
    else
      select coalesce(sum(b.quantity_on_hand), 0)
      into v_eligible_on_hand
      from public.inventory_batches b
      where b.store_id = p_store_id
        and b.product_id = v_product.id
        and b.status = 'ACTIVE'
        and (b.expiry_date is null or b.expiry_date >= v_ist_today)
        and b.quantity_on_hand > 0;
    end if;

    v_reserved := public.get_active_reserved_base_units(p_store_id, v_product.id);
    v_available := greatest(0::numeric, v_eligible_on_hand - v_reserved);

    if v_available < v_qty_requested then
      raise exception 'INSUFFICIENT_STOCK: Requested % % of %, but only % available',
        v_qty_requested, v_product.base_unit_label, v_product.name, v_available;
    end if;

    v_original_subtotal := v_original_subtotal + round(v_qty_requested * v_product.selling_price, 2);
    v_clearance_discount_total := v_clearance_discount_total + v_item_discount;
    v_line_total := round(v_qty_requested * v_effective_unit_price, 2);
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
      original_unit_price_snapshot,
      discount_amount,
      clearance_offer_id,
      batch_id,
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
      v_effective_unit_price,
      v_product.selling_price,
      v_item_discount,
      v_clearance_offer_id,
      v_requested_batch_id,
      v_line_total
    );

    v_created_items := v_created_items || jsonb_build_object(
      'id', v_item_id,
      'productId', v_product.id,
      'productName', v_product.name,
      'baseUnitLabel', v_product.base_unit_label,
      'quantityBaseUnits', v_qty_requested,
      'unitPrice', v_effective_unit_price,
      'originalUnitPrice', v_product.selling_price,
      'discountAmount', v_item_discount,
      'clearanceOfferId', v_clearance_offer_id,
      'batchId', v_requested_batch_id,
      'lineTotal', v_line_total
    );

    v_remaining := v_qty_requested;

    for v_batch in
      select *
      from public.inventory_batches b
      where b.store_id = p_store_id
        and b.product_id = v_product.id
        and (v_requested_batch_id is null or b.id = v_requested_batch_id)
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
        case when v_clearance_offer_id is not null then 'Clearance Quick Sale ' || v_sale_number else 'Quick Sale ' || v_sale_number end,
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
  v_grand_paise := round(v_grand_total * 100)::bigint;

  if p_payment_mode = 'SPLIT' then
    if v_alloc_sum_paise <> v_grand_paise then
      raise exception 'ALLOCATION_MISMATCH: SplitPay allocations (% paise) must equal grand total (% paise)',
        v_alloc_sum_paise, v_grand_paise;
    end if;

    for v_alloc in select value from jsonb_array_elements(p_payment_allocations) as elem(value)
    loop
      v_alloc_mode := v_alloc ->> 'paymentMode';
      v_alloc_paise := (v_alloc ->> 'amountPaise')::bigint;
      v_alloc_amount := round(v_alloc_paise / 100.0, 2);
      v_alloc_upi_marked := coalesce((v_alloc ->> 'upiMarkedReceived')::boolean, false);

      if v_alloc_mode = 'CASH' then
        v_alloc_status := 'CASH_RECEIVED';
      elsif v_alloc_mode = 'KHATA' then
        v_alloc_status := 'KHATA_RECORDED';
      elsif v_alloc_upi_marked then
        v_alloc_status := 'MERCHANT_MARKED_RECEIVED';
      else
        v_alloc_status := 'INITIATED';
      end if;

      insert into public.counter_sale_payments (
        store_id,
        counter_sale_id,
        payment_mode,
        amount,
        amount_paise,
        payment_status,
        customer_id
      )
      values (
        p_store_id,
        v_sale_id,
        v_alloc_mode,
        v_alloc_amount,
        v_alloc_paise,
        v_alloc_status,
        case when v_alloc_mode = 'KHATA' then p_customer_id else null end
      );

      v_normalized_allocations := v_normalized_allocations || jsonb_build_object(
        'paymentMode', v_alloc_mode,
        'amountPaise', v_alloc_paise,
        'amount', v_alloc_amount,
        'paymentStatus', v_alloc_status
      );
    end loop;
  end if;

  update public.counter_sales
  set
    subtotal = v_subtotal,
    original_subtotal = v_original_subtotal,
    clearance_discount_total = v_clearance_discount_total,
    discount_total = v_discount,
    grand_total = v_grand_total,
    payment_allocations = v_normalized_allocations
  where id = v_sale_id
  returning * into v_sale;

  -- Post ONLY the credit allocation to Khata atomically
  if p_payment_mode = 'KHATA' and v_grand_total > 0 then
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
  elsif p_payment_mode = 'SPLIT' and v_khata_paise > 0 then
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
      round(v_khata_paise / 100.0, 2),
      v_sale_id,
      'SplitPay credit share ' || v_sale_number,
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
$$$;

revoke all on function public.create_counter_sale(
  uuid, jsonb, text, boolean, numeric, uuid, text, jsonb, jsonb
) from public, anon;
grant execute on function public.create_counter_sale(
  uuid, jsonb, text, boolean, numeric, uuid, text, jsonb, jsonb
) to authenticated;
