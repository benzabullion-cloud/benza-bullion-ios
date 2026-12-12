create schema if not exists benza_product_private;
revoke all on schema benza_product_private from public, anon, authenticated;

create table benza_product_private.feature_settings (
  feature text primary key,
  enabled boolean not null default false
);
insert into benza_product_private.feature_settings (feature)
values ('profile_photos'), ('app_activity'), ('yahoo_sign_in');

create function public.benza_profile_photos_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select enabled from benza_product_private.feature_settings where feature = 'profile_photos';
$$;
revoke all on function public.benza_profile_photos_enabled() from public, anon, authenticated;
grant execute on function public.benza_profile_photos_enabled() to authenticated;

create function public.benza_yahoo_sign_in_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select enabled from benza_product_private.feature_settings where feature = 'yahoo_sign_in';
$$;
revoke all on function public.benza_yahoo_sign_in_enabled() from public, anon, authenticated;
grant execute on function public.benza_yahoo_sign_in_enabled() to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bullion-profile-photos', 'bullion-profile-photos', false, 1048576, array['image/jpeg']);

create policy benza_profile_photo_read on storage.objects for select to authenticated
using (
  bucket_id = 'bullion-profile-photos'
  and (select public.benza_profile_photos_enabled())
  and not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
  and (
    name = (select auth.uid())::text || '/avatar.jpg'
    or exists (
      select 1 from public.community_profiles p
      where name = p.id::text || '/avatar.jpg'
        and not benza_community_private.is_blocked(p.id)
    )
    or exists (
      select 1 from public.collector_group_members m
      where name = m.profile_id::text || '/avatar.jpg'
        and not benza_community_private.is_blocked(m.profile_id)
    )
  )
);
create policy benza_profile_photo_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'bullion-profile-photos' and name = (select auth.uid())::text || '/avatar.jpg'
  and (select public.benza_profile_photos_enabled())
  and not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
);
create policy benza_profile_photo_update on storage.objects for update to authenticated
using (
  bucket_id = 'bullion-profile-photos' and name = (select auth.uid())::text || '/avatar.jpg'
  and (select public.benza_profile_photos_enabled())
  and not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
)
with check (
  bucket_id = 'bullion-profile-photos' and name = (select auth.uid())::text || '/avatar.jpg'
  and (select public.benza_profile_photos_enabled())
  and not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
);
create policy benza_profile_photo_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'bullion-profile-photos' and name = (select auth.uid())::text || '/avatar.jpg'
  and (select public.benza_profile_photos_enabled())
  and not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
);

create table benza_product_private.daily_activity (
  activity_date date not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  event text not null check (event in ('app_open','portfolio','add_holding','holding_saved','markets','analytics','community','groups')),
  primary key (activity_date, user_id, event)
);
alter table benza_product_private.daily_activity enable row level security;

create function public.benza_record_app_activity(activity text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
    or not coalesce((select enabled from benza_product_private.feature_settings where feature = 'app_activity'), false)
    or activity is null or activity not in ('app_open','portfolio','add_holding','holding_saved','markets','analytics','community','groups')
  then return; end if;

  insert into benza_product_private.daily_activity (activity_date, user_id, event)
  values ((now() at time zone 'UTC')::date, actor, activity)
  on conflict do nothing;
end;
$$;
revoke all on function public.benza_record_app_activity(text) from public, anon, authenticated;
grant execute on function public.benza_record_app_activity(text) to authenticated;

create view public.benza_app_activity_daily as
select activity_date, event, count(*) as active_accounts
from benza_product_private.daily_activity
group by activity_date, event;
revoke all on public.benza_app_activity_daily from public, anon, authenticated;
grant select on public.benza_app_activity_daily to service_role;

create view public.benza_app_return_rates as
with cohorts as (
  select d.activity_date, d.user_id
  from benza_product_private.daily_activity d
  where d.event = 'app_open'
)
select c.activity_date as cohort_date, count(*) as opened_accounts,
  case when c.activity_date + 1 < (now() at time zone 'UTC')::date
    then count(n.user_id) end as next_day_accounts,
  case when c.activity_date + 7 < (now() at time zone 'UTC')::date
    then count(w.user_id) end as day_seven_accounts,
  case when c.activity_date + 1 < (now() at time zone 'UTC')::date
    then round(100.0 * count(n.user_id) / count(*), 2) end as next_day_percent,
  case when c.activity_date + 7 < (now() at time zone 'UTC')::date
    then round(100.0 * count(w.user_id) / count(*), 2) end as day_seven_percent
from cohorts c
left join cohorts n on n.user_id = c.user_id and n.activity_date = c.activity_date + 1
left join cohorts w on w.user_id = c.user_id and w.activity_date = c.activity_date + 7
group by c.activity_date;
revoke all on public.benza_app_return_rates from public, anon, authenticated;
grant select on public.benza_app_return_rates to service_role;
