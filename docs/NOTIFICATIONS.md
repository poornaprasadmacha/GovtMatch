# Notifications and file storage

## Delivery flow

Notifications start paused. On resume, the scheduler discovers published job posts, official updates and published exam answer keys from the activation time. It also creates a deadline event for published applications closing within three days. Stable event identifiers suppress repeat discovery. Unpublished items and old events are excluded from new push fanout. Routine edits do not generate a new event unless they change the source identity. Review official updates in the existing admin publishing workflow.

The targeting engine uses the subscriber's selected alert types, departments, recruitment scope, states and the existing eligibility engine. It sends job alerts only when eligibility is confirmed from available profile and job rules. Unknown eligibility is excluded. Selecting all notifications opts into all selected types and bypasses individual job filtering. Exam answer-key alerts also require an active exam subscription. General updates without a job or exam association are available to users who explicitly choose all notifications.

FCM tokens are encrypted at rest and associated with the authenticated user. Up to ten active devices can be registered per account. Browser permission is requested only after a user action. A separate service worker handles background messages, with a foreground listener in the page. Notification clicks use safe internal paths and are recorded for the owning user. Invalid tokens are removed. The browser must support web push and use HTTPS or localhost. On iOS, supported versions require an installed web app. Live FCM delivery still needs a real Firebase project and browser test.

## Scheduling and queues

The separate Cloudflare Worker calls the authorised Pages endpoint every five minutes. Discovery, subscriber fanout, digest generation, delivery and cleanup run in separate bounded invocations to limit per-request work. The Worker can make up to twenty calls per trigger within a time budget. Delivery jobs and attempts are persisted in PostgreSQL, with unique keys, leases, retry limits and exponential backoff. Transactional messages take priority. Provider throttling defers delivery. An uncertain transactional send becomes UNKNOWN for administrator review so an accepted email is not automatically sent twice. Expired push leases may retry and the service worker groups notifications by delivery ID where supported. Monitor backlog against available capacity before enabling large audiences.

The digest cadence is every three days at 07:00 Asia/Kolkata by default, anchored on 1 January 2026. Administrators can change the time. A digest contains eligible events since the last confirmed window or consent, including carried-forward unconfirmed windows. Empty digests are not generated. A user has at most one pending review. If the event window exceeds 1,000 items, processing stops with an admin error for review. Large deployments should load-test and partition this workload before enabling delivery.

## Mailrelay review

The dashboard generates personalised HTML and exports selected records as CSV for administrator review. Mailrelay sending is a manual, approved campaign workflow. Confirm that the account supports the desired campaign personalisation and sending method before using the export. If it cannot send different HTML per recipient, prepare separate approved campaigns or use a supported template workflow. Never upload the entire CSV to a campaign without mapping fields and checking the recipient list.

Check Mailrelay suppressions and consent immediately before sending. Retain the provider's native unsubscribe mechanism. Import suppressed addresses through the administrator action. After verifying actual delivery in the provider report, confirm each digest with its campaign reference. Exporting does not mark a digest delivered. Cancel unwanted reviews explicitly. Keep exports private and delete them securely after use. A withdrawn consent cancels pending review and prevents further export. Previously downloaded files must still be checked before sending.

The application reserves Mailrelay capacity on export, using the configured renewal day and a conservative 500-per-day review limit when review mode is enabled. It estimates credits from the HTML size with an encoding margin and tracks contacts across cycles. Reservations can exceed actual sends. Re-export only reserves any increase in estimated credits within the same cycle. SendPulse reservations enforce hourly, daily and monthly application limits. These counters use UTC periods, which can differ from provider billing periods. The dashboard warns near configured limits. Provider dashboards remain authoritative, especially for external contacts, message size and sends.

## Preferences and privacy

Users select push and/or three-day email, alert types and personalised filters in account preferences. They may disable either channel at any time. An HMAC-signed unsubscribe link opens a confirmation page, and a POST records the opt-out. The link remains valid until the link secret is rotated. Never share digest exports or tokens. Authentication emails remain with Clerk.

## File storage

Administrators can upload PDF, PNG and JPEG files up to 10 MB through the protected upload endpoint. The server checks file signatures, uses content hashes for duplicate detection, and stores metadata in PostgreSQL. Public objects are served through the application with caching. Private files require an authorised session and a short-lived signed link. Prefer official source links for recruitment documents. Storage limits and operations are tracked locally, and abandoned reservations are cleaned up after seven days. Ready files are retained until an explicit retention procedure is agreed. Magic-byte validation does not scan for malware. Review untrusted files before publication.

## Testing

Run npm test, npm run lint, npm run typecheck and npm run build. The integration test is skipped unless TEST_COCKROACH_URL points to a disposable loopback database named gm_notification_test. Use TEST_COCKROACH_ALLOW_LOCAL_INSECURE=true only for that local test. Never point integration tests at production.

With a staging environment, test a signed-in user and an administrator, then publish a test job with a matching and nonmatching candidate. Check foreground and background push, denied permissions, device removal, duplicate prevention, click tracking and an expired token. Preview and export a digest, check the provider's suppression list, send a test campaign and confirm delivery. Test unsubscribe, retry after 429, an ambiguous email response, quota exhaustion and the scheduler heartbeat. Check the dashboard on desktop and mobile. Do not enable live delivery until the provider and billing settings are approved.
