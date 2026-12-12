-- Read-only schema regression checks. Run against an isolated database after applying Groups migrations.
begin;
do $$
declare t text; f text;
begin
 foreach t in array array['collector_groups','collector_group_members','collector_group_invites','collector_group_bans','collector_group_messages','collector_group_reports'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=t and c.relrowsecurity) then
   raise exception 'Missing RLS: %',t;
  end if;
  if has_table_privilege('anon','public.'||t,'SELECT') or has_table_privilege('anon','public.'||t,'INSERT') or has_table_privilege('anon','public.'||t,'UPDATE') or has_table_privilege('anon','public.'||t,'DELETE') then
   raise exception 'Unexpected anonymous access: %',t;
  end if;
  if has_table_privilege('authenticated','public.'||t,'INSERT') or has_table_privilege('authenticated','public.'||t,'UPDATE') or has_table_privilege('authenticated','public.'||t,'DELETE') then
   raise exception 'Unexpected direct authenticated writes: %',t;
  end if;
 end loop;
 foreach f in array array['collector_group_create(text,text,text,boolean,text,text)','collector_group_edit(uuid,text,text,text,boolean,text,text)','collector_group_action(uuid,text,uuid)','collector_group_send(uuid,text,uuid)','collector_group_send_tagged(uuid,text,uuid,uuid[])','collector_group_remove_message(uuid)','collector_group_report(uuid,uuid,text)','collector_group_review(uuid,boolean)'] loop
  if has_function_privilege('anon','public.'||f,'EXECUTE') then raise exception 'Anonymous RPC access: %',f; end if;
  if not has_function_privilege('authenticated','public.'||f,'EXECUTE') then raise exception 'Missing authenticated RPC access: %',f; end if;
 end loop;
 if has_function_privilege('authenticated','public.benza_pending_group_push()','EXECUTE') or has_function_privilege('anon','public.benza_pending_group_push()','EXECUTE') then
  raise exception 'Group push queue exposed to clients';
 end if;
 if not has_function_privilege('service_role','public.benza_pending_group_push()','EXECUTE') then raise exception 'Group push worker lacks access'; end if;
end $$;
rollback;
