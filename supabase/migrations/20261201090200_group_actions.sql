alter table public.collector_groups add column finish text not null default 'classic'
 check (finish in ('classic','gold','silver','platinum','palladium','copper')),
 add column initials text not null default '' check(length(initials)<=3);
alter table public.collector_group_members add column muted boolean not null default false,
 add column read_at timestamptz not null default now();
create table public.collector_group_invites (
 group_id uuid references public.collector_groups on delete cascade,
 profile_id uuid references public.community_profiles on delete cascade,
 sender_id uuid references public.community_profiles on delete cascade,
 status text not null check(status in ('pending','declined')),
 sent_at timestamptz not null default now(), primary key(group_id,profile_id)
);
create table public.collector_group_bans (
 group_id uuid references public.collector_groups on delete cascade,
 profile_id uuid references public.community_profiles on delete cascade, primary key(group_id,profile_id)
);
create table public.collector_group_messages (
 id uuid primary key default gen_random_uuid(),
 group_id uuid not null references public.collector_groups on delete cascade,
 profile_id uuid not null references public.community_profiles on delete cascade,
 body text not null check(length(trim(body)) between 1 and 2000),
 reply_to uuid references public.collector_group_messages on delete set null,
 created_at timestamptz not null default now()
);
create index collector_group_chat_order on public.collector_group_messages(group_id,created_at,id);
alter table public.collector_group_invites enable row level security;
alter table public.collector_group_bans enable row level security;
alter table public.collector_group_messages enable row level security;
revoke all on public.collector_group_invites, public.collector_group_bans,public.collector_group_messages from public,anon,authenticated;
grant select on public.collector_group_invites,public.collector_group_messages to authenticated;
create policy my_group_invites on public.collector_group_invites for select to authenticated using(profile_id=(select auth.uid()));
create policy invited_group_preview on public.collector_groups for select to authenticated using(exists(
 select 1 from public.collector_group_invites i where i.group_id=id and i.profile_id=(select auth.uid()) and i.status='pending'));
create policy member_chat on public.collector_group_messages for select to authenticated using(public.collector_group_has_membership(group_id)
 and not benza_community_private.is_blocked(collector_group_messages.profile_id));
create function benza_community_private.group_text_allowed(t text) returns boolean language sql immutable set search_path='' as $$
 select t !~* '\m(kill[[:space:][:punct:]]+yourself|go[[:space:][:punct:]]+die|i[[:space:][:punct:]]+will[[:space:][:punct:]]+(kill|rape)[[:space:][:punct:]]+you|fuck(ing|er|ers)?|motherfuck(er|ers|ing)?|cunt(s)?)\M'
$$;
alter table public.collector_groups add check(benza_community_private.group_text_allowed(concat_ws(' ',name,bio,topic,initials)));
alter table public.collector_group_messages add check(benza_community_private.group_text_allowed(body));

create function public.collector_group_create(group_name text, group_bio text, group_topic text, private_group boolean, avatar_finish text, avatar_initials text)
returns uuid language plpgsql security definer set search_path='' as $$
declare gid uuid;
begin
 if not exists(select 1 from public.community_profiles where id=auth.uid()) then raise exception 'Create your Community profile first'; end if;
 insert into public.collector_groups(name,bio,topic,is_private,creator_id,finish,initials)
 values(trim(group_name),trim(group_bio),nullif(trim(group_topic),''),private_group,auth.uid(),avatar_finish,upper(trim(avatar_initials))) returning id into gid;
 insert into public.collector_group_members(group_id,profile_id,role) values(gid,auth.uid(),'owner');
 return gid;
end $$;

