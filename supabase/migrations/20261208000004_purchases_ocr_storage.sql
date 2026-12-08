-- Slice 4: Private invoice storage bucket, suppliers, purchase_invoices, ocr_jobs, purchase_invoice_lines, purchases
-- Canonical specification: Sanchal_Project_Blueprint.md Sections 4.C, 7.2, 9.2, 10.3, 11.5, 12.2

-- ---------------------------------------------------------------------------
-- 1. Private Storage Bucket & Access Policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'invoices',
  'invoices',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

-- Helper validating UUID path prefix `<store_id>/...` before casting
create or replace function public.can_access_invoice_object(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() is not null
    and (storage.foldername(object_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.has_store_role(
      ((storage.foldername(object_name))[1])::uuid,
      array['OWNER', 'MANAGER']
    );
$$;

revoke all on function public.can_access_invoice_object(text) from public, anon;
grant execute on function public.can_access_invoice_object(text) to authenticated;

drop policy if exists invoices_bucket_select_manager on storage.objects;
create policy invoices_bucket_select_manager
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'invoices'
    and public.can_access_invoice_object(name)
  );

drop policy if exists invoices_bucket_insert_manager on storage.objects;
create policy invoices_bucket_insert_manager
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'invoices'
    and public.can_access_invoice_object(name)
  );

drop policy if exists invoices_bucket_delete_manager on storage.objects;
create policy invoices_bucket_delete_manager
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'invoices'
    and public.can_access_invoice_object(name)
  );

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(btrim(name)) > 0),
  phone text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint suppliers_id_store_unique unique (id, store_id)
);

create table if not exists public.purchase_invoices (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  supplier_id uuid,
  supplier_name_extracted text,
  invoice_number text,
  invoice_date date,
  storage_path text not null check (char_length(btrim(storage_path)) > 0),
  original_mime_type text not null,
  file_size_bytes integer not null check (file_size_bytes > 0 and file_size_bytes <= 5242880),
  raw_extraction jsonb,
  subtotal numeric(12, 2),
  tax_total numeric(12, 2),
  charges_total numeric(12, 2),
  discount_total numeric(12, 2),
  grand_total numeric(12, 2),
  totals_mismatch_warning boolean not null default false,
  status text not null default 'UPLOADED'
    check (
      status in (
        'UPLOADED',
        'PROCESSING',
        'NEEDS_REVIEW',
        'CONFIRMED',
        'FAILED',
        'REJECTED'
      )
    ),
  idempotency_key text,
  created_by uuid not null references public.profiles(id) on delete restrict,
  confirmed_by uuid references public.profiles(id) on delete restrict,
  confirmed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint purchase_invoices_id_store_unique unique (id, store_id),
  constraint purchase_invoices_supplier_same_store_fk
    foreign key (supplier_id, store_id)
    references public.suppliers(id, store_id)
    on delete set null (supplier_id)
);

create table if not exists public.ocr_jobs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  invoice_id uuid not null,
  status text not null default 'QUEUED'
    check (status in ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 3 check (max_attempts >= 1),
  run_after timestamptz not null default timezone('utc', now()),
  locked_until timestamptz,
  processor_request_id text,
  last_error_code text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint ocr_jobs_invoice_same_store_fk
    foreign key (invoice_id, store_id)
    references public.purchase_invoices(id, store_id)
    on delete cascade
);

