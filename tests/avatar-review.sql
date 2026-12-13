update benza_product_private.feature_settings set enabled=true where feature='profile_photos';
insert into public.community_moderators(user_id) values('00000000-0000-0000-0000-000000000003') on conflict do nothing;
insert into storage.objects(bucket_id,name,version) values('bullion-profile-photos','00000000-0000-0000-0000-000000000001/avatar.jpg','a');
insert into public.community_posts(id,author_id,metal,item_type,caption) values ('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','silver','Coin','A silver Maple Leaf');
insert into storage.objects(bucket_id,name) values ('bullion-community','published/00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000010.jpg');
update public.community_posts set status='approved',published_at=now() where id='00000000-0000-0000-0000-000000000010';
set local role authenticated;
set local "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000002';
do $$
begin
 if public.benza_profile_photos_enabled() is not true then raise exception 'Registered user denied'; end if;
 perform set_config('request.jwt.claims','{"is_anonymous":true}',true);
 if public.benza_profile_photos_enabled() is not false then raise exception 'Guest allowed'; end if;
 perform set_config('request.jwt.claims','{}',true);
end $$;
do $$
declare target uuid:='00000000-0000-0000-0000-000000000001';
begin
 if public.benza_avatar_revision(target) is distinct from 'a' then raise exception 'Missing avatar'; end if;
 perform public.benza_report_avatar(target,'a','Spam');
 perform public.benza_report_avatar(target,'a','Spam');
 if exists(select from public.benza_avatar_queue()) then raise exception 'Queue exposed'; end if;
 begin
   perform public.benza_resolve_avatar(target,'a',true);
   raise exception 'Non-moderator hid photo';
 exception when raise_exception then if sqlerrm <> 'Review unavailable' then raise; end if; end;
end $$;
set local "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000003';
do $$
declare target uuid:='00000000-0000-0000-0000-000000000001';
begin
 if (select count(*) from public.benza_avatar_queue())<>1 then raise exception 'Queue failed'; end if;
 perform public.benza_resolve_avatar(target,'a',true);
 if public.benza_avatar_revision(target) is not null then raise exception 'Hidden avatar visible'; end if;
end $$;
set local "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000001';
update storage.objects set version='b' where bucket_id='bullion-profile-photos';
set local "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000002';
do $$
begin
 if public.benza_avatar_revision('00000000-0000-0000-0000-000000000001') is distinct from 'b'
 then raise exception 'Replacement hidden'; end if;
end $$;
