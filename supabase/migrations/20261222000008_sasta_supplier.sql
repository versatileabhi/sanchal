-- Slice 8: Sasta Supplier — Append-Only Invoice-Mined Price Intelligence
-- Automatically populates `public.supplier_price_history` when a `public.purchase_invoices`
-- row transitions from NEEDS_REVIEW to CONFIRMED/VERIFIED, excluding low-confidence (< 0.8) OCR lines.

-- ---------------------------------------------------------------------------
-- 1. Append-Only Supplier Price History Table & Indexes
-- ---------------------------------------------------------------------------

create table if not exists public.supplier_price_history (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  supplier_name text not null check (char_length(btrim(supplier_name)) > 0),
  product_name text not null check (char_length(btrim(product_name)) > 0),
  product_id uuid references public.products(id) on delete set null,
  unit_price_paise bigint not null check (unit_price_paise > 0),
  quantity numeric(14, 3) not null check (quantity > 0),
  invoice_date date not null,
  invoice_number text,
  ocr_confidence numeric(3, 2) check (ocr_confidence >= 0 and ocr_confidence <= 1),
  source_invoice_id uuid references public.purchase_invoices(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_supplier_price_history_store_product_date
  on public.supplier_price_history (store_id, product_id, invoice_date);

create index if not exists idx_supplier_price_history_store_supplier
  on public.supplier_price_history (store_id, supplier_name);

create unique index if not exists idx_supplier_price_history_invoice_product_unique
  on public.supplier_price_history (source_invoice_id, product_name, unit_price_paise)
  where source_invoice_id is not null;

-- Append-only enforcement (allows demo reset strictly under sanchal.demo_reset = '1')
create or replace function public.prevent_supplier_price_history_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('sanchal.demo_reset', true) = '1' then
    return old;
  end if;
  raise exception 'IMMUTABLE_PRICE_HISTORY: supplier_price_history is append-only and cannot be updated or deleted';
end;
$$;

drop trigger if exists trg_supplier_price_history_immutable on public.supplier_price_history;
create trigger trg_supplier_price_history_immutable
  before update or delete on public.supplier_price_history
  for each row execute function public.prevent_supplier_price_history_mutation();

-- ---------------------------------------------------------------------------
-- 2. RLS (Select-Only for Store Members; Populated by Verified Invoice Trigger)
-- ---------------------------------------------------------------------------

alter table public.supplier_price_history enable row level security;

drop policy if exists supplier_price_history_select_member on public.supplier_price_history;
create policy supplier_price_history_select_member
  on public.supplier_price_history
  for select
  to authenticated
  using (public.is_store_member(store_id));

-- ---------------------------------------------------------------------------
-- 3. Trigger: Populate Price History on NEEDS_REVIEW -> CONFIRMED/VERIFIED
-- ---------------------------------------------------------------------------

create or replace function public.populate_supplier_price_history_on_confirm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supplier_name text;
  v_invoice_date date;
  v_line record;
  v_unit_price_paise bigint;
  v_qty numeric(14, 3);
  v_prod_name text;
begin
  if old.status <> 'NEEDS_REVIEW' or new.status not in ('CONFIRMED', 'VERIFIED') then
    return new;
  end if;

  if new.supplier_id is not null then
    select s.name
    into v_supplier_name
    from public.suppliers s
    where s.id = new.supplier_id
      and s.store_id = new.store_id;
  end if;

  v_supplier_name := coalesce(
    nullif(btrim(v_supplier_name), ''),
    nullif(btrim(new.supplier_name_extracted), ''),
    'Unknown Supplier'
  );
  v_invoice_date := coalesce(new.invoice_date, (timezone('Asia/Kolkata', now()))::date);

  for v_line in
    select
      pil.*,
      p.name as catalog_product_name
    from public.purchase_invoice_lines pil
    left join public.products p
      on p.id = pil.matched_product_id
     and p.store_id = pil.store_id
    where pil.invoice_id = new.id
      and pil.store_id = new.store_id
      and pil.review_status <> 'REJECTED'
      and pil.confidence is not null
      and pil.confidence >= 0.80
  loop
    v_qty := coalesce(v_line.quantity_base_units, v_line.quantity_purchased);
    if v_qty is null or v_qty <= 0 then
      continue;
    end if;

    if v_line.inventory_cost_per_base_unit is not null and v_line.inventory_cost_per_base_unit > 0 then
      v_unit_price_paise := round(v_line.inventory_cost_per_base_unit * 100)::bigint;
    elsif v_line.line_total_payable is not null and v_line.line_total_payable > 0 then
      v_unit_price_paise := round((v_line.line_total_payable / v_qty) * 100)::bigint;
    elsif v_line.unit_rate_ex_tax is not null and v_line.unit_rate_ex_tax > 0 then
      v_unit_price_paise := round(v_line.unit_rate_ex_tax * 100)::bigint;
    else
      continue;
    end if;

    if v_unit_price_paise <= 0 then
      continue;
    end if;

    v_prod_name := coalesce(
      nullif(btrim(v_line.catalog_product_name), ''),
      nullif(btrim(v_line.proposed_product_name), ''),
      btrim(v_line.raw_description)
    );

    insert into public.supplier_price_history (
      store_id,
      supplier_name,
      product_name,
      product_id,
      unit_price_paise,
      quantity,
      invoice_date,
      invoice_number,
      ocr_confidence,
      source_invoice_id
    )
    values (
      new.store_id,
      v_supplier_name,
      v_prod_name,
      v_line.matched_product_id,
      v_unit_price_paise,
      v_qty,
      v_invoice_date,
      new.invoice_number,
      round(v_line.confidence::numeric, 2),
      new.id
    )
    on conflict do nothing;
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_purchase_invoices_populate_price_history on public.purchase_invoices;
create trigger trg_purchase_invoices_populate_price_history
  after update of status on public.purchase_invoices
  for each row execute function public.populate_supplier_price_history_on_confirm();