create function public.collector_group_action(gid uuid, action text, target uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); my_role text; their_role text; private_group boolean;
begin
 if me is null then raise exception 'Sign in required'; end if;
 select is_private into private_group from public.collector_groups where id=gid for update;
 if not found then raise exception 'Group unavailable'; end if;
 select role into my_role from public.collector_group_members where group_id=gid and profile_id=me;
 select role into their_role from public.collector_group_members where group_id=gid and profile_id=target;
 if action='decline' then
  update public.collector_group_invites set status='declined',sent_at=now() where group_id=gid and profile_id=me and status='pending';
 elsif action='join' then
  if exists(select 1 from public.collector_group_bans where group_id=gid and profile_id=me) or
   (private_group and not exists(select 1 from public.collector_group_invites i where i.group_id=gid and i.profile_id=me and i.status='pending' and exists(select 1 from public.collector_group_members sender where sender.group_id=gid and sender.profile_id=i.sender_id and sender.role in ('owner','leader')) and not exists(select 1 from public.community_blocks b where (b.blocker_id,b.blocked_id) in ((me,i.sender_id),(i.sender_id,me))))) then raise exception 'Group unavailable'; end if;
  insert into public.collector_group_members(group_id,profile_id,role) values(gid,me,'member') on conflict do nothing;
  delete from public.collector_group_invites where group_id=gid and profile_id=me;
 elsif my_role is null then raise exception 'Membership required';
 elsif action in ('mute','unmute','read') then
  update public.collector_group_members set muted=case when action='read' then muted else action='mute' end,
  read_at=case when action='read' then now() else read_at end where group_id=gid and profile_id=me;
 elsif action='leave' and my_role<>'owner' then
  delete from public.collector_group_members where group_id=gid and profile_id=me;
 elsif action='invite' and my_role in ('owner','leader') and their_role is null then
  if exists(select 1 from public.collector_group_bans where group_id=gid and profile_id=target) or exists(select 1 from public.community_blocks where (blocker_id,blocked_id) in ((me,target),(target,me))) then raise exception 'Invite unavailable'; end if;
  insert into public.collector_group_invites values(gid,target,me,'pending',now())
  on conflict(group_id,profile_id) do update set status='pending',sender_id=me,sent_at=now()
  where (collector_group_invites.status='declined' and collector_group_invites.sent_at < now()-interval '7 days')
     or (collector_group_invites.status='pending' and (
       not exists(select 1 from public.collector_group_members sender where sender.group_id=gid and sender.profile_id=collector_group_invites.sender_id and sender.role in ('owner','leader'))
       or exists(select 1 from public.community_blocks b where (b.blocker_id,b.blocked_id) in ((target,collector_group_invites.sender_id),(collector_group_invites.sender_id,target)))
     ));
 elsif action in ('promote','demote','transfer') and my_role='owner' and target<>me and their_role is not null then
  if action='transfer' then update public.collector_group_members set role='leader' where group_id=gid and profile_id=me; end if;
  update public.collector_group_members set role=case action when 'transfer' then 'owner' when 'promote' then 'leader' else 'member' end where group_id=gid and profile_id=target;
 elsif action in ('remove','ban') and (my_role='owner' or (my_role='leader' and their_role='member')) and their_role<>'owner' then
  delete from public.collector_group_members where group_id=gid and profile_id=target;
  delete from public.collector_group_invites where group_id=gid and profile_id=target;
  if action='ban' then insert into public.collector_group_bans values(gid,target) on conflict do nothing; end if;
 elsif action='delete' and my_role='owner' then delete from public.collector_groups where id=gid;
 else raise exception 'Action unavailable'; end if;
end $$;
create function public.collector_group_send(gid uuid, message_body text, parent uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare mid uuid;
begin
 perform 1 from public.collector_group_members where group_id=gid and profile_id=auth.uid() for share;
 if not found then raise exception 'Membership required'; end if;
 if parent is not null and not exists(select 1 from public.collector_group_messages m where m.id=parent and m.group_id=gid
 and not exists(select 1 from public.community_blocks where (blocker_id,blocked_id) in ((auth.uid(),m.profile_id),(m.profile_id,auth.uid())))) then raise exception 'Reply unavailable'; end if;
 insert into public.collector_group_messages(group_id,profile_id,body,reply_to) values(gid,auth.uid(),trim(message_body),parent) returning id into mid; return mid;
end $$;
revoke all on function public.collector_group_create(text,text,text,boolean,text,text),public.collector_group_action(uuid,text,uuid),public.collector_group_send(uuid,text,uuid) from public,anon;
grant execute on function public.collector_group_create(text,text,text,boolean,text,text),public.collector_group_action(uuid,text,uuid),public.collector_group_send(uuid,text,uuid) to authenticated;

-- Only the current owner may change the group identity or visibility.
create function public.collector_group_edit(gid uuid, group_name text, group_bio text, group_topic text, private_group boolean, avatar_finish text, avatar_initials text)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid := auth.uid();
begin
 if me is null then raise exception 'Sign in required'; end if;
 perform 1 from public.collector_groups where id=gid for update;
 if not found then raise exception 'Group unavailable'; end if;
 perform 1 from public.collector_group_members where group_id=gid and profile_id=me and role='owner' for share;
 if not found then raise exception 'Owner required'; end if;
 update public.collector_groups set name=trim(group_name),bio=trim(group_bio),topic=nullif(trim(group_topic),''),is_private=private_group,finish=avatar_finish,initials=upper(trim(avatar_initials)) where id=gid;
end $$;
revoke all on function public.collector_group_edit(uuid,text,text,text,boolean,text,text) from public,anon;
grant execute on function public.collector_group_edit(uuid,text,text,text,boolean,text,text) to authenticated;
