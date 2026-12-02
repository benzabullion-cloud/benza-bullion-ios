# Benza Bullion production release policy

Production Supabase: `wblibufurkquqgcavzim`. Staging Supabase: `ntyxwzjbirqlhopjhnni`. Never deploy feature work to production or change its configuration without explicit release approval. Never put production service credentials or customer data in staging or CI. TestFlight is not a staging backend unless its configuration explicitly points to staging.

## Mandatory release gate

1. Identify exact commit, environment, affected functions/migrations, supported App Store and submitted builds, and rollback plan. Freeze incompatible changes while Apple review is pending.
2. Run isolated CI and staging tests using synthetic accounts, including current released app API contracts, permissions, login, holdings, graph, prices, alerts, purchases, guest access, Community and account deletion as applicable. Record evidence and device QA. Never treat HTTP 200 alone as evidence of correct behavior.
3. Use additive, backwards-compatible migrations. Do not drop or rename live fields/RPCs or change units, authentication or response contracts until all supported versions are migrated. Check migration history; never reapply generated artifacts indiscriminately.
4. Record exact currently deployed function code/version, schema recovery strategy and known-good commit. Database rollback must be reviewed separately; do not assume destructive schema changes can be reversed safely.
5. Obtain explicit owner approval for the exact production scope. Deploy only the approved artifacts, not a whole feature branch. Emergency fixes follow the same narrow diff, rollback and verification rules, with documented exceptions approved by owner.
6. Verify production after deployment: all five quote timestamps and units, worker logs and health, recent snapshots, supported app flows and permissions. Monitor for regressions. Stop or roll back the approved component if criteria fail; do not silently deploy unrelated repairs.

## Recovery references (2026-12-01)

- Groups device-tested recovery: `d5191047993fe5f88418ad5251ced45234f8dfa5`; CI run 46812480271, job 143225901892. Recovery branch `recovery/groups-verified-2026-12-01`.
- Notification worker v38 candidate: `72d5298df145ac828023cdc62ed338d4d77b6566`; previous v37 source: `703d9595939a8dde1a98453c17eef28ff57adca5`. Reverting v37 restores the known pricing failure; use only if necessary to mitigate a worse regression.
- Pricing endpoint v26 and relay must be captured separately; do not assume repository matches production.

## Monitoring

Check provider quote timestamps, not merely cache fetch times; verify positive quotes for all five metals, stale flags, price errors, worker execution and snapshot cadence. Account for market closures. Existing hourly ChatGPT monitor is supplemental; faster independent infrastructure monitoring is not yet configured. Do not auto-deploy from monitoring.

This document is a required operational policy, not an enforced GitHub branch protection or deployment permission. Configure platform-side protections separately and verify them before claiming enforcement.
