# Staging backend reconciliation

Target project: `ntyxwzjbirqlhopjhnni`. Compare the live catalog and migration ledger before applying any SQL.

| Staging ledger version | Source |
| --- | --- |
| 20261202064314 | `staging-support-tables.sql` |
| 20261202064353 | `portfolio-security.sql` |
| 20261202064523 | Ordered source list and SHA-256 digests in `community-groups-sources.json`. The original text-filter transaction delimiters were removed for the enclosing migration transaction. |
| staging_market_baseline_precision | `market-baseline-precision.sql` |

`portfolio-foundation.sql` reconstructs tables installed before this reconciliation. It is the schema-only starting point for a fresh staging database. `verify-portfolio.sql` exercises synthetic Free and Pro accounts in a rollback transaction.

All six application functions run in staging at version 1. Every staged function validates its Supabase project URL. The staging alerts function is a dry-run price diagnostic. Delivery and device registration are disabled. No production worker schedules or credentials are required.
