const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
(async()=>{
 const db=new PGlite();
 await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema storage;
  create table auth.users(id uuid primary key);
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims',true), ''), '{}')::jsonb;
  $$;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(bucket_id text references storage.buckets,name text primary key,created_at timestamptz not null default now());
  create function storage.foldername(value text) returns text[] language sql immutable as $$select string_to_array(value,'/')$$;
  alter table storage.objects enable row level security;
  grant usage on schema auth,storage to anon,authenticated;
  grant select on storage.objects to anon,authenticated;
  grant insert,update,delete on storage.objects to authenticated;
  create table public.notification_subscriptions(user_id uuid, enabled boolean);
  create table public.notification_events(user_id uuid, event_type text, event_key text, unique(user_id,event_type,event_key));
  insert into auth.users values ('${id(1)}'),('${id(2)}'),('${id(3)}');
 `);
 for (const migration of [
  '20261124212200_bullion_community.sql',
  '20261124234000_community_text_posts.sql',
  '20261124235100_community_profile_edits.sql',
  '20261125013000_community_comments.sql',
  '20261125140000_unique_community_display_names.sql',
  '20261125162000_community_avatars_and_review_alerts.sql',
  '20261127060000_community_comment_replies.sql',
  '20261127133000_preserve_removed_comment_threads.sql',
  '20261125180000_community_activity.sql',
  '20261127140000_community_mentions.sql',
  '20261127150000_community_activity_alerts.sql',
  '20261127151500_community_social_push.sql'
 ]) await db.exec(fs.readFileSync('supabase/migrations/'+migration,'utf8'));
 // Apply remaining Community migrations required by Groups using the existing isolated fixture.
 for (const migration of [
  '20261126010000_community_unblock_and_repeat_flags.sql',
  '20261126153000_community_repeat_post_reports.sql',
  '20261201090100_collector_groups.sql',
  '20261201090200_group_actions.sql',
  '20261201090300_group_owner_departure.sql',
  '20261201090400_group_reports_and_activity.sql',
  '20261201090500_group_notifications.sql',
  '20261201090600_group_mention_picker.sql'
 ]) await db.exec(fs.readFileSync('supabase/migrations/'+migration,'utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/20261201171044_group_photo_attachments.sql','utf8'));
 await db.exec(fs.readFileSync('tests/group-invite-migration.sql','utf8'));
 try {
  for (let n=1;n<=3;n++) {
   await db.exec(`reset role; set "request.jwt.claim.sub"='${id(n)}'; set role authenticated;
    insert into public.community_profiles(id,display_name) values ('${id(n)}','Group QA ${n}');`);
  }
  await db.exec('reset role');
  await db.exec('begin; alter table storage.objects add column version text');
  await db.exec(fs.readFileSync('supabase/migrations/20261212160000_profile_photos_and_app_activity.sql','utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/20261213190000_profile_photo_review.sql','utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/20261213210000_enable_registered_community_profile_photos.sql','utf8'));
  await db.exec(fs.readFileSync('tests/avatar-review.sql','utf8'));
  await db.exec('rollback');
  console.log('Standalone avatar reporting, moderator authorization, hiding and replacement passed');
  for (const test of ['group_schema_security.sql','group_behavior_security.sql','group_photo_security.sql','group_invite_security.sql']) {
   await db.exec(fs.readFileSync('supabase/tests/'+test,'utf8'));
   console.log(test+' passed');
  }
  await db.exec(fs.readFileSync('supabase/migrations/20261212160000_profile_photos_and_app_activity.sql','utf8'));
  await db.exec(fs.readFileSync('tests/profile-photos-and-activity.sql','utf8'));
  console.log('Profile photo ownership and activity reporting passed');
 } finally { await db.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
