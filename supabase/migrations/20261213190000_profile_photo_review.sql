-- No changes to feature eligibility. Restrict reads of a moderated version only.
create table benza_product_private.avatar_reports (
  subject_id uuid references auth.users(id) on delete cascade,
  revision text not null,
  reporter uuid references auth.users(id) on delete cascade,
  reason text not null check(reason in ('Privacy concern','Impersonation','Inappropriate content','Spam')),
  filed timestamptz not null default now(),
  resolved timestamptz,
  primary key(subject_id,revision,reporter),
  check(subject_id <> reporter)
);
create table benza_product_private.hidden_avatars (
  subject_id uuid references auth.users(id) on delete cascade,
  revision text not null, primary key(subject_id,revision)
);
revoke all on benza_product_private.avatar_reports, benza_product_private.hidden_avatars from public, anon, authenticated;
alter table benza_product_private.avatar_reports enable row level security;
alter table benza_product_private.hidden_avatars enable row level security;

create function benza_product_private.avatar_visible(path text, rev text) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select from benza_product_private.hidden_avatars h
   where path=h.subject_id::text||'/avatar.jpg' and h.revision=rev);
$$;
revoke all on function benza_product_private.avatar_visible(text,text) from public,anon;
grant execute on function benza_product_private.avatar_visible(text,text) to authenticated;
create policy benza_avatar_moderation on storage.objects as restrictive for select to authenticated
using (case when bucket_id='bullion-profile-photos' then
  name=auth.uid()::text||'/avatar.jpg' or benza_product_private.avatar_visible(name,version)
  else true end);

-- Invoker reads through the existing storage policies, including blocks.
create function public.benza_avatar_revision(target uuid) returns text
language sql stable security invoker set search_path='' as $$
 select version from storage.objects where bucket_id='bullion-profile-photos' and name=target::text||'/avatar.jpg';
$$;

create function public.benza_report_avatar(target uuid, rev text, category text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or auth.uid()=target or public.benza_profile_photos_enabled() is not true
   or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
   or benza_community_private.is_blocked(target)
   or not exists(select from public.community_profiles where id=target)
   or not benza_product_private.avatar_visible(target::text||'/avatar.jpg',rev)
   or not exists(select from storage.objects where bucket_id='bullion-profile-photos'
       and name=target::text||'/avatar.jpg' and version=rev)
 then raise exception 'Photo unavailable'; end if;
 insert into benza_product_private.avatar_reports(subject_id,revision,reporter,reason)
 values(target,rev,auth.uid(),category) on conflict do nothing;
end $$;

create function public.benza_avatar_queue()
returns table(subject_id uuid,revision text,reason text,display_name text)
language sql stable security definer set search_path='' as $$
 select r.subject_id,r.revision,string_agg(distinct r.reason,', '),p.display_name::text
 from benza_product_private.avatar_reports r
 join public.community_profiles p on p.id=r.subject_id
 join storage.objects o on o.bucket_id='bullion-profile-photos'
   and o.name=r.subject_id::text||'/avatar.jpg' and o.version=r.revision
 where r.resolved is null and public.benza_profile_photos_enabled()
 and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
 and exists(select from public.community_moderators where user_id=auth.uid())
 and not benza_community_private.is_blocked(r.subject_id)
 group by r.subject_id,r.revision,p.display_name order by min(r.filed) limit 50;
$$;

create function public.benza_resolve_avatar(target uuid,rev text,hide_photo boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if hide_photo is null or not exists(select from public.benza_avatar_queue() q where q.subject_id=target and q.revision=rev)
 then raise exception 'Review unavailable'; end if;
 update benza_product_private.avatar_reports set resolved=now()
 where subject_id=target and revision=rev and resolved is null;
 if not found then raise exception 'Already reviewed'; end if;
 if hide_photo then
   insert into benza_product_private.hidden_avatars values(target,rev)
   on conflict do nothing;
 end if;
end $$;
revoke all on function public.benza_avatar_revision(uuid), public.benza_report_avatar(uuid,text,text),
 public.benza_avatar_queue(), public.benza_resolve_avatar(uuid,text,boolean) from public,anon;
grant execute on function public.benza_avatar_revision(uuid), public.benza_report_avatar(uuid,text,text),
 public.benza_avatar_queue(), public.benza_resolve_avatar(uuid,text,boolean) to authenticated;
