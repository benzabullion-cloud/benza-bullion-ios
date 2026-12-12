create table public.collector_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 64),
  bio text not null default '' check (length(bio) <= 160),
  topic text check (length(topic) <= 40),
  is_private boolean not null default true,
  creator_id uuid references public.community_profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.collector_group_members (
  group_id uuid not null references public.collector_groups(id) on delete cascade,
  profile_id uuid not null references public.community_profiles(id) on delete cascade,
  role text not null check (role in ('owner','leader','member')),
  primary key (group_id, profile_id)
);
create unique index collector_group_owner on public.collector_group_members(group_id) where role = 'owner';
create index collector_group_members_by_profile on public.collector_group_members(profile_id, group_id);

alter table public.collector_groups enable row level security;
alter table public.collector_group_members enable row level security;

create function public.collector_group_has_membership(target_group uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.collector_group_members m
    where m.group_id = target_group and m.profile_id = (select auth.uid()))
$$;
revoke all on function public.collector_group_has_membership(uuid) from public, anon;
grant execute on function public.collector_group_has_membership(uuid) to authenticated;
revoke all on public.collector_groups, public.collector_group_members from public, anon, authenticated;
grant select on public.collector_groups, public.collector_group_members to authenticated;
create policy group_directory on public.collector_groups for select to authenticated
using (not is_private or public.collector_group_has_membership(id));
create policy group_roster on public.collector_group_members for select to authenticated
using (public.collector_group_has_membership(group_id));
