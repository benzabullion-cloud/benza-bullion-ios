alter table public.community_alert_preferences add column group_invites timestamptz;
create table benza_community_private.group_message_mentions (
 message_id uuid references public.collector_group_messages on delete cascade,
 recipient uuid references public.community_profiles on delete cascade,
 primary key(message_id,recipient)
);
create function public.collector_group_send_tagged(gid uuid,message_body text,parent uuid,targets uuid[])
returns uuid language plpgsql security definer set search_path='' as $$
declare mid uuid;
begin
 if cardinality(targets)>10 then raise exception 'Too many mentions'; end if;
 mid:=public.collector_group_send(gid,message_body,parent);
 insert into benza_community_private.group_message_mentions
 select mid,p.id from public.collector_group_members m join public.community_profiles p on p.id=m.profile_id
 where m.group_id=gid and p.id=any(targets) and p.id<>auth.uid() and strpos(message_body,'@'||p.display_name)>0
 and not exists(select 1 from public.community_blocks where (blocker_id,blocked_id) in ((p.id,auth.uid()),(auth.uid(),p.id)));
 return mid;
end $$;
revoke all on function public.collector_group_send_tagged(uuid,text,uuid,uuid[]) from public,anon;
grant execute on function public.collector_group_send_tagged(uuid,text,uuid,uuid[]) to authenticated;
create function public.benza_pending_group_push()
returns table(user_id uuid,kind text,event_key text,group_id uuid)
language sql stable security definer set search_path='' as $$
 with messages as (
 select m.*,p.profile_id as parent_author from public.collector_group_messages m
 left join public.collector_group_messages p on p.id=m.reply_to where m.created_at>=now()-interval '1 day'
 ), candidates as (
 select m.group_id,m.profile_id as actor,gm.profile_id as recipient,m.id::text as key,m.created_at as at,
 case when m.parent_author=gm.profile_id and m.created_at>=pref.reply then 'group_reply' else 'group_mention' end as kind
 from messages m join public.collector_group_members gm on gm.group_id=m.group_id and not gm.muted
 join public.community_alert_preferences pref on pref.user_id=gm.profile_id
 where (m.parent_author=gm.profile_id and m.created_at>=pref.reply)
 or (m.created_at>=pref.mention and exists(select 1 from benza_community_private.group_message_mentions t where t.message_id=m.id and t.recipient=gm.profile_id))
 union all
 select i.group_id,i.sender_id,i.profile_id,concat(i.group_id,':',extract(epoch from i.sent_at)),i.sent_at,'group_invite'
 from public.collector_group_invites i join public.community_alert_preferences pref on pref.user_id=i.profile_id
 where i.status='pending' and i.sent_at>=pref.group_invites and i.sent_at>=now()-interval '1 day'
 and exists(select 1 from public.collector_group_members sender where sender.group_id=i.group_id and sender.profile_id=i.sender_id and sender.role in ('owner','leader'))
 and not exists(select 1 from public.collector_group_members recipient where recipient.group_id=i.group_id and recipient.profile_id=i.profile_id)
 and not exists(select 1 from public.collector_group_bans b where b.group_id=i.group_id and b.profile_id=i.profile_id)
 )
 select c.recipient,c.kind,c.key,c.group_id from candidates c where c.actor<>c.recipient
 and not exists(select 1 from public.community_blocks where (blocker_id,blocked_id) in ((c.actor,c.recipient),(c.recipient,c.actor)))
 and exists(select 1 from public.notification_subscriptions s where s.user_id=c.recipient and s.enabled)
 and not exists(select 1 from public.notification_events e where e.user_id=c.recipient and e.event_key=c.key
 and (e.event_type='community_'||c.kind or (c.kind in ('group_reply','group_mention') and e.event_type in ('community_group_reply','community_group_mention'))))
 order by c.at limit 200
$$;
revoke all on function public.benza_pending_group_push() from public,anon,authenticated;
grant execute on function public.benza_pending_group_push() to service_role;
