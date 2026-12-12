-- Schema-only reconstruction of the already-installed staging portfolio tables.
-- For a fresh staging database only. Do not replay on the existing staging project.
create table public."holdings" (
  "id" uuid default gen_random_uuid() not null,
  "user_id" uuid not null,
  "metal" text not null,
  "product" text not null,
  "quantity" numeric(12,3) not null,
  "weight_oz" numeric(12,4) not null,
  "total_oz" numeric(14,4) not null,
  "cost_basis" numeric(14,2) not null,
  "purchase_date" date,
  "created_at" timestamp with time zone default now() not null,
  "serial_number" text,
  "notes" text,
  "photo_path" text,
  "receipt_path" text,
  "scanner_photo_paths" text[] default '{}'::text[] not null,
  "bullion_year" integer,
  "purity" text,
  "mint" text,
  constraint "holdings_pkey" PRIMARY KEY (id),
  constraint "holdings_mint_check" CHECK ((length(mint) <= 120)),
  constraint "holdings_metal_check" CHECK ((metal = ANY (ARRAY['gold'::text, 'silver'::text, 'platinum'::text, 'palladium'::text, 'copper'::text]))),
  constraint "holdings_purity_check" CHECK ((length(purity) <= 80)),
  constraint "holdings_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint "holdings_quantity_check" CHECK ((quantity > (0)::numeric)),
  constraint "holdings_total_oz_check" CHECK ((total_oz > (0)::numeric)),
  constraint "holdings_weight_oz_check" CHECK ((weight_oz > (0)::numeric)),
  constraint "holdings_cost_basis_check" CHECK ((cost_basis >= (0)::numeric)),
  constraint "holdings_bullion_year_check" CHECK (((bullion_year >= 1000) AND (bullion_year <= 9999)))
);
alter table public."holdings" enable row level security;
revoke all on public."holdings" from public, anon, authenticated;
grant all on public."holdings" to service_role;

