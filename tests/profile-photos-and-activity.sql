do $$
begin
  if public.benza_profile_photos_enabled() or public.benza_yahoo_sign_in_enabled() then
    raise exception 'Optional features must start disabled';
  end if;
end
$$;

set "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000001';
set role authenticated;
select public.benza_record_app_activity('app_open');
reset role;

update benza_product_private.feature_settings set enabled=true where feature in ('profile_photos','app_activity');
set role authenticated;
insert into storage.objects(bucket_id,name)
values ('bullion-profile-photos','00000000-0000-0000-0000-000000000001/avatar.jpg');
do $$
begin
  insert into storage.objects(bucket_id,name)
  values ('bullion-profile-photos','00000000-0000-0000-0000-000000000002/avatar.jpg');
  raise exception 'A user uploaded another account photo';
exception when insufficient_privilege then null;
end
$$;
select public.benza_record_app_activity('app_open');
select public.benza_record_app_activity('app_open');
select public.benza_record_app_activity('portfolio');
select public.benza_record_app_activity('unexpected');
set "request.jwt.claims" = '{"is_anonymous":true}';
select public.benza_record_app_activity('groups');

do $$
begin
  if exists(select 1 from storage.objects where bucket_id='bullion-profile-photos') then
    raise exception 'Anonymous session could read a profile photo';
  end if;
  if has_table_privilege(current_user,'public.benza_app_activity_daily','select') then
    raise exception 'Account can read internal activity reports';
  end if;
end
$$;
reset "request.jwt.claims";
reset role;

do $$
begin
  if (select count(*) from benza_product_private.daily_activity) <> 2
  or (select coalesce(sum(active_accounts),0) from public.benza_app_activity_daily) <> 2 then
    raise exception 'Daily activity accepted a duplicate, anonymous, or unknown event';
  end if;
  if (select next_day_accounts from public.benza_app_return_rates limit 1) is not null then
    raise exception 'Incomplete next day reported as final';
  end if;
end
$$;
set role authenticated;
delete from storage.objects where bucket_id='bullion-profile-photos';
reset role;
do $$
begin
  if exists(select 1 from storage.objects where bucket_id='bullion-profile-photos') then
    raise exception 'Owner could not remove their avatar';
  end if;
end
$$;
