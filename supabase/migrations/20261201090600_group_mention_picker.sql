create function public.collector_group_mention_candidates(gid uuid,prefix text)
returns table(id uuid,display_name text) language sql stable security invoker set search_path='' as $$
 select p.id,p.display_name from public.collector_group_members m join public.community_profiles p on p.id=m.profile_id
 where m.group_id=gid and p.id<>auth.uid() and starts_with(lower(p.display_name),lower(prefix))
 and not benza_community_private.is_blocked(p.id)
 order by p.display_name,p.id limit 8
$$;
revoke all on function public.collector_group_mention_candidates(uuid,text) from public,anon;
grant execute on function public.collector_group_mention_candidates(uuid,text) to authenticated;
