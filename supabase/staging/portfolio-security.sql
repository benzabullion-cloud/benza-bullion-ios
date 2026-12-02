-- Staging-only portfolio RPCs and ownership policies sourced from the live schema.
-- Apple entitlement writes are restricted to Sandbox.
set local search_path = public, extensions;

CREATE OR REPLACE FUNCTION public.benza_file_is_referenced(p_path text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select exists(select 1 from public.holdings h where h.photo_path=p_path or h.receipt_path=p_path or p_path=any(h.scanner_photo_paths))
 or exists(select 1 from public.transactions t where t.type='sell' and not exists(select 1 from public.transactions removed where removed.user_id=t.user_id and removed.holding_id=t.holding_id and removed.type='remove' and removed.created_at>t.created_at) and (t.holding_snapshot->>'photo_path'=p_path or t.holding_snapshot->>'receipt_path'=p_path or coalesce(t.holding_snapshot->'scanner_photo_paths','[]'::jsonb) ? p_path))
$function$;
revoke all on function public.benza_file_is_referenced(text) from public, anon, authenticated, service_role;
grant execute on function public.benza_file_is_referenced(text) to service_role;

CREATE OR REPLACE FUNCTION public.benza_add_holding_atomic(p_metal text, p_product text, p_quantity numeric, p_weight_oz numeric, p_cost_basis numeric, p_purchase_date date DEFAULT NULL::date, p_serial_number text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_photo_path text DEFAULT NULL::text, p_receipt_path text DEFAULT NULL::text)
 RETURNS holdings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_holding public.holdings;
  v_has_pro boolean;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  -- Attachment references must stay inside the authenticated owner's inventory folder.
  if p_photo_path is not null and left(p_photo_path, length(v_user_id::text || '/inventory/')) <> v_user_id::text || '/inventory/' then
    raise exception 'Invalid photo path';
  end if;
  if p_receipt_path is not null and left(p_receipt_path, length(v_user_id::text || '/inventory/')) <> v_user_id::text || '/inventory/' then
    raise exception 'Invalid receipt path';
  end if;

  v_has_pro := public.benza_is_pro(v_user_id);

  if not v_has_pro and (
    nullif(trim(coalesce(p_serial_number,'')),'') is not null or
    nullif(trim(coalesce(p_notes,'')),'') is not null or
    p_photo_path is not null or
    p_receipt_path is not null
  ) then
    raise exception 'Benza Bullion Pro is required for advanced inventory records';
  end if;

  insert into public.holdings(
    user_id,metal,product,quantity,weight_oz,total_oz,cost_basis,purchase_date,
    serial_number,notes,photo_path,receipt_path
  )
  values(
    v_user_id,p_metal,p_product,p_quantity,p_weight_oz,p_quantity*p_weight_oz,p_cost_basis,p_purchase_date,
    nullif(trim(p_serial_number),''),nullif(trim(p_notes),''),p_photo_path,p_receipt_path
  )
  returning * into v_holding;

  insert into public.transactions(
    user_id,type,holding_id,metal,product,quantity,weight_oz,total_oz,amount,transaction_date
  )
  values(
    v_user_id,'buy',v_holding.id,v_holding.metal,v_holding.product,v_holding.quantity,
    v_holding.weight_oz,v_holding.total_oz,v_holding.cost_basis,coalesce(v_holding.purchase_date,current_date)
  );

  return v_holding;
end;
$function$;
revoke all on function public.benza_add_holding_atomic(text,text,numeric,numeric,numeric,date,text,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.benza_add_holding_atomic(text,text,numeric,numeric,numeric,date,text,text,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.benza_add_holding_details(p_metal text, p_product text, p_quantity numeric, p_weight_oz numeric, p_cost_basis numeric, p_purchase_date date DEFAULT NULL::date, p_serial_number text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_photo_path text DEFAULT NULL::text, p_receipt_path text DEFAULT NULL::text, p_year integer DEFAULT NULL::integer, p_purity text DEFAULT NULL::text, p_mint text DEFAULT NULL::text)
 RETURNS holdings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_holding public.holdings;
  v_has_pro boolean;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  -- Attachment references must stay inside the authenticated owner's inventory folder.
  if p_photo_path is not null and left(p_photo_path, length(v_user_id::text || '/inventory/')) <> v_user_id::text || '/inventory/' then
    raise exception 'Invalid photo path';
  end if;
  if p_receipt_path is not null and left(p_receipt_path, length(v_user_id::text || '/inventory/')) <> v_user_id::text || '/inventory/' then
    raise exception 'Invalid receipt path';
  end if;

  v_has_pro := public.benza_is_pro(v_user_id);
  if p_year is not null and (p_year<1000 or p_year>9999) then raise exception 'Enter a four-digit bullion year'; end if;
  if length(coalesce(p_purity,''))>80 or length(coalesce(p_mint,''))>120 or length(coalesce(p_serial_number,''))>120 then raise exception 'Bullion details are too long'; end if;

  if not v_has_pro and (
    p_year is not null or nullif(trim(coalesce(p_purity,'')),'') is not null or nullif(trim(coalesce(p_mint,'')),'') is not null or
    nullif(trim(coalesce(p_serial_number,'')),'') is not null or
    nullif(trim(coalesce(p_notes,'')),'') is not null or
    p_photo_path is not null or
    p_receipt_path is not null
  ) then
    raise exception 'Benza Bullion Pro is required for advanced inventory records';
  end if;

  insert into public.holdings(
    user_id,metal,product,quantity,weight_oz,total_oz,cost_basis,purchase_date,
    serial_number,notes,photo_path,receipt_path,bullion_year,purity,mint
  )
  values(
    v_user_id,p_metal,p_product,p_quantity,p_weight_oz,p_quantity*p_weight_oz,p_cost_basis,p_purchase_date,
    nullif(trim(p_serial_number),''),nullif(trim(p_notes),''),p_photo_path,p_receipt_path,p_year,nullif(trim(p_purity),''),nullif(trim(p_mint),'')
  )
  returning * into v_holding;

  insert into public.transactions(
    user_id,type,holding_id,metal,product,quantity,weight_oz,total_oz,amount,transaction_date
  )
  values(
    v_user_id,'buy',v_holding.id,v_holding.metal,v_holding.product,v_holding.quantity,
    v_holding.weight_oz,v_holding.total_oz,v_holding.cost_basis,coalesce(v_holding.purchase_date,current_date)
  );

  return v_holding;
end;
$function$;
revoke all on function public.benza_add_holding_details(text,text,numeric,numeric,numeric,date,text,text,text,text,integer,text,text) from public, anon, authenticated, service_role;
grant execute on function public.benza_add_holding_details(text,text,numeric,numeric,numeric,date,text,text,text,text,integer,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.benza_apply_apple_entitlement(p_user_id uuid, p_original_transaction_id text, p_product_id text, p_signed_at timestamp with time zone, p_expires_at timestamp with time zone, p_status text, p_environment text, p_account_token uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_owner public.benza_purchase_ownership; v_best public.benza_purchase_ownership; v_result public.user_entitlements;
begin
 if p_environment is distinct from 'Sandbox' then raise exception 'Only Sandbox purchases are allowed in staging'; end if;
 if p_original_transaction_id is null or p_original_transaction_id='' or p_signed_at is null or p_signed_at>now()+interval '5 minutes' then raise exception 'Invalid Apple transaction'; end if;
 if p_product_id not in ('benza_pro_monthly','benza_pro_annual','benza_pro_founder_lifetime') then raise exception 'Unknown product'; end if;
 if p_product_id<>'benza_pro_founder_lifetime' and p_expires_at is null then raise exception 'Subscription expiry required'; end if;
 if p_status not in ('active','trial','grace','expired','revoked') or p_environment not in ('Production','Sandbox') then raise exception 'Invalid Apple status'; end if;
 -- Serialize both family ownership and this account's aggregate entitlement.
 perform pg_advisory_xact_lock(hashtextextended(p_original_transaction_id,0));
 select * into v_owner from public.benza_purchase_ownership where original_transaction_id=p_original_transaction_id for update;
 if v_owner.original_transaction_id is null then
   if p_user_id is null or p_account_token is distinct from p_user_id then raise exception 'Purchase must be linked to this account. Contact support for a legacy restore'; end if;
 else
   if v_owner.user_id is null or v_owner.user_id is distinct from p_user_id then raise exception 'Purchase belongs to another account'; end if;
   if p_account_token is not null and p_account_token is distinct from p_user_id then raise exception 'Purchase belongs to another account'; end if;
   if p_signed_at<=v_owner.signed_at then
     select * into v_result from public.user_entitlements where user_id=p_user_id;
     return to_jsonb(v_result);
   end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,1));
 insert into public.benza_purchase_ownership(original_transaction_id,user_id,product_id,signed_at,expires_at,status,environment)
 values(p_original_transaction_id,p_user_id,p_product_id,p_signed_at,p_expires_at,p_status,p_environment)
 on conflict(original_transaction_id) do update set product_id=excluded.product_id,signed_at=excluded.signed_at,expires_at=excluded.expires_at,status=excluded.status,environment=excluded.environment,updated_at=now();
 select * into v_best from public.benza_purchase_ownership where user_id=p_user_id and status in ('active','trial','grace') and (product_id='benza_pro_founder_lifetime' or expires_at>now())
 order by (product_id='benza_pro_founder_lifetime') desc,expires_at desc nulls last limit 1;
 insert into public.user_entitlements(user_id,tier,status,product_id,original_transaction_id,expires_at,trial_ends_at,last_verified_at,updated_at)
 values(p_user_id,case when v_best.user_id is null then 'free' else 'pro' end,coalesce(v_best.status,'inactive'),coalesce(v_best.product_id,p_product_id),coalesce(v_best.original_transaction_id,p_original_transaction_id),v_best.expires_at,case when v_best.status='trial' then v_best.expires_at end,now(),now())
 on conflict(user_id) do update set tier=excluded.tier,status=excluded.status,product_id=excluded.product_id,original_transaction_id=excluded.original_transaction_id,expires_at=excluded.expires_at,trial_ends_at=excluded.trial_ends_at,last_verified_at=excluded.last_verified_at,updated_at=now()
 returning * into v_result;
 return to_jsonb(v_result);
end $function$;
revoke all on function public.benza_apply_apple_entitlement(uuid,text,text,timestamp with time zone,timestamp with time zone,text,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.benza_apply_apple_entitlement(uuid,text,text,timestamp with time zone,timestamp with time zone,text,text,uuid) to service_role;

CREATE OR REPLACE FUNCTION public.benza_current_user_is_pro()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select exists(select 1 from public.user_entitlements e where e.user_id=auth.uid() and e.tier='pro' and e.status in ('active','trial','grace') and (e.expires_at is null or e.expires_at>now()))
$function$;
revoke all on function public.benza_current_user_is_pro() from public, anon, authenticated, service_role;
grant execute on function public.benza_current_user_is_pro() to authenticated;

CREATE OR REPLACE FUNCTION public.benza_delete_holding_atomic(p_holding_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_activity integer := 0;
  v_deleted integer := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  insert into public.transactions(
    user_id,type,holding_id,metal,product,quantity,weight_oz,total_oz,amount,transaction_date
  )
  select
    v_user_id,'remove',h.id,h.metal,h.product,h.quantity,h.weight_oz,h.total_oz,h.cost_basis,current_date
  from public.holdings h
  where h.id = p_holding_id
    and h.user_id = v_user_id;

  get diagnostics v_activity = row_count;
  if v_activity <> 1 then
    raise exception 'Holding not found';
  end if;

  delete from public.holdings
  where id = p_holding_id
    and user_id = v_user_id;

  get diagnostics v_deleted = row_count;
  if v_deleted <> 1 then
    raise exception 'Holding delete did not complete';
  end if;

  return true;
end;
$function$;
revoke all on function public.benza_delete_holding_atomic(uuid) from public, anon, authenticated, service_role;
grant execute on function public.benza_delete_holding_atomic(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.benza_discover_orphan_files()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'storage', 'pg_temp'
AS $function$
 insert into public.benza_file_cleanup(path,user_id)
 select o.name,u.id from storage.objects o join auth.users u on u.id::text=split_part(o.name,'/',1)
 where o.bucket_id='holding-documents' and split_part(o.name,'/',2)='inventory' and o.created_at<now()-interval '24 hours'
 and not exists(select 1 from public.benza_file_cleanup q where q.path=o.name)
 and not public.benza_file_is_referenced(o.name)
 order by o.created_at limit 200 on conflict do nothing
$function$;
revoke all on function public.benza_discover_orphan_files() from public, anon, authenticated, service_role;
grant execute on function public.benza_discover_orphan_files() to service_role;

CREATE OR REPLACE FUNCTION public.benza_edit_sale_atomic(p_sale_id uuid, p_quantity numeric, p_sale_proceeds numeric, p_transaction_date date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_tx public.transactions;
  v_current public.holdings;
  v_snapshot jsonb;
  v_base_qty numeric;
  v_base_cost numeric;
  v_weight numeric;
  v_new_cost_removed numeric;
  v_new_oz numeric;
  v_new_realized numeric;
  v_remaining numeric;
  v_purchase_date date;
  v_serial text;
  v_notes text;
  v_photo text;
  v_receipt text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not public.benza_is_pro(v_user_id) then raise exception 'Benza Bullion Pro is required for realized sale tracking'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Sale quantity must be greater than 0'; end if;
  if p_sale_proceeds is null or p_sale_proceeds < 0 then raise exception 'Sale proceeds cannot be negative'; end if;

  select * into v_tx
  from public.transactions
  where id=p_sale_id and user_id=v_user_id and type='sell'
  for update;

  if v_tx.id is null then raise exception 'Sale not found'; end if;

  if exists(
    select 1 from public.transactions t
    where t.user_id=v_user_id
      and t.holding_id=v_tx.holding_id
      and t.created_at>v_tx.created_at
      and t.type in ('sell','update','remove')
  ) then
    raise exception 'Edit the most recent sale for this holding first';
  end if;

  select * into v_current
  from public.holdings
  where id=v_tx.holding_id and user_id=v_user_id
  for update;

  v_snapshot := v_tx.holding_snapshot;
  v_weight := coalesce(v_current.weight_oz, (v_snapshot->>'weight_oz')::numeric, v_tx.weight_oz);

  if v_current.id is not null then
    v_base_qty := v_current.quantity + v_tx.quantity;
    v_base_cost := v_current.cost_basis + coalesce(v_tx.cost_basis_removed,0);
    v_purchase_date := v_current.purchase_date;
    v_serial := v_current.serial_number;
    v_notes := v_current.notes;
    v_photo := v_current.photo_path;
    v_receipt := v_current.receipt_path;
  else
    v_base_qty := coalesce((v_snapshot->>'quantity')::numeric, v_tx.quantity);
    v_base_cost := coalesce((v_snapshot->>'cost_basis')::numeric, v_tx.cost_basis_removed,0);
    v_purchase_date := coalesce(
      (v_snapshot->>'purchase_date')::date,
      (select transaction_date from public.transactions t
       where t.user_id=v_user_id and t.holding_id=v_tx.holding_id and t.type='buy'
       order by created_at asc limit 1)
    );
    v_serial := v_snapshot->>'serial_number';
    v_notes := v_snapshot->>'notes';
    v_photo := v_snapshot->>'photo_path';
    v_receipt := v_snapshot->>'receipt_path';
  end if;

  if p_quantity > v_base_qty then raise exception 'Sale quantity exceeds the quantity available before this sale'; end if;

  v_new_cost_removed := case when v_base_qty>0 then round(v_base_cost*(p_quantity/v_base_qty),2) else 0 end;
  v_new_oz := p_quantity*v_weight;
  v_new_realized := p_sale_proceeds-v_new_cost_removed;
  v_remaining := v_base_qty-p_quantity;

  if v_remaining <= 0 then
    delete from public.holdings where id=v_tx.holding_id and user_id=v_user_id;
  elsif v_current.id is not null then
    update public.holdings
    set quantity=v_remaining,
        total_oz=v_remaining*v_weight,
        cost_basis=greatest(0,v_base_cost-v_new_cost_removed)
    where id=v_tx.holding_id and user_id=v_user_id;
  else
    insert into public.holdings(
      id,user_id,metal,product,quantity,weight_oz,total_oz,cost_basis,purchase_date,
      serial_number,notes,photo_path,receipt_path
    ) values (
      v_tx.holding_id,v_user_id,v_tx.metal,v_tx.product,v_remaining,v_weight,v_remaining*v_weight,
      greatest(0,v_base_cost-v_new_cost_removed),v_purchase_date,
      nullif(v_serial,''),nullif(v_notes,''),nullif(v_photo,''),nullif(v_receipt,'')
    );
  end if;

  update public.transactions
  set quantity=p_quantity,
      total_oz=v_new_oz,
      amount=p_sale_proceeds,
      transaction_date=coalesce(p_transaction_date,current_date),
      sale_proceeds=p_sale_proceeds,
      realized_gain=v_new_realized,
      cost_basis_removed=v_new_cost_removed
  where id=v_tx.id and user_id=v_user_id;

  return jsonb_build_object(
    'sale_id',v_tx.id,
    'holding_id',v_tx.holding_id,
    'sold_quantity',p_quantity,
    'sale_proceeds',p_sale_proceeds,
    'cost_basis_removed',v_new_cost_removed,
    'realized_gain',v_new_realized,
    'remaining_quantity',greatest(v_remaining,0)
  );
end;
$function$;
revoke all on function public.benza_edit_sale_atomic(uuid,numeric,numeric,date) from public, anon, authenticated, service_role;
grant execute on function public.benza_edit_sale_atomic(uuid,numeric,numeric,date) to authenticated;

CREATE OR REPLACE FUNCTION public.benza_queue_file_cleanup(p_paths text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_user uuid:=auth.uid();v_path text;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 if cardinality(p_paths)>50 then raise exception 'Too many cleanup paths'; end if;
 foreach v_path in array coalesce(p_paths,array[]::text[]) loop
  if v_path is null or length(v_path)>1024 or split_part(v_path,'/',1)<>v_user::text or split_part(v_path,'/',2)<>'inventory' then raise exception 'Invalid private file owner'; end if;
  insert into public.benza_file_cleanup(path,user_id) values(v_path,v_user) on conflict do nothing;
 end loop;
end $function$;
revoke all on function public.benza_queue_file_cleanup(text[]) from public, anon, authenticated, service_role;
grant execute on function public.benza_queue_file_cleanup(text[]) to authenticated;

CREATE OR REPLACE FUNCTION public.benza_sell_holding_atomic(p_holding_id uuid, p_quantity numeric, p_sale_proceeds numeric, p_transaction_date date DEFAULT CURRENT_DATE)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_holding public.holdings;
  v_cost_removed numeric;
  v_oz_removed numeric;
  v_realized numeric;
  v_remaining_qty numeric;
  v_sale_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not public.benza_is_pro(v_user_id) then raise exception 'Benza Bullion Pro is required for realized sale tracking'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Sale quantity must be greater than 0'; end if;
  if p_sale_proceeds is null or p_sale_proceeds < 0 then raise exception 'Sale proceeds cannot be negative'; end if;

  select * into v_holding
  from public.holdings
  where id=p_holding_id and user_id=v_user_id
  for update;

  if v_holding.id is null then raise exception 'Holding not found'; end if;
  if p_quantity > v_holding.quantity then raise exception 'Sale quantity exceeds holding quantity'; end if;

  v_cost_removed := case when v_holding.quantity>0 then round(v_holding.cost_basis*(p_quantity/v_holding.quantity),2) else 0 end;
  v_oz_removed := p_quantity*v_holding.weight_oz;
  v_realized := p_sale_proceeds-v_cost_removed;
  v_remaining_qty := v_holding.quantity-p_quantity;

  insert into public.transactions(
    user_id,type,holding_id,metal,product,quantity,weight_oz,total_oz,amount,transaction_date,
    sale_proceeds,realized_gain,cost_basis_removed,holding_snapshot
  )
  values(
    v_user_id,'sell',v_holding.id,v_holding.metal,v_holding.product,p_quantity,v_holding.weight_oz,
    v_oz_removed,p_sale_proceeds,coalesce(p_transaction_date,current_date),
    p_sale_proceeds,v_realized,v_cost_removed,to_jsonb(v_holding)
  )
  returning id into v_sale_id;

  if v_remaining_qty <= 0 then
    delete from public.holdings
    where id=v_holding.id and user_id=v_user_id;
  else
    update public.holdings
    set quantity=v_remaining_qty,
        total_oz=v_remaining_qty*v_holding.weight_oz,
        cost_basis=greatest(0,v_holding.cost_basis-v_cost_removed)
    where id=v_holding.id and user_id=v_user_id;
  end if;

  return jsonb_build_object(
    'sale_id',v_sale_id,
    'holding_id',v_holding.id,
    'sold_quantity',p_quantity,
    'sold_oz',v_oz_removed,
    'sale_proceeds',p_sale_proceeds,
    'cost_basis_removed',v_cost_removed,
    'realized_gain',v_realized,
    'remaining_quantity',greatest(v_remaining_qty,0)
  );
end;
$function$;
revoke all on function public.benza_sell_holding_atomic(uuid,numeric,numeric,date) from public, anon, authenticated, service_role;
grant execute on function public.benza_sell_holding_atomic(uuid,numeric,numeric,date) to authenticated;

CREATE OR REPLACE FUNCTION public.benza_track_file_cleanup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_path text;
begin
 foreach v_path in array array_remove(array[old.photo_path,old.receipt_path]||coalesce(old.scanner_photo_paths,array[]::text[]),null) loop
  if tg_op='DELETE' or not(v_path=any(array_remove(array[new.photo_path,new.receipt_path]||coalesce(new.scanner_photo_paths,array[]::text[]),null))) then
   insert into public.benza_file_cleanup(path,user_id) values(v_path,old.user_id) on conflict do nothing;
  end if;
 end loop;
 return old;
end $function$;
revoke all on function public.benza_track_file_cleanup() from public, anon, authenticated, service_role;


CREATE OR REPLACE FUNCTION public.benza_undo_sale_atomic(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_tx public.transactions;
  v_current public.holdings;
  v_snapshot jsonb;
  v_restored_qty numeric;
  v_restored_cost numeric;
  v_weight numeric;
  v_purchase_date date;
  v_serial text;
  v_notes text;
  v_photo text;
  v_receipt text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not public.benza_is_pro(v_user_id) then raise exception 'Benza Bullion Pro is required for realized sale tracking'; end if;

  select * into v_tx
  from public.transactions
  where id=p_sale_id and user_id=v_user_id and type='sell'
  for update;

  if v_tx.id is null then raise exception 'Sale not found'; end if;

  if exists(
    select 1 from public.transactions t
    where t.user_id=v_user_id
      and t.holding_id=v_tx.holding_id
      and t.created_at>v_tx.created_at
      and t.type in ('sell','update','remove')
  ) then
    raise exception 'Undo the most recent sale for this holding first';
  end if;

  select * into v_current
  from public.holdings
  where id=v_tx.holding_id and user_id=v_user_id
  for update;

  v_snapshot := v_tx.holding_snapshot;
  v_weight := coalesce(v_current.weight_oz, (v_snapshot->>'weight_oz')::numeric, v_tx.weight_oz);

  if v_current.id is not null then
    v_restored_qty := v_current.quantity + v_tx.quantity;
    v_restored_cost := v_current.cost_basis + coalesce(v_tx.cost_basis_removed,0);

    update public.holdings
    set quantity=v_restored_qty,
        total_oz=v_restored_qty*v_weight,
        cost_basis=v_restored_cost
    where id=v_tx.holding_id and user_id=v_user_id;
  else
    v_restored_qty := coalesce((v_snapshot->>'quantity')::numeric, v_tx.quantity);
    v_restored_cost := coalesce((v_snapshot->>'cost_basis')::numeric, v_tx.cost_basis_removed,0);
    v_purchase_date := coalesce(
      (v_snapshot->>'purchase_date')::date,
      (select transaction_date from public.transactions t
       where t.user_id=v_user_id and t.holding_id=v_tx.holding_id and t.type='buy'
       order by created_at asc limit 1)
    );
    v_serial := v_snapshot->>'serial_number';
    v_notes := v_snapshot->>'notes';
    v_photo := v_snapshot->>'photo_path';
    v_receipt := v_snapshot->>'receipt_path';

    insert into public.holdings(
      id,user_id,metal,product,quantity,weight_oz,total_oz,cost_basis,purchase_date,
      serial_number,notes,photo_path,receipt_path,bullion_year,purity,mint,scanner_photo_paths
    ) values (
      v_tx.holding_id,v_user_id,v_tx.metal,v_tx.product,v_restored_qty,v_weight,v_restored_qty*v_weight,
      v_restored_cost,v_purchase_date,
      nullif(v_serial,''),nullif(v_notes,''),nullif(v_photo,''),nullif(v_receipt,''),
      (v_snapshot->>'bullion_year')::integer,nullif(v_snapshot->>'purity',''),nullif(v_snapshot->>'mint',''),
      coalesce(array(select jsonb_array_elements_text(v_snapshot->'scanner_photo_paths')),array[]::text[])
    );
  end if;

  delete from public.transactions where id=v_tx.id and user_id=v_user_id;

  return jsonb_build_object(
    'sale_id',p_sale_id,
    'holding_id',v_tx.holding_id,
    'restored_quantity',v_restored_qty,
    'restored_cost_basis',v_restored_cost
  );
end;
$function$;
revoke all on function public.benza_undo_sale_atomic(uuid) from public, anon, authenticated, service_role;
grant execute on function public.benza_undo_sale_atomic(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.benza_update_holding_atomic(p_holding_id uuid, p_metal text, p_product text, p_quantity numeric, p_weight_oz numeric, p_cost_basis numeric, p_purchase_date date DEFAULT NULL::date, p_serial_number text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_photo_path text DEFAULT NULL::text, p_receipt_path text DEFAULT NULL::text)
 RETURNS holdings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_holding public.holdings;
  v_has_pro boolean;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  -- Attachment references must stay inside the authenticated owner's inventory folder.
  if p_photo_path is not null and left(p_photo_path, length(v_user_id::text || '/inventory/')) <> v_user_id::text || '/inventory/' then
    raise exception 'Invalid photo path';
  end if;
  if p_receipt_path is not null and left(p_receipt_path, length(v_user_id::text || '/inventory/')) <> v_user_id::text || '/inventory/' then
    raise exception 'Invalid receipt path';
  end if;

  v_has_pro := public.benza_is_pro(v_user_id);

  if not v_has_pro and (
    nullif(trim(coalesce(p_serial_number,'')),'') is not null or
    nullif(trim(coalesce(p_notes,'')),'') is not null or
    p_photo_path is not null or
    p_receipt_path is not null
  ) then
    raise exception 'Benza Bullion Pro is required for advanced inventory records';
  end if;

  if not v_has_pro and exists(select 1 from public.holdings where id=p_holding_id and user_id=v_user_id and (bullion_year is not null or purity is not null or mint is not null or serial_number is not null or notes is not null or photo_path is not null or receipt_path is not null or cardinality(scanner_photo_paths)>0)) then
    raise exception 'Renew Pro to edit this holding while keeping inventory records';
  end if;
  update public.holdings
  set metal=p_metal,
      product=p_product,
      quantity=p_quantity,
      weight_oz=p_weight_oz,
      total_oz=p_quantity*p_weight_oz,
      cost_basis=p_cost_basis,
      purchase_date=p_purchase_date,
      serial_number=nullif(trim(p_serial_number),''),
      notes=nullif(trim(p_notes),''),
      photo_path=p_photo_path,
      receipt_path=p_receipt_path
  where id=p_holding_id and user_id=v_user_id
  returning * into v_holding;

  if v_holding.id is null then raise exception 'Holding not found'; end if;

  insert into public.transactions(
    user_id,type,holding_id,metal,product,quantity,weight_oz,total_oz,amount,transaction_date
  )
  values(
    v_user_id,'update',v_holding.id,v_holding.metal,v_holding.product,v_holding.quantity,
    v_holding.weight_oz,v_holding.total_oz,v_holding.cost_basis,current_date
  );

  return v_holding;
end;
$function$;
revoke all on function public.benza_update_holding_atomic(uuid,text,text,numeric,numeric,numeric,date,text,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.benza_update_holding_atomic(uuid,text,text,numeric,numeric,numeric,date,text,text,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.benza_update_holding_details(p_holding_id uuid, p_metal text, p_product text, p_quantity numeric, p_weight_oz numeric, p_cost_basis numeric, p_purchase_date date DEFAULT NULL::date, p_serial_number text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_photo_path text DEFAULT NULL::text, p_receipt_path text DEFAULT NULL::text, p_year integer DEFAULT NULL::integer, p_purity text DEFAULT NULL::text, p_mint text DEFAULT NULL::text)
 RETURNS holdings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_holding public.holdings;
  v_has_pro boolean;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  -- Attachment references must stay inside the authenticated owner's inventory folder.
  if p_photo_path is not null and left(p_photo_path, length(v_user_id::text || '/inventory/')) <> v_user_id::text || '/inventory/' then
    raise exception 'Invalid photo path';
  end if;
  if p_receipt_path is not null and left(p_receipt_path, length(v_user_id::text || '/inventory/')) <> v_user_id::text || '/inventory/' then
    raise exception 'Invalid receipt path';
  end if;

  v_has_pro := public.benza_is_pro(v_user_id);
  if p_year is not null and (p_year<1000 or p_year>9999) then raise exception 'Enter a four-digit bullion year'; end if;
  if length(coalesce(p_purity,''))>80 or length(coalesce(p_mint,''))>120 or length(coalesce(p_serial_number,''))>120 then raise exception 'Bullion details are too long'; end if;

  if not v_has_pro and (
    p_year is not null or nullif(trim(coalesce(p_purity,'')),'') is not null or nullif(trim(coalesce(p_mint,'')),'') is not null or
    nullif(trim(coalesce(p_serial_number,'')),'') is not null or
    nullif(trim(coalesce(p_notes,'')),'') is not null or
    p_photo_path is not null or
    p_receipt_path is not null
  ) then
    raise exception 'Benza Bullion Pro is required for advanced inventory records';
  end if;

  update public.holdings
  set metal=p_metal,
      product=p_product,
      quantity=p_quantity,
      weight_oz=p_weight_oz,
      total_oz=p_quantity*p_weight_oz,
      cost_basis=p_cost_basis,
      purchase_date=p_purchase_date,
      serial_number=case when v_has_pro then nullif(trim(p_serial_number),'') else serial_number end,
      notes=case when v_has_pro then nullif(trim(p_notes),'') else notes end,
      photo_path=case when v_has_pro then p_photo_path else photo_path end,
      receipt_path=case when v_has_pro then p_receipt_path else receipt_path end,
      bullion_year=case when v_has_pro then p_year else bullion_year end,
      purity=case when v_has_pro then nullif(trim(p_purity),'') else purity end,
      mint=case when v_has_pro then nullif(trim(p_mint),'') else mint end
  where id=p_holding_id and user_id=v_user_id
  returning * into v_holding;

  if v_holding.id is null then raise exception 'Holding not found'; end if;

  insert into public.transactions(
    user_id,type,holding_id,metal,product,quantity,weight_oz,total_oz,amount,transaction_date
  )
  values(
    v_user_id,'update',v_holding.id,v_holding.metal,v_holding.product,v_holding.quantity,
    v_holding.weight_oz,v_holding.total_oz,v_holding.cost_basis,current_date
  );

  return v_holding;
end;
$function$;
revoke all on function public.benza_update_holding_details(uuid,text,text,numeric,numeric,numeric,date,text,text,text,text,integer,text,text) from public, anon, authenticated, service_role;
grant execute on function public.benza_update_holding_details(uuid,text,text,numeric,numeric,numeric,date,text,text,text,text,integer,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.benza_update_holding_documents(p_holding_id uuid, p_photo_path text DEFAULT NULL::text, p_receipt_path text DEFAULT NULL::text)
 RETURNS holdings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_holding public.holdings;
  v_prefix text;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if not public.benza_is_pro(v_user_id) then
    raise exception 'Benza Bullion Pro is required for private inventory files';
  end if;
  if p_photo_path is null and p_receipt_path is null then
    raise exception 'No document update was provided';
  end if;

  v_prefix := v_user_id::text || '/inventory/';
  if p_photo_path is not null and left(p_photo_path, length(v_prefix)) <> v_prefix then
    raise exception 'Invalid photo path';
  end if;
  if p_receipt_path is not null and left(p_receipt_path, length(v_prefix)) <> v_prefix then
    raise exception 'Invalid receipt path';
  end if;

  update public.holdings
  set photo_path = coalesce(p_photo_path, photo_path),
      receipt_path = coalesce(p_receipt_path, receipt_path)
  where id = p_holding_id
    and user_id = v_user_id
  returning * into v_holding;

  if v_holding.id is null then
    raise exception 'Holding not found';
  end if;

  return v_holding;
end;
$function$;
revoke all on function public.benza_update_holding_documents(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.benza_update_holding_documents(uuid,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.benza_update_scanner_photos(p_holding_id uuid, p_paths text[])
 RETURNS holdings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user_id uuid:=auth.uid(); v_holding public.holdings;
begin
 if v_user_id is null then raise exception 'Authentication required'; end if;
 if not public.benza_is_pro(v_user_id) then raise exception 'Benza Bullion Pro is required for scanner photos'; end if;
 if p_paths is null or cardinality(p_paths)<1 or cardinality(p_paths)>2 then raise exception 'One or two scanner photos are required'; end if;
 if exists(select 1 from unnest(p_paths) p where p is null or p not like v_user_id::text||'/inventory/%' or not exists(select 1 from storage.objects o where o.bucket_id='holding-documents' and o.name=p)) then raise exception 'Invalid scanner photo'; end if;
 update public.holdings set scanner_photo_paths=p_paths where id=p_holding_id and user_id=v_user_id returning * into v_holding;
 if v_holding.id is null then raise exception 'Holding not found'; end if;
 return v_holding;
end $function$;
revoke all on function public.benza_update_scanner_photos(uuid,text[]) from public, anon, authenticated, service_role;
grant execute on function public.benza_update_scanner_photos(uuid,text[]) to authenticated;

CREATE TRIGGER benza_holdings_file_cleanup AFTER DELETE OR UPDATE OF photo_path, receipt_path, scanner_photo_paths ON public.holdings FOR EACH ROW EXECUTE FUNCTION benza_track_file_cleanup();

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('holding-documents','holding-documents',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf']);

create policy "Users manage own price alerts" on public.price_alerts for ALL to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users manage own notification preferences" on public.notification_preferences for ALL to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can delete own live chart state" on public.live_chart_state for DELETE to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can insert own live chart state" on public.live_chart_state for INSERT to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can update own live chart state" on public.live_chart_state for UPDATE to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "holding_docs_delete_own" on storage.objects for DELETE to authenticated using (((bucket_id = 'holding-documents'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));
create policy "holding_docs_insert_own" on storage.objects for INSERT to authenticated with check (((bucket_id = 'holding-documents'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text) AND public.benza_current_user_is_pro()));
create policy "holding_docs_select_own" on storage.objects for SELECT to authenticated using (((bucket_id = 'holding-documents'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));
create policy "holding_docs_update_own" on storage.objects for UPDATE to authenticated using (((bucket_id = 'holding-documents'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))) with check (((bucket_id = 'holding-documents'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text) AND public.benza_current_user_is_pro()));
create policy "Users can delete own portfolio snapshots" on public.portfolio_snapshots for DELETE to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can insert own portfolio snapshots" on public.portfolio_snapshots for INSERT to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can update own portfolio snapshots" on public.portfolio_snapshots for UPDATE to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));

grant insert, update, delete on public.live_chart_state, public.portfolio_snapshots, public.price_alerts to authenticated;
grant select, insert, update, delete on public.notification_preferences to authenticated;
revoke insert, update, delete, truncate on public.holdings, public.transactions from public, anon, authenticated;
