create table public.collector_group_reports (
 id uuid primary key default gen_random_uuid(),
 group_id uuid not null references public.collector_groups on delete cascade,
 message_id uuid references public.collector_group_messages on delete cascade,
 reporter_id uuid not null references public.community_profiles on delete cascade,
 group_name text not null, message_body text,
 reason text not null check(length(trim(reason)) between 1 and 240),
 created_at timestamptz not null default now(), resolved_at timestamptz
);
create unique index group_report_open on public.collector_group_reports(group_id,reporter_id) where message_id is null and resolved_at is null;
create unique index group_message_report_open on public.collector_group_reports(message_id,reporter_id) where message_id is not null and resolved_at is null;
alter table public.collector_group_reports enable row level security;
revoke all on public.collector_group_reports from public,anon,authenticated;
grant select on public.collector_group_reports to authenticated;
create policy group_report_review on public.collector_group_reports for select to authenticated using(exists(select 1 from public.community_moderators where user_id=(select auth.uid())));

create function public.collector_group_report(gid uuid,mid uuid,explanation text)
returns void language plpgsql security definer set search_path='' as $$
declare title text; excerpt text;
begin
 select g.name into strict title from public.collector_groups g join public.collector_group_members m on m.group_id=g.id where g.id=gid and m.profile_id=auth.uid() for share;
 if mid is not null then
 select body into strict excerpt from public.collector_group_messages m where m.id=mid and m.group_id=gid and not exists(select 1 from public.community_blocks where blocker_id=auth.uid() and blocked_id=m.profile_id) for share;
 end if;
 insert into public.collector_group_reports(group_id,message_id,reporter_id,reason,group_name,message_body)
 values(gid,mid,auth.uid(),trim(explanation),title,excerpt) on conflict do nothing;
end $$;
create function public.collector_group_review(report uuid,remove_content boolean)
returns void language plpgsql security definer set search_path='' as $$
declare item public.collector_group_reports;
begin
 if not exists(select 1 from public.community_moderators where user_id=auth.uid()) then raise exception 'Moderator required'; end if;
 select * into strict item from public.collector_group_reports where id=report and resolved_at is null for update;
 if remove_content and item.message_id is not null then delete from public.collector_group_messages where id=item.message_id and group_id=item.group_id;
 elsif remove_content then delete from public.collector_groups where id=item.group_id;
 else update public.collector_group_reports set resolved_at=now() where id=report; end if;
end $$;

create function public.collector_group_activity()
returns table(group_id uuid, unread bigint, latest timestamptz, muted boolean)
language sql stable security invoker set search_path='' as $$
 select m.group_id,count(msg.id) filter(where msg.profile_id<>auth.uid() and msg.created_at>m.read_at),
 max(msg.created_at),m.muted from public.collector_group_members m
 left join public.collector_group_messages msg on msg.group_id=m.group_id
 where m.profile_id=auth.uid() group by m.group_id,m.muted,m.read_at
$$;
revoke all on function public.collector_group_report(uuid,uuid,text),public.collector_group_review(uuid,boolean),public.collector_group_activity() from public,anon;
grant execute on function public.collector_group_report(uuid,uuid,text),public.collector_group_review(uuid,boolean),public.collector_group_activity() to authenticated;
