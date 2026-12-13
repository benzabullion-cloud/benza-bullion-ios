# Email verification hotfix — release and rollback checklist

Status: PR #64 at 8f36254d5ab18f51643d81f011a2851d6fe6acf8 is already in the ancestry of the combined 1.1.1 candidate at a639ad2f8cb0f9488023f83805699188fd388575. The latter is the pre-integration rollback point. Production deployment and Apple submission require separate founder approval.

## Internal verification
- Use Groups Internal TestFlight on `integration/auth-community-111-dec13` for the combined staging archive. Verify the environment marker, native OAuth host, confirmation page and StoreKit endpoint before distribution. Use fictional staging accounts. Keep tests/manual/staging-auth.html outside App/public and all public deployments.
- Verify registration, resend, leading-zero code, intentional confirmation and replay rejection, password reset, Apple and Google callbacks, guest access and account deletion using disposable staging accounts. Check holdings, Community and Groups. Verify staging's configured signup and password recovery landing pages before requesting mail.
- Native saved login, StoreKit and notification registration are production-only plugins. After separate approval, use the existing Groups Internal TestFlight 2 workflow on `release/community-groups-internal-1.1.1-additions` for production-connected device checks. Verify remembered login, Face ID, sandbox purchases, Founder access and notifications with approved test accounts. Never run an App Store workflow on these internal branches.
- Before activating any production email template, test Apple sign-in, Google sign-in and password recovery on the approved website deployment. Include the currently published App Store app in the controlled compatibility test before submission.

## Evidence (2026-12-09)
- Latest application candidate 144dc3f: production regression gate 48407414831 passed 100 Node tests and four Python tests; remaining workflows must be checked at the actual release SHA.
- Staging: nine registrations verified, zero unverified. Gmail and Yahoo inbox placement observed; iCloud received in Junk and verified; Outlook user-reported success, Microsoft-domain registration not independently established (one other-domain account verified).
- Live intentional confirmation and repeat-link rejection observed. A 56-character hosted token hash required correction; 56/64-character formats supported, Supabase validates actual tokens.
- Resend dashboard verified sending DNS records and reported valid DMARC. Per-message receiver authentication and future inbox placement not guaranteed. iCloud Junk remains an open deliverability risk. Original Yahoo incident cause unknown.
- Hourly aggregate verification monitor configured separately; confirm execution history and notification behavior before declaring operational. No individual account information in reports.

## Release prerequisites
1. Review candidate diff and verify all CI results at final SHA. Confirm website hosting publishes App/public/verify-email.html and App/public/support.html; verify support destination and response ownership. Ensure test harness is excluded from deployment.
2. Prepare isolated combined release with Community/Groups only after explicit founder instruction. Resolve shared index.html conflicts carefully; preserve auth, purchases, guest access, existing OAuth callbacks, password reset, and other features. Run combined tests and internal TestFlight before submission.
3. Keep current SMTP sender, DNS, redirect allowlist and password/OTP settings unchanged unless separately approved. Current support page uses benzabullion@gmail.com; do not assume a new sender mailbox exists or accepts replies. Evaluate sender change separately.
4. Save existing production signup email subject/body and deployment rollback reference securely (no tokens/secrets in repo). Obtain explicit production approval.
5. Publish the verification landing page and compatible website client FIRST. Validate the actual public URL without tokens, verify support link and no Vercel login, check CSP, caching, no analytics/token logging, no unintended changes to password reset/OAuth. Do not switch email template before page is reachable.
6. Only after website validation, activate the production signup template in Supabase. Leave all other templates unchanged. It must use fixed branded HTTPS verification URL, token hash fragment and code fallback. Older App Store clients can still confirm via link and then sign in with password; only updated clients support code entry.
7. With separate approval for controlled production test accounts, verify email authentication headers (SPF, DKIM, DMARC), inbox placement for Gmail/Yahoo/Outlook/iCloud, intentional confirmation, replay rejection and independent password login. Check original legacy confirmation redirects. No customer mail or manual confirmation.
8. Review iCloud placement and monitor alerts; record exceptions honestly. Proceed with combined Apple submission only after explicit approval and all agreed gates.

## Rollback
If new confirmations fail, restore previous signup template first, then roll back website/app as appropriate. Keep new verification page reachable during the lifetime of already-issued links (configured one hour; allow operational buffer). Do not invalidate existing users, disable confirmation, alter OAuth/password recovery, or delete accounts. Previously issued templates/links cannot be recalled. Recheck signup and login after rollback. Do not change DNS or sender as part of rollback unless separately necessary and authorized.

## Scope
No new services, costs, production exports, customer emails, database mutations or branch merges are authorized by this checklist.
