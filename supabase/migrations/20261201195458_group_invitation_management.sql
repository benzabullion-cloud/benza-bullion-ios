-- Add invitation management without changing existing invite acceptance.
create function public.collector_group_invite_candidates(gid uuid,search_text text)
returns table(id uuid,display_name text,avatar_style text,avatar_initials text)
language sql stable security definer set search_path='' as $$
 select p.id,p.display_name,p.avatar_style,p.avatar_initials from public.community_profiles p
 where auth.uid() is not null and length(trim(search_text)) between 2 and 32
 and exists(select 1 from public.collector_group_members m where m.group_id=gid and m.profile_id=auth.uid() and m.role in ('owner','leader'))
 and p.id<>auth.uid() and strpos(lower(p.display_name),lower(trim(search_text)))>0
 and not exists(select 1 from public.collector_group_members m where m.group_id=gid and m.profile_id=p.id)
 and not exists(select 1 from public.collector_group_bans b where b.group_id=gid and b.profile_id=p.id)
 and not exists(select 1 from public.community_blocks b where (b.blocker_id,b.blocked_id) in ((auth.uid(),p.id),(p.id,auth.uid())))
 and not exists(select 1 from public.collector_group_invites i where i.group_id=gid and i.profile_id=p.id and
 ((i.status='declined' and i.sent_at>=now()-interval '7 days') or
 (i.status='pending' and exists(select 1 from public.collector_group_members s where s.group_id=gid and s.profile_id=i.sender_id and s.role in ('owner','leader'))
 and not exists(select 1 from public.community_blocks b where (b.blocker_id,b.blocked_id) in ((p.id,i.sender_id),(i.sender_id,p.id))))))
 order by starts_with(lower(p.display_name),lower(trim(search_text))) desc,p.display_name,p.id limit 12
$$;
create function public.collector_group_sent_invites()
returns table(group_id uuid,group_name text,profile_id uuid,display_name text,avatar_style text,avatar_initials text,sent_at timestamptz)
language sql stable security definer set search_path='' as $$
 select i.group_id,g.name,i.profile_id,p.display_name,p.avatar_style,p.avatar_initials,i.sent_at
 from public.collector_group_invites i join public.collector_groups g on g.id=i.group_id
 join public.community_profiles p on p.id=i.profile_id
 join public.collector_group_members m on m.group_id=i.group_id and m.profile_id=auth.uid()
 where i.status='pending' and m.role in ('owner','leader') and (m.role='owner' or i.sender_id=auth.uid())
 and exists(select 1 from public.collector_group_members s where s.group_id=i.group_id and s.profile_id=i.sender_id and s.role in ('owner','leader'))
 and not exists(select 1 from public.community_blocks b where (b.blocker_id,b.blocked_id) in ((auth.uid(),p.id),(p.id,auth.uid()),(i.sender_id,p.id),(p.id,i.sender_id)))
 and not exists(select 1 from public.collector_group_members t where t.group_id=i.group_id and t.profile_id=i.profile_id)
 order by i.sent_at desc,i.group_id,i.profile_id limit 500
$$;
create function public.collector_group_cancel_invite(gid uuid,target uuid)
returns void language plpgsql security definer set search_path='' as $$
declare my_role text;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 perform 1 from public.collector_groups where id=gid for update;
 select role into my_role from public.collector_group_members where group_id=gid and profile_id=auth.uid();
 if my_role is null or my_role not in ('owner','leader') then raise exception 'Invitation unavailable'; end if;
 delete from public.collector_group_invites where group_id=gid and profile_id=target and status='pending'
 and (my_role='owner' or sender_id=auth.uid());
 if not found then raise exception 'Invitation unavailable'; end if;
end $$;
revoke all on function public.collector_group_invite_candidates(uuid,text),public.collector_group_sent_invites(),public.collector_group_cancel_invite(uuid,uuid) from public,anon;
grant execute on function public.collector_group_invite_candidates(uuid,text),public.collector_group_sent_invites(),public.collector_group_cancel_invite(uuid,uuid) to authenticated;
