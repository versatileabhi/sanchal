-- SQL RLS & inventory invariant verification script for Slice 2
-- Run inside a rolled-back transaction in Supabase SQL Editor or psql.

begin;

insert into auth.users (id, email, raw_user_meta_data)
values
  ('33333333-3333-4333-8333-333333333333', 'kirana-a@example.com', '{"display_name":"Merchant A","preferred_language":"mr"}'::jsonb),
  ('44444444-4444-4444-8444-444444444444', 'kirana-b@example.com', '{"display_name":"Merchant B","preferred_language":"hi"}'::jsonb);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);

do $$
declare
  v_store_a public.stores;
  v_store_b public.stores;
  v_created jsonb;
  v_product_id uuid;
  v_batch_id uuid;
  v_ledger_id uuid;
  v_drift_count integer;
begin
  v_store_a := public.create_store_with_owner('Store A', 'store-a-inv', 'Merchant A', 'mr');

  v_created := public.create_product_with_default_batch(
    v_store_a.id,
    'Amul Taaza 500 ml',
    'packet',
    25.00,
    'Amul',
    null,
    null,
    'case',
    24,
    25.00,
    10,
    5,
    current_date + 3,
    array['ताज़ा दूध', 'Amul milk'],
    'init-product-1'
  );

  v_product_id := (v_created -> 'product' ->> 'id')::uuid;
  v_batch_id := (v_created -> 'defaultBatch' ->> 'id')::uuid;
  v_ledger_id := (v_created -> 'openingLedgerEntry' ->> 'id')::uuid;

  if (v_created -> 'defaultBatch' ->> 'batch_kind') <> 'DEFAULT_MANUAL' then
    raise exception 'INVARIANT_FAIL: expected DEFAULT_MANUAL batch';
  end if;

  if (v_created -> 'openingLedgerEntry' ->> 'batch_id')::uuid <> v_batch_id then
    raise exception 'INVARIANT_FAIL: stock_ledger row missing batch_id';
  end if;

  -- Adjustment (damage -2 packets)
  perform public.record_inventory_adjustment(
    v_store_a.id,
    v_product_id,
    'DAMAGED',
    -2,
    'damage: 2 packets leaked at counter',
    v_batch_id,
    null,
    'adj-1'
  );

  -- Verify reconciliation has 0 discrepancy rows
  select count(*) into v_drift_count from public.reconcile_store_batches(v_store_a.id);
  if v_drift_count <> 0 then
    raise exception 'INVARIANT_FAIL: batch projection drifted from stock_ledger sum';
  end if;

  -- Switch to User B and create Store B
  perform set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
  v_store_b := public.create_store_with_owner('Store B', 'store-b-inv', 'Merchant B', 'hi');

  -- User B cannot see Store A products, batches, or ledger
  if exists (select 1 from public.products where store_id = v_store_a.id) then
    raise exception 'RLS_FAIL: User B saw Store A products';
  end if;
  if exists (select 1 from public.inventory_batches where store_id = v_store_a.id) then
    raise exception 'RLS_FAIL: User B saw Store A batches';
  end if;
  if exists (select 1 from public.stock_ledger where store_id = v_store_a.id) then
    raise exception 'RLS_FAIL: User B saw Store A ledger';
  end if;

  -- User B cannot invoke Store A adjustment RPC
  begin
    perform public.record_inventory_adjustment(
      v_store_a.id,
      v_product_id,
      'ADJUSTMENT',
      1,
      'Unauthorized attempt',
      v_batch_id,
      null,
      null
    );
    raise exception 'RLS_FAIL: User B adjusted Store A stock';
  exception
    when others then
      if position('FORBIDDEN' in sqlerrm) = 0 then
        raise;
      end if;
  end;
end $$;

rollback;
