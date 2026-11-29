# Gmail calendar setup

The phone app and shared calendar links are hosted on GitHub Pages. GitHub Actions runs the email/calendar processing. There is no separately deployed server and no ChatGPT dependency. Gmail is the mail transport; Google Calendar sign-in and a Google client ID are not used.

## Connect inside the app

1. Open **More → Set up Gmail**.
2. Enter the Gmail address. Tap **Get a Gmail app password**, name it Brunacci, and paste the 16 letters into the form. Google requires 2-Step Verification. Use this app password, not your usual Google password.
3. Tap **Connect Gmail**. The app reuses the existing private backup key, encrypts and saves the three GitHub Actions secrets, starts a connection test, checks inbox and sending access, then enables automatic invitations. No test invitations are sent during the connection check. After verification, real upcoming assigned work days are processed automatically.
4. If the app requests GitHub setup access, open **Create setup key**, select **BrunacciConcreting** only, generate the key with the prefilled Secrets and Actions permissions, and paste it into the setup form. This is separate from the narrower backup key and is used only for setup. It is not saved on the phone. You can revoke it afterward; expiry is prefilled to seven days.

If GitHub is slow to start the check, you can close the form and use **Check connection** later. The app also checks the result when reopened. Gmail rejection stays an error; delivery is enabled only after Gmail actually passes its check. No manually named secrets or Run workflow step is required.

Some managed Google accounts do not allow app passwords; the account administrator must allow them. Google requirements: https://support.google.com/mail/answer/185833 .

### What setup saves

The app encrypts credentials to GitHub's repository public key before upload and manages these Actions secrets automatically:

| Secret | Value |
| --- | --- |
| `CALENDAR_MAIL_USER` | Gmail address |
| `CALENDAR_MAIL_PASSWORD` | Gmail app password |
| `CALENDAR_BACKUP_TOKEN` | The already connected private backup key |

No passwords or setup keys are written into source files, job backups or local phone storage. During setup, scheduled delivery is paused while credentials are replaced. If setup fails partway through, use Connect Gmail again to finish it. Existing jobs/photos are preserved.

## Everyday use

- Saving or changing a job day backs it up. The next GitHub run sends an invitation/update automatically. Removing a contractor or cancelling/deleting a job/day sends cancellations for requests previously sent.
- Contractors should use **Email acceptance**, **Email maybe**, or **Email decline** in the message and press **Send** in the prefilled email composer, or reply **Accept**, **Maybe**, or **Decline** as the first line. Gmail's own calendar RSVP buttons can update a guest's calendar without sending an external organiser a reply. Native iTIP replies are still supported when actually delivered. Replies must come from the assigned email address and refer to the current invitation. Old responses cannot confirm a rescheduled day.
- Notifications in the app update when it fetches backup/calendar results. This does not add iOS push notification delivery.
- To share a read-only work calendar, use **More → Share calendar → + Calendar link**, choose the fields under Calendar options, then wait for the calendar workflow and Pages publication. Subscribe to the link from Apple/Google/Outlook. External calendar applications choose their own refresh interval. Removing a link withdraws it from Pages after the next publication but cannot erase previously downloaded copies.
- **Shared feeds are public:** the application repo is public. Only deliberately shared fields enter those files; private backups, photos, invoices, email addresses and invitation reply tokens stay in BCBackups. Do not include sensitive notes or crew names in a public feed.
- The phone can be closed or offline while GitHub processes mail. Phone changes must finish backup sync before GitHub can see them.

## Timing and delivery limits

The schedule requests a run every five minutes, offset from the hour. GitHub can delay or skip scheduled runs, so this is not an immediate dispatch service and is not suitable for urgent work changes. Use Run workflow when needed. GitHub may disable schedules in inactive public repositories after 60 days; re-enable the workflow if this happens. Gmail limits and anti-spam controls apply.

The processor reads recent matching contractor messages in Gmail All Mail (including archived mail), falling back to Inbox if All Mail is unavailable, without marking messages read or deleting them. A sender address is checked, but ordinary email is not strong identity verification.

Mail queue state is saved privately before sending. If SMTP delivery is interrupted after acceptance, the run marks it **uncertain** instead of automatically duplicating the email. Check Gmail Sent mail; do not blindly repeat delivery. Explicit Gmail rejections retry with backoff, at most four attempts. Repeated failure is visible in app status. Changing a work day creates a new version; older replies are ignored.

Changing the Gmail account changes the calendar organizer. Before handing over to Sam, remove your test jobs/days or cancel them from the app, let their cancellations send using your original Gmail account, disable delivery, replace the two mail secrets with Sam's credentials, and enable it again. Preserve real job/backup data. Do not simply replace secrets while test invitations are still active.

## Storage

Private BCBackups contains:
- `backup/state.json`: existing phone backup (jobs, contractors, settings, file metadata).
- `calendar/engine.json`: delivery queue, stable invitation IDs and reply tracking; only Actions writes this.
- `calendar/status.json`: current responses and delivery health read by the app.
- Existing photo/invoice files are unchanged.

Only explicit `public/calendars/<token>.ics` feeds are committed to the public app repo. GitHub Actions logs never intentionally include mailbox content or credentials. No private backup is uploaded as a workflow artifact.
