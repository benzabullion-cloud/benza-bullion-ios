begin;
reset role;
set "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000001';
set role authenticated;
select set_config('test.invite.group',public.collector_group_create('Invite QA','','Silver',true,'classic','IQ')::text,true);
do $$ begin
 if not exists(select 1 from public.collector_group_invite_candidates(current_setting('test.invite.group')::uuid,'qa 2') where id='00000000-0000-0000-0000-000000000002') then raise exception 'Partial name search failed'; end if;
end $$;
select public.collector_group_action(current_setting('test.invite.group')::uuid,'invite','00000000-0000-0000-0000-000000000002');
do $$ begin
 if not exists(select 1 from public.collector_group_sent_invites() where group_id=current_setting('test.invite.group')::uuid and profile_id='00000000-0000-0000-0000-000000000002') then raise exception 'Sent invite missing'; end if;
 if exists(select 1 from public.collector_group_invite_candidates(current_setting('test.invite.group')::uuid,'qa 2')) then raise exception 'Duplicate invite candidate'; end if;
end $$;
reset role;
set "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000003';
set role authenticated;
do $$ begin
 if exists(select 1 from public.collector_group_invite_candidates(current_setting('test.invite.group')::uuid,'qa')) then raise exception 'Unauthorized search'; end if;
 if exists(select 1 from public.collector_group_sent_invites() where group_id=current_setting('test.invite.group')::uuid) then raise exception 'Unauthorized invite list'; end if;
 begin
 perform public.collector_group_cancel_invite(current_setting('test.invite.group')::uuid,'00000000-0000-0000-0000-000000000002');
 raise exception 'Unauthorized cancellation succeeded';
 exception when others then if sqlerrm<>'Invitation unavailable' then raise; end if; end;
end $$;
reset role;
set "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000001';
set role authenticated;
select public.collector_group_cancel_invite(current_setting('test.invite.group')::uuid,'00000000-0000-0000-0000-000000000002');
do $$ begin
 if exists(select 1 from public.collector_group_sent_invites() where group_id=current_setting('test.invite.group')::uuid) then raise exception 'Cancelled invite remains'; end if;
end $$;
select public.collector_group_action(current_setting('test.invite.group')::uuid,'invite','00000000-0000-0000-0000-000000000002');
reset role;
set "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000002';
set role authenticated;
select public.collector_group_action(current_setting('test.invite.group')::uuid,'join',null);
reset role;
set "request.jwt.claim.sub"='00000000-0000-0000-0000-000000000001';
set role authenticated;
do $$ begin
 if exists(select 1 from public.collector_group_sent_invites() where group_id=current_setting('test.invite.group')::uuid) then raise exception 'Accepted invite remains'; end if;
 if exists(select 1 from public.collector_group_invite_candidates(current_setting('test.invite.group')::uuid,'qa 2')) then raise exception 'Existing member returned'; end if;
end $$;
reset role;
rollback;
