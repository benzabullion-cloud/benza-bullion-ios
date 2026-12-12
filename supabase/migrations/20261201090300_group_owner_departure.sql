-- Retain one owner when an account is permanently deleted.
create function benza_community_private.group_owner_departure() returns trigger
language plpgsql security definer set search_path='' as $$
declare successor uuid;
begin
 if old.role <> 'owner' then return old; end if;
 perform 1 from public.collector_groups where id=old.group_id for update;
 if not found then return old; end if;
 select profile_id into successor from public.collector_group_members
 where group_id=old.group_id and profile_id<>old.profile_id
 order by (role='leader') desc, profile_id limit 1 for update;
 -- A group being cascaded away has no parent row; the guard above skips it.
 if successor is null then delete from public.collector_groups where id=old.group_id;
 else update public.collector_group_members set role='owner' where group_id=old.group_id and profile_id=successor; end if;
 return old;
end $$;
revoke all on function benza_community_private.group_owner_departure() from public,anon,authenticated;
create trigger group_owner_departure after delete on public.collector_group_members
for each row execute function benza_community_private.group_owner_departure();

create function public.collector_group_remove_message(mid uuid)
returns void language plpgsql security definer set search_path='' as $$
declare gid uuid; author uuid; my_role text;
begin
 select group_id,profile_id into gid,author from public.collector_group_messages where id=mid;
 select role into my_role from public.collector_group_members where group_id=gid and profile_id=auth.uid() for share;
 if my_role is null or (author<>auth.uid() and my_role not in ('owner','leader')) then raise exception 'Removal unavailable'; end if;
 delete from public.collector_group_messages where id=mid;
end $$;
revoke all on function public.collector_group_remove_message(uuid) from public,anon;
grant execute on function public.collector_group_remove_message(uuid) to authenticated;