create table public."transactions" (
  "id" uuid default gen_random_uuid() not null,
  "user_id" uuid not null,
  "holding_id" uuid,
  "type" text not null,
  "metal" text not null,
  "product" text not null,
  "quantity" numeric default 1 not null,
  "weight_oz" numeric default 0 not null,
  "total_oz" numeric default 0 not null,
  "amount" numeric default 0 not null,
  "transaction_date" date,
  "created_at" timestamp with time zone default now() not null,
  "sale_proceeds" numeric,
  "realized_gain" numeric,
  "cost_basis_removed" numeric,
  "holding_snapshot" jsonb,
  constraint "transactions_pkey" PRIMARY KEY (id),
  constraint "transactions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
alter table public."transactions" enable row level security;
revoke all on public."transactions" from public, anon, authenticated;
grant all on public."transactions" to service_role;

create table public."portfolio_snapshots" (
  "id" uuid default gen_random_uuid() not null,
  "user_id" uuid not null,
  "bucket_start" timestamp with time zone not null,
  "captured_at" timestamp with time zone default now() not null,
  "total_value" numeric(16,2) default 0 not null,
  "total_cost" numeric(16,2) default 0 not null,
  "gold_value" numeric(16,2) default 0 not null,
  "silver_value" numeric(16,2) default 0 not null,
  "platinum_value" numeric(16,2) default 0 not null,
  "palladium_value" numeric(16,2) default 0 not null,
  "copper_value" numeric(16,2) default 0 not null,
  "gold_price" numeric(16,6) default 0 not null,
  "silver_price" numeric(16,6) default 0 not null,
  "platinum_price" numeric(16,6) default 0 not null,
  "palladium_price" numeric(16,6) default 0 not null,
  "copper_price" numeric(16,6) default 0 not null,
  "created_at" timestamp with time zone default now() not null,
  constraint "portfolio_snapshots_pkey" PRIMARY KEY (id),
  constraint "portfolio_snapshots_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint "portfolio_snapshots_user_bucket_unique" UNIQUE (user_id, bucket_start)
);
alter table public."portfolio_snapshots" enable row level security;
revoke all on public."portfolio_snapshots" from public, anon, authenticated;
grant all on public."portfolio_snapshots" to service_role;

create table public."live_chart_state" (
  "user_id" uuid not null,
  "points" jsonb default '[]'::jsonb not null,
  "updated_at" timestamp with time zone default now() not null,
  constraint "live_chart_state_pkey" PRIMARY KEY (user_id),
  constraint "live_chart_state_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
alter table public."live_chart_state" enable row level security;
revoke all on public."live_chart_state" from public, anon, authenticated;
grant all on public."live_chart_state" to service_role;

create table public."user_entitlements" (
  "user_id" uuid not null,
  "tier" text default 'free'::text not null,
  "status" text default 'inactive'::text not null,
  "product_id" text,
  "original_transaction_id" text,
  "expires_at" timestamp with time zone,
  "trial_ends_at" timestamp with time zone,
  "last_verified_at" timestamp with time zone,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  constraint "user_entitlements_pkey" PRIMARY KEY (user_id),
  constraint "user_entitlements_tier_check" CHECK ((tier = ANY (ARRAY['free'::text, 'pro'::text]))),
  constraint "user_entitlements_status_check" CHECK ((status = ANY (ARRAY['inactive'::text, 'trial'::text, 'active'::text, 'grace'::text, 'expired'::text, 'revoked'::text]))),
  constraint "user_entitlements_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
alter table public."user_entitlements" enable row level security;
revoke all on public."user_entitlements" from public, anon, authenticated;
grant all on public."user_entitlements" to service_role;

create table public."benza_purchase_ownership" (
  "original_transaction_id" text not null,
  "user_id" uuid,
  "product_id" text not null,
  "signed_at" timestamp with time zone not null,
  "expires_at" timestamp with time zone,
  "status" text not null,
  "environment" text,
  "updated_at" timestamp with time zone default now() not null,
  constraint "benza_purchase_ownership_pkey" PRIMARY KEY (original_transaction_id),
  constraint "benza_purchase_ownership_status_check" CHECK ((status = ANY (ARRAY['active'::text, 'trial'::text, 'grace'::text, 'expired'::text, 'revoked'::text]))),
  constraint "benza_purchase_ownership_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL,
  constraint "benza_purchase_ownership_environment_check" CHECK ((environment = ANY (ARRAY['Production'::text, 'Sandbox'::text])))
);
alter table public."benza_purchase_ownership" enable row level security;
revoke all on public."benza_purchase_ownership" from public, anon, authenticated;
grant all on public."benza_purchase_ownership" to service_role;

create table public."portfolio_notification_baselines" (
  "user_id" uuid not null,
  "local_date" date not null,
  "total_value" numeric(18,2) default 0 not null,
  "captured_at" timestamp with time zone default now() not null,
  constraint "portfolio_notification_baselines_pkey" PRIMARY KEY (user_id, local_date),
  constraint "portfolio_notification_baselines_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
alter table public."portfolio_notification_baselines" enable row level security;
revoke all on public."portfolio_notification_baselines" from public, anon, authenticated;
grant all on public."portfolio_notification_baselines" to service_role;

create table public."price_alerts" (
  "id" uuid default gen_random_uuid() not null,
  "user_id" uuid not null,
  "metal" text not null,
  "direction" text not null,
  "target" numeric not null,
  "enabled" boolean default true not null,
  "is_triggered" boolean default false not null,
  "last_notified_at" timestamp with time zone,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  constraint "price_alerts_pkey" PRIMARY KEY (id),
  constraint "price_alerts_metal_check" CHECK ((metal = ANY (ARRAY['gold'::text, 'silver'::text, 'platinum'::text, 'palladium'::text, 'copper'::text]))),
  constraint "price_alerts_target_check" CHECK ((target > (0)::numeric)),
  constraint "price_alerts_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint "price_alerts_direction_check" CHECK ((direction = ANY (ARRAY['higher'::text, 'lower'::text]))),
  constraint "price_alerts_user_id_metal_direction_key" UNIQUE (user_id, metal, direction)
);
alter table public."price_alerts" enable row level security;
revoke all on public."price_alerts" from public, anon, authenticated;
grant all on public."price_alerts" to service_role;

grant select on public."holdings" to authenticated;
create policy staging_own_read on public."holdings" for select to authenticated using ((select auth.uid()) = user_id);
grant select on public."transactions" to authenticated;
create policy staging_own_read on public."transactions" for select to authenticated using ((select auth.uid()) = user_id);
grant select on public."portfolio_snapshots" to authenticated;
create policy staging_own_read on public."portfolio_snapshots" for select to authenticated using ((select auth.uid()) = user_id);
grant select on public."live_chart_state" to authenticated;
create policy staging_own_read on public."live_chart_state" for select to authenticated using ((select auth.uid()) = user_id);
grant select on public."user_entitlements" to authenticated;
create policy staging_own_read on public."user_entitlements" for select to authenticated using ((select auth.uid()) = user_id);
grant select on public."price_alerts" to authenticated;
create policy staging_own_read on public."price_alerts" for select to authenticated using ((select auth.uid()) = user_id);
