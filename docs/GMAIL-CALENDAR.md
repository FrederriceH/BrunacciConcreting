# Gmail calendar setup

The phone app and shared calendar links are hosted on GitHub Pages. GitHub Actions runs the email/calendar processing. There is no separately deployed server and no ChatGPT dependency. Gmail is the mail transport; Google Calendar sign-in and a Google client ID are not used.

## One-time activation

1. Use the Gmail account that should send work invitations. Turn on Google **2-Step Verification**, then create an **app password** at https://myaccount.google.com/apppasswords. Use a dedicated work mailbox if possible. Some managed Google accounts do not allow app passwords; the account administrator must allow them.
2. In the **BrunacciConcreting application repository** (not BCBackups), open Settings → Secrets and variables → Actions → New repository secret. Add:

   | Secret | Value |
   | --- | --- |
   | `CALENDAR_MAIL_USER` | The Gmail address, e.g. sam@gmail.com |
   | `CALENDAR_MAIL_PASSWORD` | The Google app password (spaces are stripped automatically) |
   | `CALENDAR_BACKUP_TOKEN` | A fine-grained GitHub key with **Contents: read and write**, scoped only to private `FrederriceH/BCBackups` |

   Do not put these values in source code, repository variables, issues, or the public calendar files. The app's ordinary backup key can remain on the phone. No mailbox password is sent to the phone app.
3. In the phone app, connect the private backup, then **More → Set up Gmail → Enable Gmail calendar → Save calendar setup**. This enables delivery for all future assigned work days. Assigning yourself using the Gmail sender address confirms you quietly without email.
4. In GitHub → Actions → **Gmail work calendar**, choose **Run workflow**. If GitHub asks to enable Actions, enable them. Successful runs update the private `calendar/status.json`; reopen the app or tap refresh to see the last check. The first run can send invitations for all upcoming assigned days, so review those first.
5. Test using a contractor email address you control. Add a future day, wait for the email, reply **Accept** on the first line, run the workflow again, then refresh the phone app. Test a moved day and cancellation too before relying on it for work.

No payment, Cloudflare account, Google Cloud project or separate host is required by this implementation. Gmail/ GitHub account limits still apply. App passwords require 2-Step Verification: https://support.google.com/mail/answer/185833 .

## Everyday use

- Saving or changing a job day backs it up. The next GitHub run sends an invitation/update automatically. Removing a contractor or cancelling/deleting a job/day sends cancellations for requests previously sent.
- Contractors can respond using their calendar app's invitation response, or reply **Accept**, **Maybe**, or **Decline** as the first line of the email. Replies must come from the assigned email address and refer to the current invitation. Old responses cannot confirm a rescheduled day. Native calendar response behaviour varies by mail/calendar client; plain email replies are the fallback.
- Notifications in the app update when it fetches backup/calendar results. This does not add iOS push notification delivery.
- To share a read-only work calendar, use **More → Share calendar → + Calendar link**, choose the fields under Calendar options, then wait for the calendar workflow and Pages publication. Subscribe to the link from Apple/Google/Outlook. External calendar applications choose their own refresh interval. Removing a link withdraws it from Pages after the next publication but cannot erase previously downloaded copies.
- **Shared feeds are public:** the application repo is public. Only deliberately shared fields enter those files; private backups, photos, invoices, email addresses and invitation reply tokens stay in BCBackups. Do not include sensitive notes or crew names in a public feed.
- The phone can be closed or offline while GitHub processes mail. Phone changes must finish backup sync before GitHub can see them.

## Timing and delivery limits

The schedule requests a run every five minutes, offset from the hour. GitHub can delay or skip scheduled runs, so this is not an immediate dispatch service and is not suitable for urgent work changes. Use Run workflow when needed. GitHub may disable schedules in inactive public repositories after 60 days; re-enable the workflow if this happens. Gmail limits and anti-spam controls apply.

The processor reads recent matching contractor messages in the Gmail Inbox without marking messages read or deleting them. Keep calendar replies in Inbox until processed. Filters that archive replies immediately can prevent detection. A sender address is checked, but ordinary email is not strong identity verification.

Mail queue state is saved privately before sending. If SMTP delivery is interrupted after acceptance, the run marks it **uncertain** instead of automatically duplicating the email. Check Gmail Sent mail; do not blindly repeat delivery. Explicit Gmail rejections retry with backoff, at most four attempts. Repeated failure is visible in app status. Changing a work day creates a new version; older replies are ignored.

Changing the Gmail account changes the calendar organizer. Before handing over to Sam, remove your test jobs/days or cancel them from the app, let their cancellations send using your original Gmail account, disable delivery, replace the two mail secrets with Sam's credentials, and enable it again. Preserve real job/backup data. Do not simply replace secrets while test invitations are still active.

## Storage

Private BCBackups contains:
- `backup/state.json`: existing phone backup (jobs, contractors, settings, file metadata).
- `calendar/engine.json`: delivery queue, stable invitation IDs and reply tracking; only Actions writes this.
- `calendar/status.json`: current responses and delivery health read by the app.
- Existing photo/invoice files are unchanged.

Only explicit `public/calendars/<token>.ics` feeds are committed to the public app repo. GitHub Actions logs never intentionally include mailbox content or credentials. No private backup is uploaded as a workflow artifact.
