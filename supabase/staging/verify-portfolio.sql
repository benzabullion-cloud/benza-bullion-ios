-- Staging only. All synthetic records are rolled back.
begin;
insert into auth.users (id, email) values
 ('78a77bf0-0efb-4d78-b61a-e979535e65a0', 'staging-free-check@example.invalid'),
 ('78a77bf0-0efb-4d78-b61a-e979535e65a1', 'staging-pro-check@example.invalid');
select public.benza_apply_apple_entitlement(
 '78a77bf0-0efb-4d78-b61a-e979535e65a1', 'staging-fixture-purchase',
 'benza_pro_founder_lifetime', now(), null, 'active', 'Sandbox',
 '78a77bf0-0efb-4d78-b61a-e979535e65a1')->>'tier' as tier;
set local role authenticated;
set local "request.jwt.claim.sub" = '78a77bf0-0efb-4d78-b61a-e979535e65a0';
do $$
declare holding_id uuid;
begin
  if public.benza_current_user_is_pro() then raise exception 'Free fixture was Pro'; end if;
  select id into holding_id from public.benza_add_holding_atomic('silver','Synthetic round',2,1,40);
  if holding_id is null or (select count(*) from public.transactions) <> 1 then
    raise exception 'Holding and purchase transaction were not created together';
  end if;
  perform set_config('benza.test_holding', holding_id::text, true);
  insert into public.price_alerts(user_id,metal,direction,target)
    select auth.uid(), metal, 'higher', 42 from unnest(array['gold','silver','platinum']) as metal;
  begin
    insert into public.price_alerts(user_id,metal,direction,target) values (auth.uid(),'copper','higher',42);
    raise exception 'Fourth free alert unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm not like 'Free accounts can have up to 3 active price alerts.%' then raise; end if;
  end;
end $$;
set local "request.jwt.claim.sub" = '78a77bf0-0efb-4d78-b61a-e979535e65a1';
do $$
declare other_id uuid := current_setting('benza.test_holding')::uuid;
begin
  if not public.benza_current_user_is_pro() then raise exception 'Sandbox entitlement was not visible'; end if;
  if exists (select 1 from public.holdings) or exists (select 1 from public.transactions)
    or exists (select 1 from public.price_alerts) then raise exception 'Cross-account read'; end if;
  begin
    perform public.benza_delete_holding_atomic(other_id);
    raise exception 'Cross-account deletion unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Holding not found' then raise; end if;
  end;
  insert into public.price_alerts(user_id,metal,direction,target)
    select auth.uid(), metal, 'higher', 42 from unnest(array['gold','silver','platinum','copper']) as metal;
  if (select count(*) from public.price_alerts) <> 4 then raise exception 'Pro alerts missing'; end if;
end $$;

do $$
declare holding_id uuid; sale jsonb;
begin
  select id into holding_id from public.benza_add_holding_atomic('silver','Pro round',2,1,40);
  perform public.benza_update_holding_atomic(holding_id,'silver','Edited round',2,1,44);
  sale := public.benza_sell_holding_atomic(holding_id,1,35);
  if (sale->>'realized_gain')::numeric <> 13
    or (select quantity from public.holdings where id=holding_id) <> 1 then
    raise exception 'Sale did not update the holding and realized gain together';
  end if;
  perform public.benza_undo_sale_atomic((sale->>'sale_id')::uuid);
  if (select quantity from public.holdings where id=holding_id) <> 2 then
    raise exception 'Undo sale did not restore quantity';
  end if;
  insert into public.portfolio_snapshots(user_id,bucket_start,total_value)
    values (auth.uid(),now(),70);
  if (select max(total_value) from public.portfolio_snapshots) <> 70 then
    raise exception 'Own snapshot missing';
  end if;
  perform public.benza_delete_holding_atomic(holding_id);
  if exists (select from public.holdings where id=holding_id) then raise exception 'Own deletion failed'; end if;
end $$;
set local "request.jwt.claim.sub" = '78a77bf0-0efb-4d78-b61a-e979535e65a0';
do $$
begin
  if exists (select from public.portfolio_snapshots) then raise exception 'Cross-account snapshot read'; end if;
end $$;
reset role;
rollback;
select 'Staging holdings, sales, snapshots, ownership and alert limits passed' as verification;
