-- SQL RLS verification script for Slice 5 (copilot_query_logs & store_health_snapshots)
-- Run inside a rolled-back transaction in Supabase SQL Editor or psql.

begin;

insert into auth.users (id, email, raw_user_meta_data)
values
  ('99999999-9999-4999-8999-999999999999', 'health-a@example.com', '{"display_name":"Health A","preferred_language":"mr"}'::jsonb),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'health-b@example.com', '{"display_name":"Health B","preferred_language":"hi"}'::jsonb);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true);

do $$
declare
  v_store_a public.stores;
begin
  v_store_a := public.create_store_with_owner('Saathi Kirana', 'saathi-kirana', 'Health A', 'mr');

  insert into public.copilot_query_logs (
    store_id, actor_profile_id, detected_language, intent_name, redacted_query, tool_name, status
  ) values (
    v_store_a.id,
    '99999999-9999-4999-8999-999999999999',
    'mr',
    'get_low_stock_products',
    'Kontya items cha stock kami aahe?',
    'get_low_stock_products',
    'ANSWERED'
  );

  insert into public.store_health_snapshots (
    store_id, score, is_complete, stock_readiness_score, expiry_exposure_score, reasons, window_days
  ) values (
    v_store_a.id,
    null,
    false,
    null,
    null,
    '["No priority products or tracked expiry batches configured yet"]'::jsonb,
    14
  );

  -- Switch to User B and verify cross-store denial
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}', true);
  perform public.create_store_with_owner('Other Saathi', 'other-saathi', 'Health B', 'hi');

  if exists (select 1 from public.copilot_query_logs where store_id = v_store_a.id) then
    raise exception 'RLS_FAIL: User B read Store A copilot_query_logs';
  end if;

  if exists (select 1 from public.store_health_snapshots where store_id = v_store_a.id) then
    raise exception 'RLS_FAIL: User B read Store A store_health_snapshots';
  end if;
end $$;

rollback;
