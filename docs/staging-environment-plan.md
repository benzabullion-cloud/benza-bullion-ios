# Staging environment bootstrap

Audit 2026-12-02: production has 32 public base tables and 56 recorded migrations; staging has 9 public base tables and 5 recorded migrations. The latter covers the original Community foundation. Migration versions differ even for matching names. Do not replay production migration history blindly.

## Isolation requirements
- Target only staging project `ntyxwzjbirqlhopjhnni` for feature testing. Production `wblibufurkquqgcavzim` is read-only during development except separately approved releases.
- Obtain a schema-only export; inspect constraints, RLS, grants, triggers, functions and storage policies. Exclude data, Vault secrets, API credentials, cron jobs and external webhooks. Audit function bodies for hard-coded project URLs and privileged calls before importing.
- Compare staging definitions rather than migration timestamps. Preserve existing staging fixtures where practical; do not drop objects without separate review.
- Use synthetic accounts and fixtures. Use sandbox StoreKit and isolated test push credentials/recipients. Do not register production device tokens or enable outbound notification jobs until isolation is verified.
- Deploy functions with staging-local configuration and verify no production writes. The existing notification-pricing-probe is an isolated read of the public pricing endpoint, not proof of full staging parity.
- Compare table/column types, constraints, indexes, RPC signatures, policies and storage permissions. Run tests against both the currently released client contract and candidate client.
- Confirm actual internal TestFlight backend configuration before labeling it staging. A separate build workflow alone does not isolate the backend.

## Release gates
Record schema parity evidence, test results, exact source versions and explicit owner deployment approval. Existing hourly production monitoring does not replace independent infrastructure monitoring. Do not automatically deploy or restore from a monitor.

## Missing production tables
benza_file_cleanup, benza_purchase_ownership, collector_group_bans, collector_group_invites, collector_group_members, collector_group_messages, collector_group_reports, collector_groups, community_alert_preferences, community_interactions, community_mentions, holdings, live_chart_state, market_notification_baselines, market_price_cache, notification_events, notification_preferences, notification_subscriptions, portfolio_notification_baselines, portfolio_snapshots, price_alerts, system_health, transactions, user_entitlements.

The list above is an audit snapshot; recheck counts before applying changes. Staging parity and platform deployment restrictions remain incomplete until actually verified.
