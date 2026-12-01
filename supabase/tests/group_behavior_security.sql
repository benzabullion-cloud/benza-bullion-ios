-- Run ONLY against a disposable, migrated database using a privileged SQL session.
-- Requires three existing disposable Community test profiles with no mutual blocks.
-- All changes are rolled back, including group creation.
begin;
do $$
declare owner_id uuid; member_id uuid; invitee_id uuid; gid uuid; blocked boolean;
begin
 select id into owner_id from public.community_profiles order by id limit 1;
 select id into member_id from public.community_profiles where id<>owner_id order by id limit 1;
 select id into invitee_id from public.community_profiles where id not in (owner_id,member_id) order by id limit 1;
 if owner_id is null or member_id is null or invitee_id is null then
  raise exception 'Three disposable Community profiles required';
 end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 gid:=public.collector_group_create('QA group','','',true,'classic','QA');
 if not exists(select 1 from public.collector_group_members where group_id=gid and profile_id=owner_id and role='owner') then
  raise exception 'Group creator did not receive owner role';
 end if;
 perform public.collector_group_edit(gid,'QA updated','','',true,'silver','QA');
 if not exists(select 1 from public.collector_groups where id=gid and name='QA updated' and is_private and finish='silver') then
  raise exception 'Owner edit failed';
 end if;
 perform set_config('request.jwt.claim.sub',member_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
 blocked:=false;
 begin
  perform public.collector_group_action(gid,'join',null);
 exception when others then
  if sqlerrm <> 'Group unavailable' then raise; end if;
  blocked:=true;
 end;
 if not blocked then raise exception 'Private group joined without invitation'; end if;
 blocked:=false;
 begin
  perform public.collector_group_send(gid,'Unauthorized test',null);
 exception when others then
  if sqlerrm <> 'Membership required' then raise; end if;
  blocked:=true;
 end;
 if not blocked then raise exception 'Nonmember sent message'; end if;
 -- Direct privileged fixture insert avoids dependence on preexisting block relationships.
 insert into public.collector_group_members(group_id,profile_id,role) values(gid,member_id,'member');
 blocked:=false;
 begin
  perform public.collector_group_edit(gid,'Unauthorized edit','','',false,'gold','NO');
 exception when others then
  if sqlerrm <> 'Owner required' then raise; end if;
  blocked:=true;
 end;
 if not blocked then raise exception 'Member edited group'; end if;
 blocked:=false;
 begin
  perform public.collector_group_action(gid,'delete',null);
 exception when others then
  if sqlerrm <> 'Action unavailable' then raise; end if;
  blocked:=true;
 end;
 if not blocked then raise exception 'Member deleted group'; end if;
 perform public.collector_group_send(gid,'Authorized test',null);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 perform public.collector_group_action(gid,'promote',member_id);
 if not exists(select 1 from public.collector_group_members where group_id=gid and profile_id=member_id and role='leader') then raise exception 'Promotion failed'; end if;
 -- Exercise stale invitation replacement after the original sender loses leadership.
 perform set_config('request.jwt.claim.sub',member_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'role','authenticated')::text,true);
 perform public.collector_group_action(gid,'invite',invitee_id);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 perform public.collector_group_action(gid,'demote',member_id);
 perform set_config('request.jwt.claim.sub',invitee_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',invitee_id,'role','authenticated')::text,true);
 blocked:=false;
 begin
  perform public.collector_group_action(gid,'join',null);
 exception when others then
  if sqlerrm <> 'Group unavailable' then raise; end if;
  blocked:=true;
 end;
 if not blocked then raise exception 'Revoked leader invitation accepted'; end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 perform public.collector_group_action(gid,'invite',invitee_id);
 if not exists(select 1 from public.collector_group_invites where group_id=gid and profile_id=invitee_id and sender_id=owner_id and status='pending') then raise exception 'Invalid invitation not replaced'; end if;
 perform set_config('request.jwt.claim.sub',invitee_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',invitee_id,'role','authenticated')::text,true);
 perform public.collector_group_action(gid,'join',null);
 if not exists(select 1 from public.collector_group_members where group_id=gid and profile_id=invitee_id and role='member') then raise exception 'Valid invitation not accepted'; end if;
 if exists(select 1 from public.collector_group_invites where group_id=gid and profile_id=invitee_id) then raise exception 'Accepted invitation not cleared'; end if;
 perform public.collector_group_action(gid,'leave',null);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 perform public.collector_group_action(gid,'promote',member_id);
 delete from public.collector_group_members where group_id=gid and profile_id=owner_id;
 if not exists(select 1 from public.collector_group_members where group_id=gid and profile_id=member_id and role='owner') then raise exception 'Owner succession failed'; end if;
 delete from public.collector_group_members where group_id=gid and profile_id=member_id;
 if exists(select 1 from public.collector_groups where id=gid) then raise exception 'Empty group not deleted'; end if;
end $$;
rollback;
