# Production recovery

Production project `wblibufurkquqgcavzim` is on Supabase Free as of December 2, 2026. Supabase recommends off-site logical dumps for Free projects. Managed backup history and PITR were unavailable for verification via the dashboard session. The existing backend archive is versioned source and function metadata only.

## Capture and retain the recovery set

1. Confirm the Supabase CLI and connection target are production. From an owner-controlled machine, use the Supabase linked-project backup procedure to capture schema, roles and data with the documented CLI options. Run the capture as a read-only operation. Keep secrets out of the command line, logs, source control and CI artifacts.
2. Export private object bytes independently from `holding-documents`, `bullion-community` and `bullion-group-photos` using the Storage API. Preserve keys, MIME types, sizes and checksums. A logical database backup preserves object metadata only.
3. Retain the SQL dumps and storage bytes together in owner-controlled encrypted storage. Record the UTC capture time, production project reference, source commit, checksums, and whether all components completed. Keep the decryption key separate and test access before relying on the backup.
4. Capture the exact Edge Function source, JWT configuration, deployed version and fingerprint. The December 2 archive is commit `a4fc3f22363fa895865cfac2c478197d5d7f2ef9`. Keep required runtime secret names and their recovery locations in the owner's secret manager.

## Drill and incident handling

Use a disposable isolated database with no connection to production. Exercise schema and application behavior with synthetic data. Customer-data restoration requires an explicitly approved, access-restricted recovery environment separate from development staging. Disable schedulers, mail and push before testing the recovery target. Verify schema, access rules, counts, checksums, storage links and application smoke flows before considering traffic changes.

Prefer a narrow rollback for a failed Edge Function release. Compare the archived source and fingerprint, redeploy just the approved known-good function with its archived JWT setting, and record the new deployment version. Verify all five quote timestamps, the alert worker, recent snapshots and supported app flows. Treat database restore as a separate owner-approved incident action. Never reset or overwrite production to test a recovery.

References: [Supabase backup retention](https://supabase.com/docs/guides/platform/backups), [Supabase CLI backup guide](https://supabase.com/docs/guides/deployment/ci/backups).
