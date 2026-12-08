-- SQL RLS verification script for Slice 1 (run inside a rolled-back transaction in Supabase SQL Editor or psql)
-- Proves user-scoped RLS isolation without using a secret/service_role key.

begin;

-- Seed two auth users (triggers handle_new_auth_user -> profiles)
insert into auth.users (id, email, raw_user_meta_data)
values
  ('11111111-1111-4111-8111-111111111111', 'owner-a@example.com', '{"display_name":"Owner A","preferred_language":"mr"}'::jsonb),
  ('22222222-2222-4222-8222-222222222222', 'owner-b@example.com', '{"display_name":"Owner B","preferred_language":"hi"}'::jsonb);

-- Act as authenticated User A and create Store A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select public.create_store_with_owner('Asha Kirana', 'asha-kirana', 'Owner A', 'mr', null, null, null);

-- Act as authenticated User B and create Store B
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select public.create_store_with_owner('Bharat General', 'bharat-general', 'Owner B', 'hi', null, null, null);

-- Verify User B sees ONLY Store B (1 row) and CANNOT read or update Store A
do $$
declare
  v_store_count integer;
  v_updated_count integer;
begin
  select count(*) into v_store_count from public.stores;
  if v_store_count <> 1 then
    raise exception 'RLS_FAIL: expected User B to see 1 store, saw %', v_store_count;
  end if;

  update public.stores
  set name = 'Hijacked'
  where slug = 'asha-kirana';
  get diagnostics v_updated_count = row_count;
  if v_updated_count <> 0 then
    raise exception 'RLS_FAIL: User B updated Store A rows: %', v_updated_count;
  end if;

  select count(*) into v_store_count
  from public.store_members sm
  join public.stores s on s.id = sm.store_id
  where s.slug = 'asha-kirana';
  if v_store_count <> 0 then
    raise exception 'RLS_FAIL: User B read Store A memberships: %', v_store_count;
  end if;
end $$;

-- Verify anon role cannot execute guarded RPCs
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
begin
  perform public.is_store_member('00000000-0000-0000-0000-000000000000'::uuid);
  raise exception 'RLS_FAIL: anon was able to execute is_store_member';
exception
  when insufficient_privilege then
    null;
end $$;

rollback;
