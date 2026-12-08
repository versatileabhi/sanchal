-- SQL verification script for Slice 4 (async OCR job flow, pack conversion, first-invoice onboarding & RLS)
-- Run inside a rolled-back transaction in Supabase SQL Editor or psql.

begin;

insert into auth.users (id, email, raw_user_meta_data)
values
  ('77777777-7777-4777-8777-777777777777', 'owner-ocr-a@example.com', '{"display_name":"Owner OCR A","preferred_language":"en"}'::jsonb),
  ('88888888-8888-4888-8888-888888888888', 'owner-ocr-b@example.com', '{"display_name":"Owner OCR B","preferred_language":"en"}'::jsonb);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);

do $$
declare
  v_store_a public.stores;
  v_invoice_id uuid := gen_random_uuid();
  v_job public.ocr_jobs;
  v_claim jsonb;
  v_confirm jsonb;
  v_replay jsonb;
  v_prod_id uuid;
begin
  v_store_a := public.create_store_with_owner('OCR Kirana', 'ocr-kirana', 'Owner OCR A', 'en');

  insert into public.purchase_invoices (
    id, store_id, storage_path, original_mime_type, file_size_bytes, status, created_by
  ) values (
    v_invoice_id,
    v_store_a.id,
    v_store_a.id::text || '/' || v_invoice_id::text || '/bill.jpg',
    'image/jpeg',
    120000,
    'UPLOADED',
    '77777777-7777-4777-8777-777777777777'
  );

  v_job := public.enqueue_invoice_ocr_job(v_store_a.id, v_invoice_id);
  if v_job.status <> 'QUEUED' then
    raise exception 'OCR_FAIL: expected QUEUED job';
  end if;

  v_claim := public.claim_ocr_job(v_store_a.id, v_job.id, 'req-1', 55);
  if (v_claim ->> 'claimed')::boolean is not true then
    raise exception 'OCR_FAIL: expected job to be claimed';
  end if;

  -- Complete with missing conversion first to prove confirm blocks unknown conversion
  perform public.complete_ocr_job_success(
    v_store_a.id,
    v_job.id,
    'req-1',
    '{}'::jsonb,
    'Example Wholesale',
    'INV-1042',
    current_date,
    1040,
    52,
    0,
    0,
    1092,
    false,
    jsonb_build_array(
      jsonb_build_object(
        'rawDescription', 'Amul Taaza 500 ml',
        'proposedProductName', 'Amul Taaza 500 ml',
        'quantityPurchased', 2,
        'purchaseUnitLabel', 'case',
        'unitsPerPurchaseUnit', null,
        'baseUnitLabel', 'packet',
        'lineNetAmount', 1040,
        'taxAmount', 52,
        'lineTotalPayable', 1092,
        'mrp', 25,
        'warnings', jsonb_build_array('conversion_requires_merchant_review')
      )
    )
  );

  begin
    perform public.confirm_purchase_invoice(v_store_a.id, v_invoice_id, 'confirm-1');
    raise exception 'CONV_FAIL: confirmation should fail when units_per_purchase_unit is null';
  exception
    when others then
      if position('MISSING_PACK_CONVERSION' in sqlerrm) = 0 then
        raise;
      end if;
  end;

  -- Merchant approves 2 cases x 24 = 48 packets
  update public.purchase_invoice_lines
  set units_per_purchase_unit = 24,
      quantity_base_units = 48,
      review_status = 'EDITED'
  where invoice_id = v_invoice_id;

  v_confirm := public.confirm_purchase_invoice(v_store_a.id, v_invoice_id, 'confirm-1');
  if (v_confirm ->> 'createdProductsCount')::integer <> 1 then
    raise exception 'ONBOARD_FAIL: expected 1 new product created from first invoice';
  end if;

  v_replay := public.confirm_purchase_invoice(v_store_a.id, v_invoice_id, 'confirm-1');
  if (v_replay ->> 'idempotentReplay')::boolean is not true then
    raise exception 'IDEMPOTENCY_FAIL: expected idempotentReplay = true';
  end if;

  select id into v_prod_id from public.products where store_id = v_store_a.id limit 1;
  if not exists (
    select 1 from public.inventory_batches
    where product_id = v_prod_id and batch_kind = 'DEFAULT_MANUAL' and quantity_on_hand = 0
  ) then
    raise exception 'BATCH_FAIL: new product missing zero-quantity DEFAULT_MANUAL batch';
  end if;

  if not exists (
    select 1 from public.inventory_batches
    where product_id = v_prod_id and batch_kind = 'PURCHASE' and quantity_on_hand = 48
  ) then
    raise exception 'BATCH_FAIL: expected PURCHASE batch with 48 packets';
  end if;

  -- Switch to User B and assert cross-store invoice access is denied
  perform set_config('request.jwt.claims', '{"sub":"88888888-8888-4888-8888-888888888888","role":"authenticated"}', true);
  perform public.create_store_with_owner('Other Kirana', 'other-kirana-ocr', 'Owner OCR B', 'en');

  if exists (select 1 from public.purchase_invoices where store_id = v_store_a.id) then
    raise exception 'RLS_FAIL: User B saw Store A invoices';
  end if;
end $$;

rollback;