create table if not exists public.purchase_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  invoice_id uuid not null,
  line_number integer not null check (line_number >= 1),
  raw_description text not null check (char_length(btrim(raw_description)) > 0),
  matched_product_id uuid,
  proposed_product_name text,
  proposed_selling_price numeric(12, 2)
    check (proposed_selling_price is null or proposed_selling_price >= 0),
  proposed_reorder_level numeric(14, 3)
    check (proposed_reorder_level is null or proposed_reorder_level >= 0),
  quantity_purchased numeric(14, 3)
    check (quantity_purchased is null or quantity_purchased > 0),
  purchase_unit_label text,
  units_per_purchase_unit numeric(14, 3)
    check (units_per_purchase_unit is null or units_per_purchase_unit > 0),
  base_unit_label text,
  quantity_base_units numeric(14, 3)
    check (quantity_base_units is null or quantity_base_units > 0),
  unit_rate_ex_tax numeric(12, 4),
  tax_rate_percent numeric(6, 3),
  tax_amount numeric(12, 2),
  line_net_amount numeric(12, 2),
  line_total_payable numeric(12, 2),
  inventory_cost_per_base_unit numeric(12, 4)
    check (inventory_cost_per_base_unit is null or inventory_cost_per_base_unit >= 0),
  mrp numeric(12, 2) check (mrp is null or mrp >= 0),
  batch_code text,
  expiry_date date,
  confidence numeric(4, 3),
  review_status text not null default 'NEEDS_REVIEW'
    check (review_status in ('ACCEPTED', 'EDITED', 'REJECTED', 'NEEDS_REVIEW')),
  warnings jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint purchase_invoice_lines_invoice_same_store_fk
    foreign key (invoice_id, store_id)
    references public.purchase_invoices(id, store_id)
    on delete cascade,
  constraint purchase_invoice_lines_product_same_store_fk
    foreign key (matched_product_id, store_id)
    references public.products(id, store_id)
    on delete set null (matched_product_id),
  constraint purchase_invoice_lines_invoice_line_unique
    unique (invoice_id, line_number)
);

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  supplier_id uuid,
  invoice_id uuid unique,
  purchase_date date not null default current_date,
  subtotal numeric(12, 2) not null default 0,
  tax_total numeric(12, 2) not null default 0,
  charges_total numeric(12, 2) not null default 0,
  discount_total numeric(12, 2) not null default 0,
  grand_total numeric(12, 2) not null default 0,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  constraint purchases_id_store_unique unique (id, store_id),
  constraint purchases_supplier_same_store_fk
    foreign key (supplier_id, store_id)
    references public.suppliers(id, store_id)
    on delete set null (supplier_id),
  constraint purchases_invoice_same_store_fk
    foreign key (invoice_id, store_id)
    references public.purchase_invoices(id, store_id)
    on delete restrict
);

-- Link inventory_batches.source_purchase_id cleanly to purchases
do $$
begin
  if not exists (
    select 1
    from information_schema.table_constraints
    where constraint_schema = 'public'
      and table_name = 'inventory_batches'
      and constraint_name = 'inventory_batches_purchase_same_store_fk'
  ) then
    alter table public.inventory_batches
      add constraint inventory_batches_purchase_same_store_fk
      foreign key (source_purchase_id, store_id)
      references public.purchases(id, store_id)
      on delete restrict;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Indexes & Triggers
-- ---------------------------------------------------------------------------

create index if not exists idx_suppliers_store_name
  on public.suppliers (store_id, name);

create index if not exists idx_purchase_invoices_store_status_created
  on public.purchase_invoices (store_id, status, created_at desc);

