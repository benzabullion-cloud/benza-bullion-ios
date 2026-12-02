-- Apply once to staging only after verifying the schema inventory.
create table public."benza_file_cleanup" (
  "path" text not null,
  "user_id" uuid not null,
  "queued_at" timestamp with time zone default now() not null,
  "attempts" integer default 0 not null,
  constraint "benza_file_cleanup_pkey" PRIMARY KEY (path),
  constraint "benza_file_cleanup_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
alter table public."benza_file_cleanup" enable row level security;
revoke all on public."benza_file_cleanup" from public, anon, authenticated;
grant all on public."benza_file_cleanup" to service_role;

create table public."notification_events" (
  "id" uuid default gen_random_uuid() not null,
  "user_id" uuid not null,
  "event_type" text not null,
  "event_key" text not null,
  "created_at" timestamp with time zone default now() not null,
  constraint "notification_events_pkey" PRIMARY KEY (id),
  constraint "notification_events_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint "notification_events_user_id_event_type_event_key_key" UNIQUE (user_id, event_type, event_key)
);
alter table public."notification_events" enable row level security;
revoke all on public."notification_events" from public, anon, authenticated;
grant all on public."notification_events" to service_role;

create table public."notification_preferences" (
  "user_id" uuid not null,
  "price_targets" boolean default true not null,
  "daily_summary" boolean default false not null,
  "big_market_moves" boolean default true not null,
  "portfolio_milestones" boolean default true not null,
  "daily_summary_hour" smallint default 8 not null,
  "big_move_percent" numeric(6,2) default 3.00 not null,
  "timezone" text default 'America/Chicago'::text not null,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  constraint "notification_preferences_pkey" PRIMARY KEY (user_id),
  constraint "notification_preferences_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint "notification_preferences_big_move_percent_check" CHECK ((big_move_percent > (0)::numeric)),
  constraint "notification_preferences_daily_summary_hour_check" CHECK (((daily_summary_hour >= 0) AND (daily_summary_hour <= 23)))
);
alter table public."notification_preferences" enable row level security;
revoke all on public."notification_preferences" from public, anon, authenticated;
grant all on public."notification_preferences" to service_role;

create table public."notification_subscriptions" (
  "id" uuid default gen_random_uuid() not null,
  "user_id" uuid not null,
  "endpoint" text not null,
  "p256dh" text not null,
  "auth" text not null,
  "enabled" boolean default true not null,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  constraint "notification_subscriptions_pkey" PRIMARY KEY (id),
  constraint "notification_subscriptions_endpoint_key" UNIQUE (endpoint),
  constraint "notification_subscriptions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
alter table public."notification_subscriptions" enable row level security;
revoke all on public."notification_subscriptions" from public, anon, authenticated;
grant all on public."notification_subscriptions" to service_role;
CREATE INDEX notification_subscriptions_user_id_idx ON public.notification_subscriptions USING btree (user_id);

CREATE INDEX holdings_user_id_idx ON public.holdings USING btree (user_id);
CREATE INDEX transactions_user_id_idx ON public.transactions USING btree (user_id);
CREATE INDEX portfolio_snapshots_user_time_idx ON public.portfolio_snapshots USING btree (user_id, captured_at DESC);
CREATE INDEX user_entitlements_status_idx ON public.user_entitlements USING btree (status, expires_at);
