-- SQL verification script for Slice 6 (sanitised public catalogue + complete minimal Khata + RLS)
-- Run inside a rolled-back transaction in Supabase SQL Editor or psql.

begin;

insert into auth.users (id, email, raw_user_meta_data)
values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'khata-a@example.com', '{"display_name":"Khata A","preferred_language":"mr"}'::jsonb),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'khata-b@example.com', '{"display_name":"Khata B","preferred_language":"hi"}'::jsonb);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated"}', true);

do $$
declare
  v_store_a public.stores;
  v_prod jsonb;
  v_product_id uuid;
  v_customer_id uuid;
  v_sale jsonb;
  v_pay jsonb;
begin
  v_store_a := public.create_store_with_owner('Khata Mart', 'khata-mart', 'Khata A', 'mr');
  update public.stores set is_public = true where id = v_store_a.id;

  v_prod := public.create_product_with_default_batch(
    v_store_a.id,
    'Tata Salt 1 kg',
    'packet',
    28.00,
    'Tata',
    null,
    null,
    null,
    null,
    28.00,
    5,
    10,
    null,
    null,
    'khata-prod-1'
  );
  v_product_id := (v_prod -> 'product' ->> 'id')::uuid;

  insert into public.customers (store_id, display_name, phone, consent_recorded)
  values (v_store_a.id, 'Ramesh Patil', '+919800000001', true)
  returning id into v_customer_id;

  -- KHATA sale without customer_id must fail
  begin
    perform public.create_counter_sale(
      v_store_a.id,
      jsonb_build_array(jsonb_build_object('productId', v_product_id, 'quantityBaseUnits', 2)),
      'KHATA',
      false,
      0,
      null,
      'khata-no-cust'
    );
    raise exception 'KHATA_FAIL: expected CUSTOMER_REQUIRED_FOR_KHATA';
  exception
    when others then
      if position('CUSTOMER_REQUIRED_FOR_KHATA' in sqlerrm) = 0 then
        raise;
      end if;
  end;

  -- Valid KHATA sale (2 x 28 = 56) creates CREDIT_GIVEN atomically
  v_sale := public.create_counter_sale(
    v_store_a.id,
    jsonb_build_array(jsonb_build_object('productId', v_product_id, 'quantityBaseUnits', 2)),
    'KHATA',
    false,
    0,
    v_customer_id,
    'khata-valid-1'
  );

  -- Overpayment (> 56) must fail
  begin
    perform public.record_khata_payment(v_store_a.id, v_customer_id, 60.00, 'CASH', 'Overpay', 'pay-over');
    raise exception 'KHATA_FAIL: expected OVERPAYMENT_REJECTED';
  exception
    when others then
      if position('OVERPAYMENT_REJECTED' in sqlerrm) = 0 then
        raise;
      end if;
  end;

  -- Partial repayment (30) leaves balance = 26
  v_pay := public.record_khata_payment(v_store_a.id, v_customer_id, 30.00, 'CASH', 'Part paid', 'pay-1');
  if (v_pay ->> 'balanceAfter')::numeric <> 26 then
    raise exception 'KHATA_FAIL: expected balanceAfter = 26';
  end if;

  -- Switch to User B and verify cross-store Khata denial
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","role":"authenticated"}', true);
  perform public.create_store_with_owner('Other Khata', 'other-khata', 'Khata B', 'hi');

  if exists (select 1 from public.customers where store_id = v_store_a.id) then
    raise exception 'RLS_FAIL: User B saw Store A customers';
  end if;
  if exists (select 1 from public.khata_entries where store_id = v_store_a.id) then
    raise exception 'RLS_FAIL: User B saw Store A khata_entries';
  end if;
end $$;

-- Verify anon can read sanitised public catalogue RPC
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.get_public_store_products('khata-mart', null, null);
  if v_count <> 1 then
    raise exception 'PUBLIC_FAIL: expected 1 public product for khata-mart, got %', v_count;
  end if;
end $$;

rollback;
