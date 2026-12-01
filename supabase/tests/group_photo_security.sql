reset role;
set "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000001';
set role authenticated;
select set_config('test.photo.group',public.collector_group_create('Photo QA','','Silver',true,'classic','PQ')::text,false);
insert into storage.objects(bucket_id,name) values ('bullion-group-photos',auth.uid()::text||'/'||current_setting('test.photo.group')||'/00000000-0000-0000-0000-000000000099.jpg');
select public.collector_group_send_photo(current_setting('test.photo.group')::uuid,'00000000-0000-0000-0000-000000000099','',null,array[]::uuid[]);
do $$ begin
 if not exists(select 1 from storage.objects where bucket_id='bullion-group-photos' and name like '%000000000099.jpg') then raise exception 'Owner cannot read photo'; end if;
end $$;
reset role;
set "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000003';
set role authenticated;
do $$ begin
 if exists(select 1 from storage.objects where bucket_id='bullion-group-photos' and name like '%000000000099.jpg') then raise exception 'Nonmember can read photo'; end if;
 begin
 insert into storage.objects(bucket_id,name) values('bullion-group-photos',auth.uid()::text||'/'||current_setting('test.photo.group')||'/00000000-0000-0000-0000-000000000098.jpg');
 raise exception 'Nonmember could upload';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