create unique index if not exists idx_purchase_invoices_store_idempotency
  on public.purchase_invoices (store_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_ocr_jobs_store_invoice_created
  on public.ocr_jobs (store_id, invoice_id, created_at desc);

create unique index if not exists idx_ocr_jobs_one_active_per_invoice
  on public.ocr_jobs (invoice_id)
  where status in ('QUEUED', 'PROCESSING');

create index if not exists idx_purchase_invoice_lines_invoice
  on public.purchase_invoice_lines (invoice_id, line_number);

create index if not exists idx_purchases_store_date
  on public.purchases (store_id, purchase_date desc, created_at desc);

drop trigger if exists trg_suppliers_set_updated_at on public.suppliers;
create trigger trg_suppliers_set_updated_at
  before update on public.suppliers
  for each row execute function public.set_updated_at();

drop trigger if exists trg_purchase_invoices_set_updated_at on public.purchase_invoices;
create trigger trg_purchase_invoices_set_updated_at
  before update on public.purchase_invoices
  for each row execute function public.set_updated_at();

drop trigger if exists trg_ocr_jobs_set_updated_at on public.ocr_jobs;
create trigger trg_ocr_jobs_set_updated_at
  before update on public.ocr_jobs
  for each row execute function public.set_updated_at();

drop trigger if exists trg_purchase_invoice_lines_set_updated_at on public.purchase_invoice_lines;
create trigger trg_purchase_invoice_lines_set_updated_at
  before update on public.purchase_invoice_lines
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Guarded Transactional RPCs (SECURITY DEFINER + search_path = '')
-- ---------------------------------------------------------------------------

create or replace function public.enqueue_invoice_ocr_job(
  p_store_id uuid,
  p_invoice_id uuid
)
returns public.ocr_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_invoice public.purchase_invoices;
  v_job public.ocr_jobs;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER']) then
    raise exception 'FORBIDDEN: Only store owners or managers can run invoice OCR';
  end if;

  select *
  into v_invoice
  from public.purchase_invoices pi
  where pi.id = p_invoice_id
    and pi.store_id = p_store_id
  for update;

  if not found then
    raise exception 'INVOICE_NOT_FOUND: Invoice not found in this store';
  end if;

  if v_invoice.status in ('CONFIRMED', 'REJECTED') then
    raise exception 'INVOICE_FINALIZED: Cannot extract a % invoice', v_invoice.status;
  end if;

  select *
  into v_job
  from public.ocr_jobs oj
  where oj.invoice_id = p_invoice_id
    and oj.store_id = p_store_id
    and oj.status in ('QUEUED', 'PROCESSING')
  limit 1;

  if found then
    return v_job;
  end if;

  insert into public.ocr_jobs (
    store_id,
    invoice_id,
    status,
    attempt_count,
    max_attempts
  )
  values (
    p_store_id,
    p_invoice_id,
    'QUEUED',
    0,
    3
  )
  returning * into v_job;

  update public.purchase_invoices
  set status = 'PROCESSING'
  where id = p_invoice_id;

  return v_job;
end;
$$;

revoke all on function public.enqueue_invoice_ocr_job(uuid, uuid) from public, anon;
grant execute on function public.enqueue_invoice_ocr_job(uuid, uuid) to authenticated;

create or replace function public.claim_ocr_job(
  p_store_id uuid,
  p_job_id uuid,
  p_processor_request_id text,
  p_lease_seconds integer default 55
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_job public.ocr_jobs;
  v_invoice public.purchase_invoices;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER']) then
    raise exception 'FORBIDDEN: Only store owners or managers can process OCR jobs';
  end if;

  select *
  into v_job
  from public.ocr_jobs oj
  where oj.id = p_job_id
    and oj.store_id = p_store_id
  for update;

  if not found then
    raise exception 'OCR_JOB_NOT_FOUND: OCR job not found';
  end if;

  if v_job.status = 'COMPLETED' then
    return jsonb_build_object(
      'claimed', false,
      'alreadyCompleted', true,
      'job', to_jsonb(v_job)
    );
  end if;

  if v_job.status = 'PROCESSING'
     and v_job.locked_until is not null
     and v_job.locked_until > timezone('utc', now()) then
    raise exception 'OCR_JOB_LEASE_ACTIVE: OCR job is already being processed';
  end if;

  if v_job.attempt_count >= v_job.max_attempts then
    raise exception 'OCR_JOB_MAX_ATTEMPTS: OCR job reached maximum retry attempts';
  end if;

  update public.ocr_jobs
  set
    status = 'PROCESSING',
    attempt_count = attempt_count + 1,
    locked_until = timezone('utc', now()) + make_interval(secs => greatest(10, least(120, p_lease_seconds))),
    processor_request_id = p_processor_request_id,
    last_error_code = null
  where id = v_job.id
  returning * into v_job;

  update public.purchase_invoices
  set status = 'PROCESSING'
  where id = v_job.invoice_id
    and status not in ('CONFIRMED', 'REJECTED')
  returning * into v_invoice;

  return jsonb_build_object(
    'claimed', true,
    'alreadyCompleted', false,
    'job', to_jsonb(v_job),
    'invoice', to_jsonb(v_invoice)
  );
end;
$$;

revoke all on function public.claim_ocr_job(uuid, uuid, text, integer) from public, anon;
grant execute on function public.claim_ocr_job(uuid, uuid, text, integer) to authenticated;

create or replace function public.complete_ocr_job_success(
  p_store_id uuid,
  p_job_id uuid,
  p_processor_request_id text,
  p_raw_extraction jsonb,
  p_supplier_name text default null,
  p_invoice_number text default null,
  p_invoice_date date default null,
  p_subtotal numeric default null,
  p_tax_total numeric default null,
  p_charges_total numeric default null,
  p_discount_total numeric default null,
  p_grand_total numeric default null,
  p_totals_mismatch boolean default false,
  p_lines jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_job public.ocr_jobs;
  v_line jsonb;
  v_line_num integer := 0;
  v_qty_purch numeric(14, 3);
  v_factor numeric(14, 3);
  v_base_qty numeric(14, 3);
  v_payable numeric(12, 2);
  v_inv_cost numeric(12, 4);
  v_matched_product_id uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER']) then
    raise exception 'FORBIDDEN: Store owner or manager role required';
  end if;

  select *
  into v_job
  from public.ocr_jobs oj
  where oj.id = p_job_id
    and oj.store_id = p_store_id
  for update;

  if not found then
    raise exception 'OCR_JOB_NOT_FOUND: OCR job not found';
  end if;

  if v_job.processor_request_id is distinct from p_processor_request_id then
    raise exception 'OCR_JOB_LEASE_MISMATCH: Job lease owner mismatch';
  end if;

  delete from public.purchase_invoice_lines
  where invoice_id = v_job.invoice_id
    and store_id = p_store_id;

  if p_lines is not null and jsonb_typeof(p_lines) = 'array' then
    for v_line in select value from jsonb_array_elements(p_lines) as elem(value) loop
      v_line_num := v_line_num + 1;
      v_qty_purch := (v_line ->> 'quantityPurchased')::numeric(14, 3);
      v_factor := (v_line ->> 'unitsPerPurchaseUnit')::numeric(14, 3);

      -- Deterministic server-side arithmetic only; never trust model arithmetic
      if v_qty_purch is not null and v_qty_purch > 0 and v_factor is not null and v_factor > 0 then
        v_base_qty := round(v_qty_purch * v_factor, 3);
      else
        v_base_qty := null;
      end if;

      v_payable := (v_line ->> 'lineTotalPayable')::numeric(12, 2);
      if v_payable is not null and v_base_qty is not null and v_base_qty > 0 then
        v_inv_cost := round(v_payable / v_base_qty, 4);
      else
        v_inv_cost := null;
      end if;

      v_matched_product_id := nullif(v_line ->> 'matchedProductId', '')::uuid;
      if v_matched_product_id is not null and not exists (
        select 1 from public.products p
        where p.id = v_matched_product_id and p.store_id = p_store_id
      ) then
        v_matched_product_id := null;
      end if;

      insert into public.purchase_invoice_lines (
        store_id,
        invoice_id,
        line_number,
        raw_description,
        matched_product_id,
        proposed_product_name,
        proposed_selling_price,
        quantity_purchased,
        purchase_unit_label,
        units_per_purchase_unit,
        base_unit_label,
        quantity_base_units,
        unit_rate_ex_tax,
        tax_rate_percent,
        tax_amount,
        line_net_amount,
        line_total_payable,
        inventory_cost_per_base_unit,
        mrp,
        batch_code,
        expiry_date,
        confidence,
        review_status,
        warnings
      )
      values (
        p_store_id,
        v_job.invoice_id,
        v_line_num,
        coalesce(nullif(btrim(v_line ->> 'rawDescription'), ''), 'Line ' || v_line_num),
        v_matched_product_id,
        nullif(btrim(coalesce(v_line ->> 'proposedProductName', '')), ''),
        (v_line ->> 'mrp')::numeric(12, 2),
        v_qty_purch,
        nullif(lower(btrim(coalesce(v_line ->> 'purchaseUnitLabel', ''))), ''),
        v_factor,
        nullif(lower(btrim(coalesce(v_line ->> 'baseUnitLabel', ''))), ''),
        v_base_qty,
        (v_line ->> 'unitRateExTax')::numeric(12, 4),
        (v_line ->> 'taxRatePercent')::numeric(6, 3),
        (v_line ->> 'taxAmount')::numeric(12, 2),
        (v_line ->> 'lineNetAmount')::numeric(12, 2),
        v_payable,
        v_inv_cost,
        (v_line ->> 'mrp')::numeric(12, 2),
        nullif(btrim(coalesce(v_line ->> 'batchCode', '')), ''),
        nullif(btrim(coalesce(v_line ->> 'expiryDate', '')), '')::date,
        (v_line ->> 'confidence')::numeric(4, 3),
        'NEEDS_REVIEW',
        coalesce(v_line -> 'warnings', '[]'::jsonb)
      );
    end loop;
  end if;

  update public.purchase_invoices
  set
    raw_extraction = p_raw_extraction,
    supplier_name_extracted = nullif(btrim(coalesce(p_supplier_name, '')), ''),
    invoice_number = nullif(btrim(coalesce(p_invoice_number, '')), ''),
    invoice_date = p_invoice_date,
    subtotal = p_subtotal,
    tax_total = p_tax_total,
    charges_total = p_charges_total,
    discount_total = p_discount_total,
    grand_total = p_grand_total,
    totals_mismatch_warning = coalesce(p_totals_mismatch, false),
    status = 'NEEDS_REVIEW'
  where id = v_job.invoice_id;

  update public.ocr_jobs
  set
    status = 'COMPLETED',
    locked_until = null,
    last_error_code = null
  where id = v_job.id
  returning * into v_job;

  return jsonb_build_object(
    'job', to_jsonb(v_job),
    'invoiceStatus', 'NEEDS_REVIEW'
  );
end;
$$;

revoke all on function public.complete_ocr_job_success(
  uuid, uuid, text, jsonb, text, text, date, numeric, numeric, numeric, numeric, numeric, boolean, jsonb
) from public, anon;
grant execute on function public.complete_ocr_job_success(
  uuid, uuid, text, jsonb, text, text, date, numeric, numeric, numeric, numeric, numeric, boolean, jsonb
) to authenticated;

create or replace function public.fail_ocr_job(
  p_store_id uuid,
  p_job_id uuid,
  p_processor_request_id text,
  p_error_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_job public.ocr_jobs;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER']) then
    raise exception 'FORBIDDEN: Store owner or manager role required';
  end if;

  select *
  into v_job
  from public.ocr_jobs oj
  where oj.id = p_job_id
    and oj.store_id = p_store_id
  for update;

  if not found then
    raise exception 'OCR_JOB_NOT_FOUND: OCR job not found';
  end if;

  if v_job.processor_request_id is distinct from p_processor_request_id then
    raise exception 'OCR_JOB_LEASE_MISMATCH: Job lease owner mismatch';
  end if;

  update public.ocr_jobs
  set
    status = 'FAILED',
    locked_until = null,
    last_error_code = coalesce(nullif(btrim(p_error_code), ''), 'OCR_FAILED')
  where id = v_job.id
  returning * into v_job;

  update public.purchase_invoices
  set status = 'FAILED'
  where id = v_job.invoice_id
    and status not in ('CONFIRMED', 'REJECTED');

  return jsonb_build_object(
    'job', to_jsonb(v_job),
    'invoiceStatus', 'FAILED'
  );
end;
$$;

revoke all on function public.fail_ocr_job(uuid, uuid, text, text) from public, anon;
grant execute on function public.fail_ocr_job(uuid, uuid, text, text) to authenticated;

create or replace function public.confirm_purchase_invoice(
  p_store_id uuid,
  p_invoice_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_clean_idem text;
  v_invoice public.purchase_invoices;
  v_existing_purchase public.purchases;
  v_supplier_id uuid;
  v_purchase_id uuid;
  v_purchase public.purchases;
  v_line public.purchase_invoice_lines;
  v_active_lines_count integer := 0;
  v_product_id uuid;
  v_product public.products;
  v_base_qty numeric(14, 3);
  v_inv_cost numeric(12, 4);
  v_default_selling_price numeric(12, 2);
  v_batch_id uuid;
  v_created_products integer := 0;
  v_created_batches integer := 0;
  v_calc_subtotal numeric(12, 2) := 0;
  v_calc_tax numeric(12, 2) := 0;
  v_calc_grand numeric(12, 2) := 0;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'UNAUTHENTICATED: Authentication is required';
  end if;

  if not public.has_store_role(p_store_id, array['OWNER', 'MANAGER']) then
    raise exception 'FORBIDDEN: Only store owners or managers can confirm purchases';
  end if;

  v_clean_idem := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  if v_clean_idem is null then
    raise exception 'IDEMPOTENCY_KEY_REQUIRED: Idempotency key is required';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_store_id::text || ':invoice_confirm:' || p_invoice_id::text));

  select *
  into v_invoice
  from public.purchase_invoices pi
  where pi.id = p_invoice_id
    and pi.store_id = p_store_id
  for update;

  if not found then
    raise exception 'INVOICE_NOT_FOUND: Invoice not found in this store';
  end if;

  if v_invoice.status = 'CONFIRMED' then
    select *
    into v_existing_purchase
    from public.purchases p
    where p.invoice_id = v_invoice.id
      and p.store_id = p_store_id;

    return jsonb_build_object(
      'purchase', to_jsonb(v_existing_purchase),
      'createdProductsCount', 0,
      'createdBatchesCount', 0,
      'idempotentReplay', true
    );
  end if;

  if v_invoice.status <> 'NEEDS_REVIEW' then
    raise exception 'INVOICE_NOT_REVIEWABLE: Invoice must be in NEEDS_REVIEW state before confirmation';
  end if;

  -- Resolve or create supplier if supplier_name_extracted is present
  v_supplier_id := v_invoice.supplier_id;
  if v_supplier_id is null and v_invoice.supplier_name_extracted is not null then
    select s.id
    into v_supplier_id
    from public.suppliers s
    where s.store_id = p_store_id
      and lower(s.name) = lower(v_invoice.supplier_name_extracted)
    limit 1;

    if v_supplier_id is null then
      insert into public.suppliers (store_id, name)
      values (p_store_id, v_invoice.supplier_name_extracted)
      returning id into v_supplier_id;
    end if;
  end if;

  v_purchase_id := gen_random_uuid();

  insert into public.purchases (
    id,
    store_id,
    supplier_id,
    invoice_id,
    purchase_date,
    subtotal,
    tax_total,
    charges_total,
    discount_total,
    grand_total,
    created_by
  )
  values (
    v_purchase_id,
    p_store_id,
    v_supplier_id,
    v_invoice.id,
    coalesce(v_invoice.invoice_date, (timezone('Asia/Kolkata', now()))::date),
    0,
    0,
    coalesce(v_invoice.charges_total, 0),
    coalesce(v_invoice.discount_total, 0),
    0,
    v_uid
  );

  perform set_config('sanchal.ledger_tx', '1', true);

  for v_line in
    select *
    from public.purchase_invoice_lines pil
    where pil.invoice_id = v_invoice.id
      and pil.store_id = p_store_id
      and pil.review_status <> 'REJECTED'
    order by pil.line_number asc
    for update
  loop
    v_active_lines_count := v_active_lines_count + 1;

    if v_line.quantity_purchased is null or v_line.quantity_purchased <= 0 then
      raise exception 'MISSING_PURCHASE_QUANTITY: Line % is missing purchase quantity', v_line.line_number;
    end if;

    if v_line.units_per_purchase_unit is null or v_line.units_per_purchase_unit <= 0 then
      raise exception 'MISSING_PACK_CONVERSION: Line % requires merchant-verified units_per_purchase_unit before confirmation', v_line.line_number;
    end if;

    if nullif(btrim(coalesce(v_line.base_unit_label, '')), '') is null then
      raise exception 'MISSING_BASE_UNIT: Line % requires a canonical base_unit_label', v_line.line_number;
    end if;

    v_base_qty := round(v_line.quantity_purchased * v_line.units_per_purchase_unit, 3);

    if v_line.line_total_payable is not null then
      v_inv_cost := round(v_line.line_total_payable / v_base_qty, 4);
      v_calc_grand := v_calc_grand + v_line.line_total_payable;
    else
      v_inv_cost := null;
    end if;

    if v_line.line_net_amount is not null then
      v_calc_subtotal := v_calc_subtotal + v_line.line_net_amount;
    end if;
    if v_line.tax_amount is not null then
      v_calc_tax := v_calc_tax + v_line.tax_amount;
    end if;

    v_product_id := v_line.matched_product_id;

    if v_product_id is null then
      if nullif(btrim(coalesce(v_line.proposed_product_name, '')), '') is null then
        raise exception 'MISSING_PRODUCT_MATCH: Line % must match an existing product or specify a new product name', v_line.line_number;
      end if;

      v_default_selling_price := coalesce(
        v_line.proposed_selling_price,
        v_line.mrp,
        round(coalesce(v_inv_cost, 0), 2),
        0
      );

      insert into public.products (
        store_id,
        name,
        normalized_name,
        base_unit_label,
        default_purchase_unit_label,
        default_units_per_purchase_unit,
        selling_price,
        mrp,
        reorder_level
      )
      values (
        p_store_id,
        btrim(v_line.proposed_product_name),
        lower(regexp_replace(btrim(v_line.proposed_product_name), '\s+', ' ', 'g')),
        lower(btrim(v_line.base_unit_label)),
        nullif(lower(btrim(coalesce(v_line.purchase_unit_label, ''))), ''),
        v_line.units_per_purchase_unit,
        v_default_selling_price,
        v_line.mrp,
        v_line.proposed_reorder_level
      )
      returning * into v_product;

      v_product_id := v_product.id;
      v_created_products := v_created_products + 1;

      -- Every new product receives a zero-quantity DEFAULT_MANUAL batch
      insert into public.inventory_batches (
        store_id,
        product_id,
        batch_kind,
        is_default_batch,
        quantity_received_base_units,
        quantity_on_hand,
        mrp,
        status
      )
      values (
        p_store_id,
        v_product_id,
        'DEFAULT_MANUAL',
        true,
        0,
        0,
        v_line.mrp,
        'ACTIVE'
      );
    else
      select *
      into v_product
      from public.products p
      where p.id = v_product_id
        and p.store_id = p_store_id;

      if not found then
        raise exception 'PRODUCT_NOT_FOUND: Matched product on line % does not belong to this store', v_line.line_number;
      end if;
    end if;

    -- Create received PURCHASE batch (never invent batch_code or expiry_date)
    insert into public.inventory_batches (
      store_id,
      product_id,
      batch_kind,
      is_default_batch,
      batch_code,
      expiry_date,
      source_purchase_id,
      quantity_received_base_units,
      quantity_on_hand,
      purchase_cost_per_base_unit,
      mrp,
      status
    )
    values (
      p_store_id,
      v_product_id,
      'PURCHASE',
      false,
      v_line.batch_code,
      v_line.expiry_date,
      v_purchase_id,
      v_base_qty,
      0,
      v_inv_cost,
      v_line.mrp,
      'ACTIVE'
    )
    returning id into v_batch_id;

    v_created_batches := v_created_batches + 1;

    insert into public.stock_ledger (
      store_id,
      product_id,
      batch_id,
      movement_type,
      quantity_delta_base_units,
      unit_cost,
      reference_type,
      reference_id,
      reason,
      actor_profile_id,
      idempotency_key
    )
    values (
      p_store_id,
      v_product_id,
      v_batch_id,
      'PURCHASE',
      v_base_qty,
      v_inv_cost,
      'PURCHASE',
      v_purchase_id,
      'Invoice confirmed ' || coalesce(v_invoice.invoice_number, v_invoice.id::text),
      v_uid,
      v_clean_idem || ':line:' || v_line.id::text
    );

    update public.inventory_batches
    set quantity_on_hand = v_base_qty
    where id = v_batch_id;

    update public.purchase_invoice_lines
    set
      matched_product_id = v_product_id,
      quantity_base_units = v_base_qty,
      inventory_cost_per_base_unit = v_inv_cost,
      review_status = 'ACCEPTED'
    where id = v_line.id;
  end loop;

  if v_active_lines_count = 0 then
    raise exception 'NO_CONFIRMED_LINES: Invoice has no accepted lines to confirm';
  end if;

  update public.purchases
  set
    subtotal = coalesce(v_invoice.subtotal, v_calc_subtotal),
    tax_total = coalesce(v_invoice.tax_total, v_calc_tax),
    grand_total = coalesce(v_invoice.grand_total, v_calc_grand)
  where id = v_purchase_id
  returning * into v_purchase;

  update public.purchase_invoices
  set
    supplier_id = v_supplier_id,
    status = 'CONFIRMED',
    idempotency_key = v_clean_idem,
    confirmed_by = v_uid,
    confirmed_at = timezone('utc', now())
  where id = v_invoice.id;

  return jsonb_build_object(
    'purchase', to_jsonb(v_purchase),
    'createdProductsCount', v_created_products,
    'createdBatchesCount', v_created_batches,
    'idempotentReplay', false
  );
end;
$$;

revoke all on function public.confirm_purchase_invoice(uuid, uuid, text) from public, anon;
grant execute on function public.confirm_purchase_invoice(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Row-Level Security (RLS)
-- ---------------------------------------------------------------------------

alter table public.suppliers enable row level security;
alter table public.purchase_invoices enable row level security;
alter table public.ocr_jobs enable row level security;
alter table public.purchase_invoice_lines enable row level security;
alter table public.purchases enable row level security;

drop policy if exists suppliers_select_member on public.suppliers;
create policy suppliers_select_member
  on public.suppliers for select to authenticated
  using (public.is_store_member(store_id));

drop policy if exists suppliers_manage_manager on public.suppliers;
create policy suppliers_manage_manager
  on public.suppliers for all to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']))
  with check (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

drop policy if exists purchase_invoices_select_manager on public.purchase_invoices;
create policy purchase_invoices_select_manager
  on public.purchase_invoices for select to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

drop policy if exists purchase_invoices_insert_manager on public.purchase_invoices;
create policy purchase_invoices_insert_manager
  on public.purchase_invoices for insert to authenticated
  with check (
    public.has_store_role(store_id, array['OWNER', 'MANAGER'])
    and created_by = auth.uid()
  );

drop policy if exists purchase_invoices_update_manager on public.purchase_invoices;
create policy purchase_invoices_update_manager
  on public.purchase_invoices for update to authenticated
  using (
    public.has_store_role(store_id, array['OWNER', 'MANAGER'])
    and status <> 'CONFIRMED'
  )
  with check (
    public.has_store_role(store_id, array['OWNER', 'MANAGER'])
    and status <> 'CONFIRMED'
  );

drop policy if exists ocr_jobs_select_manager on public.ocr_jobs;
create policy ocr_jobs_select_manager
  on public.ocr_jobs for select to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

drop policy if exists purchase_invoice_lines_select_manager on public.purchase_invoice_lines;
create policy purchase_invoice_lines_select_manager
  on public.purchase_invoice_lines for select to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

drop policy if exists purchase_invoice_lines_update_manager on public.purchase_invoice_lines;
create policy purchase_invoice_lines_update_manager
  on public.purchase_invoice_lines for update to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']))
  with check (public.has_store_role(store_id, array['OWNER', 'MANAGER']));

drop policy if exists purchases_select_manager on public.purchases;
create policy purchases_select_manager
  on public.purchases for select to authenticated
  using (public.has_store_role(store_id, array['OWNER', 'MANAGER']));
