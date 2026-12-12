# Profile photos, app activity, and Yahoo sign-in

The migration installs these features with their switches off. Test with fictional accounts in staging first. Use the existing production approval process for deployment and activation.

## Profile photos

Deploy the account-deletion function with its new bucket cleanup before enabling profile photos. Confirm that Vault backups and recovery cover the new private bucket. Before public rollout, verify how a profile-only image can be reported and removed by moderation. Test upload, replacement, removal, account deletion, shared Group visibility, blocked collectors, and anonymous access. Users without a photo see initials.

## App activity

Install a daily cleanup for rows older than 90 UTC days before enabling collection. Keep the underlying account-level rows private and use the admin-only reports. The daily report counts unique signed-in iPhone accounts per screen or action. The return report follows each day's active accounts at +1 and +7 UTC days. It reports completed dates only and cannot reconstruct activity from before activation.

```sql
select * from public.benza_app_activity_daily order by activity_date desc, event;
select * from public.benza_app_return_rates order by cohort_date desc;
```

## Yahoo sign-in

Register a Yahoo developer application for the staging Supabase callback and configure a custom OAuth/OIDC provider with identifier `custom:yahoo`. Store the client secret in Supabase Auth. Confirm that Yahoo returns a verified email and that a matching existing account keeps its holdings. Test cancellation, an unrelated account, and a returning account on iPhone. Enable the Yahoo button switch only after the project-specific provider works. Verify Apple, Google and password sign-in on the same build.
