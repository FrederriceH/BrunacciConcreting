# Brunacci Calendar

A small serverless calendar for the Brunacci app. The phone UI stays on GitHub Pages. This service runs on Cloudflare Workers with a private D1 database; Resend sends transactional email.

## Activate from the app

Open **More → Connect calendar service → Activate calendar service**.

1. Generate/copy a calendar access key in the app. Keep this key for Sam's replacement phone.
2. Open [Deploy Brunacci Calendar](https://deploy.workers.cloudflare.com/?url=https://github.com/FrederriceH/BrunacciConcreting/tree/main/calendar-service) and sign in to Cloudflare. The deployment creates its own database and runs migrations.
3. Enter these settings in Cloudflare's deployment form:

| Setting | Value |
| --- | --- |
| `ADMIN_KEY` | The random key generated in the app (at least 32 characters). |
| `RESEND_API_KEY` | An API key from your Resend account. |
| `OWNER_EMAIL` | Sam's email, or your email while testing. Own assignments confirm without sending mail. |
| `MAIL_FROM` | A verified Resend sender, e.g. `Brunacci <work@your-domain.com>`. |
| `APP_ORIGIN` | Leave `https://frederriceh.github.io`. |

4. Copy the deployed HTTPS `workers.dev` URL into the app, enter the same access key and connect. The service learns its public URL from this authenticated connection. No Google Calendar login is used after the switch.

Resend requires a verified sending domain for real contractor recipients. Its onboarding sender is restricted to the account's verified recipient, so use that only for your own test. Domain ownership/DNS access is needed to activate a production sender. Never put an API key in a public GitHub file. The deployment form accepts secrets privately.

The connect step asks before emailing new requests for upcoming assigned days. Old Google events remain in Google; inspect and remove duplicates there after migration. Do not wipe job data to switch calendar providers.

## What runs without the phone

- Emails are queued durably before a sync succeeds; the Worker attempts delivery immediately and retries through a five-minute Cron Trigger.
- Invitations and changed/cancelled days send email with a calendar attachment and an individual response link.
- Contractors use **Accept / Maybe / Decline** on the response page. Opening a link never changes attendance, which prevents email scanners accepting jobs.
- Accepted work appears in their personal subscription feed; declined/cancelled work is marked cancelled. Family subscription links use the app's title/location options.
- Accepted contractors receive one reminder during the 24 hours before a day starts. Own assignments are silent.
- Responses are saved directly to D1; Sam's app reads them on refresh or when reopened. This does not require the phone to be open for the response to be received.

**Calendar attachments are appointments, not a Google OAuth integration.** Responses are tracked through the email's response link. Pressing Accept inside an unrelated calendar app does not submit a response to Brunacci. Subscription refresh timing is controlled by Apple/Google/Outlook, so external updates are not guaranteed to be instant. Phone push notification delivery is not part of this calendar service.

## Storage and access

Only job title/address/status, day times/types, assigned contractor names/emails and sharing options are sent to this service. Prices, expenses, notes, photos and invoices remain in the existing GitHub backup/local storage.

The owner API uses a separate random bearer key. Response/subscription URLs are unguessable capability links: anyone possessing a link has its corresponding access. Tokens are never returned in public lists. Revoking a family feed disables its old URL. Schedule changes invalidate old response links. Personal feed tokens remain stable for calendar subscribers.

D1 writes use compare-and-swap with retries, including responses and the email queue. Missing records never erase server data. Older timestamps cannot overwrite newer records; conflicting same-timestamp edits are rejected. Database recovery is available through Cloudflare D1 Time Travel; protect the Cloudflare account and retain the GitHub job backup too.

Mail delivery uses persistent leases, bounded retries/backoff and Resend idempotency keys. After five failures or twenty hours it reports failure instead of claiming successful delivery. Fix the sender/provider configuration, then use More → Brunacci Calendar → Retry failed emails. This explicit retry may resend an email if its previous delivery result was uncertain. Do not promise exactly-once email delivery across arbitrary provider outages.

## CLI deployment alternative

From this repository:

```sh
cd calendar-service
npm ci
npx wrangler login
npx wrangler d1 create brunacci-calendar
```

Put the returned database ID in `wrangler.jsonc`, then configure `OWNER_EMAIL` and `MAIL_FROM`. Add secrets using `npx wrangler secret put ADMIN_KEY` and `npx wrangler secret put RESEND_API_KEY`. Run `npm run deploy`. The database migration is idempotent and included in deployment.

## Development and validation

The committed `worker.bundle.js` makes the deployment folder self-contained for Cloudflare's deploy flow. After editing source in the main repository, rebuild it:

```sh
calendar-service/node_modules/.bin/esbuild calendar-service/worker.js --bundle --format=esm --platform=browser --outfile=calendar-service/worker.bundle.js
npm test
npm run check --prefix calendar-service
```

CI checks that the committed bundle matches its sources, runs API tests with a real SQLite database and mocked email provider, and dry-runs the Cloudflare bundle. A dry run does not provision or activate a live Worker or verify email delivery.
