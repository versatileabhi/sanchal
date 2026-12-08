-- SQL FEFO & Quick Sale verification script for Slice 3
-- Run inside a rolled-back transaction in Supabase SQL Editor or psql.

begin;

insert into auth.users (id, email, raw_user_meta_data)
values
  ('55555555-5555-4555-8555-555555555555', 'cashier-a@example.com', '{"display_name":"Cashier A","preferred_language":"en"}'::jsonb),
  ('66666666-6666-4666-8666-666666666666', 'cashier-b@example.com', '{"display_name":"Cashier B","preferred_language":"en"}'::jsonb);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);

do $$
declare
  v_store_a public.stores;
  v_created jsonb;
  v_product_id uuid;
  v_default_batch_id uuid;
  v_early_batch_id uuid := gen_random_uuid();
  v_late_batch_id uuid := gen_random_uuid();
  v_no_exp_purchase_id uuid := gen_random_uuid();
  v_sale_res jsonb;
  v_replay_res jsonb;
begin
  v_store_a := public.create_store_with_owner('FEFO Mart', 'fefo-mart', 'Cashier A', 'en');

  -- Create product with 2 no-expiry DEFAULT_MANUAL opening packets
  v_created := public.create_product_with_default_batch(
    v_store_a.id,
    'Parle-G 100g',
    'packet',
    10.00,
    'Parle',
    null,
    null,
    null,
    null,
    10.00,
    5,
    2,
    null,
    null,
    'fefo-prod-1'
  );

  v_product_id := (v_created -> 'product' ->> 'id')::uuid;
  v_default_batch_id := (v_created -> 'defaultBatch' ->> 'id')::uuid;

  -- Seed two PURCHASE batches + one no-expiry PURCHASE batch via ledger
  insert into public.inventory_batches (
    id, store_id, product_id, batch_kind, is_default_batch, expiry_date,
    quantity_received_base_units, quantity_on_hand, received_at, status
  ) values
    (v_late_batch_id, v_store_a.id, v_product_id, 'PURCHASE', false, current_date + 20, 5, 0, now() - interval '3 days', 'ACTIVE'),
    (v_early_batch_id, v_store_a.id, v_product_id, 'PURCHASE', false, current_date + 4, 3, 0, now() - interval '1 day', 'ACTIVE'),
    (v_no_exp_purchase_id, v_store_a.id, v_product_id, 'PURCHASE', false, null, 4, 0, now() - interval '2 days', 'ACTIVE');

  perform public.record_inventory_adjustment(v_store_a.id, v_product_id, 'ADJUSTMENT', 5, 'correction: seed late expiry batch', v_late_batch_id, null, 'seed-late');
  perform public.record_inventory_adjustment(v_store_a.id, v_product_id, 'ADJUSTMENT', 3, 'correction: seed early expiry batch', v_early_batch_id, null, 'seed-early');
  perform public.record_inventory_adjustment(v_store_a.id, v_product_id, 'ADJUSTMENT', 4, 'correction: seed no-expiry purchase batch', v_no_exp_purchase_id, null, 'seed-noexp');

  -- Sell 6 packets: FEFO must consume 3 from early expiry, 2 from late expiry (earliest known expiry first!), leaving DEFAULT_MANUAL untouched
  v_sale_res := public.create_counter_sale(
    v_store_a.id,
    jsonb_build_array(jsonb_build_object('productId', v_product_id, 'quantityBaseUnits', 6)),
    'CASH',
    false,
    0,
    null,
    'sale-idem-1'
  );

  if (v_sale_res -> 'allocations' -> 0 ->> 'batchId')::uuid <> v_early_batch_id then
    raise exception 'FEFO_FAIL: expected earliest expiry batch first';
  end if;

  -- Replay same idempotency key must return idempotentReplay = true
  v_replay_res := public.create_counter_sale(
    v_store_a.id,
    jsonb_build_array(jsonb_build_object('productId', v_product_id, 'quantityBaseUnits', 6)),
    'CASH',
    false,
    0,
    null,
    'sale-idem-1'
  );
  if (v_replay_res ->> 'idempotentReplay')::boolean is not true then
    raise exception 'IDEMPOTENCY_FAIL: expected idempotentReplay = true';
  end if;

  -- KHATA mode must be rejected
  begin
    perform public.create_counter_sale(
      v_store_a.id,
      jsonb_build_array(jsonb_build_object('productId', v_product_id, 'quantityBaseUnits', 1)),
      'KHATA',
      false,
      0,
      null,
      'sale-khata-blocked'
    );
    raise exception 'KHATA_FAIL: KHATA should have been rejected';
  exception
    when others then
      if position('KHATA_DISABLED' in sqlerrm) = 0 then
        raise;
      end if;
  end;

  -- Verify reconciliation has 0 discrepancy rows
  if exists (select 1 from public.reconcile_store_batches(v_store_a.id)) then
    raise exception 'RECONCILE_FAIL: batch projection drifted after Quick Sale';
  end if;
end $$;

rollback;
