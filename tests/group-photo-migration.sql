-- Draft migration: validate in isolated CI before generating the deployable migration.
alter table public.collector_group_messages add column photo_path text;
alter table public.collector_group_messages drop constraint collector_group_messages_body_check;
alter table public.collector_group_messages add constraint group_message_content check (
 length(trim(body)) <= 2000 and (length(trim(body)) > 0 or photo_path is not null)
), add constraint group_message_photo_path check (
 photo_path is null or photo_path = profile_id::text || '/' || group_id::text || '/' || id::text || '.jpg'
);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values ('bullion-group-photos','bullion-group-photos',false,5242880,array['image/jpeg']);
create policy group_photo_upload on storage.objects for insert to authenticated with check (
 bucket_id='bullion-group-photos' and exists (
 select 1 from public.collector_group_members m where m.profile_id=auth.uid()
 and name ~ ('^'||m.profile_id::text||'/'||m.group_id::text||'/[0-9a-f-]{36}[.]jpg$')
 ));
create policy group_photo_read on storage.objects for select to authenticated using (
 bucket_id='bullion-group-photos' and exists (
 select 1 from public.collector_group_messages m where m.photo_path=name
 ));
create function public.collector_group_send_photo(gid uuid,mid uuid,message_body text,parent uuid,targets uuid[])
returns uuid language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); object_path text;
begin
 if me is null or mid is null or message_body is null or coalesce(cardinality(targets),0)>10 then raise exception 'Invalid message'; end if;
 perform 1 from public.collector_group_members where group_id=gid and profile_id=me for share;
 if not found then raise exception 'Membership required'; end if;
 if parent is not null and not exists(select 1 from public.collector_group_messages m where m.id=parent and m.group_id=gid
 and not exists(select 1 from public.community_blocks where (blocker_id,blocked_id) in ((me,m.profile_id),(m.profile_id,me)))) then raise exception 'Reply unavailable'; end if;
 object_path:=me::text||'/'||gid::text||'/'||mid::text||'.jpg';
 if not exists(select 1 from storage.objects where bucket_id='bullion-group-photos' and name=object_path and created_at > now()-interval '1 hour') then raise exception 'Photo unavailable'; end if;
 insert into public.collector_group_messages(id,group_id,profile_id,body,reply_to,photo_path) values(mid,gid,me,trim(message_body),parent,object_path);
 insert into benza_community_private.group_message_mentions
 select mid,p.id from public.collector_group_members m join public.community_profiles p on p.id=m.profile_id
 where m.group_id=gid and p.id=any(targets) and p.id<>me and strpos(message_body,'@'||p.display_name)>0
 and not exists(select 1 from public.community_blocks where (blocker_id,blocked_id) in ((p.id,me),(me,p.id)));
 return mid;
end $$;
revoke all on function public.collector_group_send_photo(uuid,uuid,text,uuid,uuid[]) from public,anon;
grant execute on function public.collector_group_send_photo(uuid,uuid,text,uuid,uuid[]) to authenticated;

-- Moderators may inspect only photos attached to unresolved reports.
create function public.collector_group_report_photo(report uuid)
returns text language sql stable security definer set search_path='' as $$
 select m.photo_path from public.collector_group_reports r
 join public.collector_group_messages m on m.id=r.message_id
 where r.id=report and r.resolved_at is null
 and exists(select 1 from public.community_moderators where user_id=auth.uid())
$$;
revoke all on function public.collector_group_report_photo(uuid) from public,anon;
grant execute on function public.collector_group_report_photo(uuid) to authenticated;
create function public.collector_group_can_review_photo(object_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.collector_group_reports r
 join public.collector_group_messages m on m.id=r.message_id
 where r.resolved_at is null and m.photo_path=object_path
 and exists(select 1 from public.community_moderators where user_id=auth.uid()))
$$;
revoke all on function public.collector_group_can_review_photo(text) from public,anon;
grant execute on function public.collector_group_can_review_photo(text) to authenticated;
create policy group_photo_review on storage.objects for select to authenticated using (
 bucket_id='bullion-group-photos' and public.collector_group_can_review_photo(name)
);
-- Only the service worker can enumerate abandoned uploads. Never delete storage metadata directly.
create function public.collector_group_orphan_photos()
returns table(path text) language sql stable security definer set search_path='' as $$
 select o.name from storage.objects o
 where o.bucket_id='bullion-group-photos' and o.created_at < now()-interval '24 hours'
 and not exists(select 1 from public.collector_group_messages m where m.photo_path=o.name)
 order by o.created_at,o.name limit 100
$$;
revoke all on function public.collector_group_orphan_photos() from public,anon,authenticated;
grant execute on function public.collector_group_orphan_photos() to service_role;
