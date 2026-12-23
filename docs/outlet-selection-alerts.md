# Selection email pilot

Publication never enqueues mail. Following starts muted. Only a signed-in follower can switch on the bell. Changing the account email clears that choice. Unfollowing deletes it. The public email link carries a single-subscription token in the fragment and requires a POST, so fetching the link alone cannot unsubscribe someone. The Resend unsubscribe link is global.

The Outlet owner reviews a published revision and the current count, then explicitly confirms. A reservation consumes one of two slots per Outlet for the week starting Monday in America/Sao_Paulo. A selection can be submitted only once, including across republications. The worker intersects the original opt-ins with current, active, unsuppressed followers. A withdrawn or replaced revision, change of owner, expired week or empty audience cancels the queued send. Disabling a pilot cancels queued sends and pauses existing subscriptions.

## Controlled rollout

The pilot starts empty. The website can queue requests but never calls the marketing provider. The separate worker needs a long-running process or a scheduler. Keep it off in previews and CI. No transactional credentials or endpoints are used.

1. Apply normal Prisma migrations and the existing administrator feature backfill for `manage:outlet_alert_pilot`.
2. Use a dedicated Resend Marketing environment with two private, empty segments and two string contact properties named `manifold_alert_1` and `manifold_alert_2`. Reserve both segments for this worker. Disable link tracking for the pilot to preserve unsubscribe fragments. Only use synthetic recipients for acceptance testing. Never reuse production segments for tests.
3. Give the worker the same Postgres settings as the app and direct session access to that database. Configure `OUTLET_RESEND_KEY`, `OUTLET_ALERT_FROM` (verified sender), `OUTLET_SEGMENT_1` and `OUTLET_SEGMENT_2` in its private environment. The key needs contact, segment and Broadcast access. There is no fallback to the application's transactional key.
4. Only after approval to contact Resend, set `OUTLET_MARKETING_ENABLED=true` on the worker. Run `npm run alerts:worker` for one pass or `npm run alerts:worker -- --watch` for a pass every minute after the previous pass completes. Each pass can submit one confirmed campaign. A session advisory lock excludes concurrent workers. Keep the worker running for opt-out reconciliation even when no sends are scheduled.
5. In Backoffice, enable the pilot on up to two controlled Outlets. Check the public bell, owner preview and skip action before confirming. Verify the Portuguese message, selection link, both unsubscribe links, and isolation between Outlets in the controlled inbox. The links target the public Manifold host. Verify the target environment before enabling any campaign.

## Operations

- The worker paginates contacts, imports global opt-outs, synchronizes each dedicated segment and checks its exact membership before submission. It never restores a global opt-out. Only contacts created by this pilot with no remaining segment are removed. Reserve the environment for these subscriptions. At the 1,000-contact ceiling it continues processing removals and blocks additions beyond the ceiling.
- Check `outlet_broadcasts` by ID and status. The Broadcast name is `Manifold <id>`. The worker creates an unsent draft, rechecks consent, the pilot and the reviewed revision, then saves the draft ID before requesting delivery. Failed rechecks discard the draft. After a timeout creating a draft, an unused draft can remain in Resend. Never send it manually. Only the ID stored in the database is authorized. While `submitting` or `submitted`, the worker freezes segment changes and polls that ID. A `sent` result completes the job even if the send response was lost. If the status does not advance, inspect it in Resend before manual reconciliation. Never retry an ambiguous submission. A campaign already handed to the provider cannot be recalled here.
- To pause an Outlet, disable its pilot in Backoffice. To halt all provider access, stop the worker and unset the enable flag. Check the outstanding queue before resuming. Avoid logging addresses, subscription tokens and provider credentials.

See the [Broadcast API](https://resend.com/docs/api-reference/broadcasts/create-broadcast) and [contact segments](https://resend.com/docs/api-reference/contacts/add-contact-to-segment).
