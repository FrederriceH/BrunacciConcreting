# Brunacci Concreting

Open https://frederriceh.github.io/BrunacciConcreting/ in Safari, then Share → Add to Home Screen.

## Backup and recovery
Choose **More → Unlock backup** and enter the app password once. The phone remembers its connection. A replacement phone uses the same password to restore jobs, contractors, settings and file records. Photos download when opened; **Save all offline** downloads a job’s files.

The connection is stored encrypted in `public/backup-connection.json`. The password decrypts it locally; the access key is never committed as plaintext. Job records and photos are stored in `backup/` and `photos/` in the private source repository. Only `public/` is published.

Jobs, days, contractors, notes, expenses and downloaded photos work offline. Changes upload when the app is open with internet. Unsynced work still needs an exported backup. **Other options → Export backup** includes locally saved photos; exports exclude access keys.

GitHub Pages must be available for the repository’s visibility and account plan. Making a Pages repository private can disable its site on a free GitHub plan.

## Calendar
Swipe left/right to change month. Tap an empty day to create/link a job. Tap an occupied day to see its jobs. Use **Select days**, tap dates (including dates in different months), then **Continue**. Choose an existing/new job, each day’s Excavate/Prep/Pour type, working hours and contractors. Individual days remain editable under **Days**.

## Addresses
Address suggestions use Photon/OpenStreetMap with an Australian filter and Sydney location bias. Selecting a result sets the address and map coordinates. A unique house-number/street match can be applied automatically on save. Ambiguous addresses are retained for selection; the app does not invent precise pins. Offline addresses save immediately and retry matching when online. Address coverage depends on OpenStreetMap data. Map tiles require internet.

## Calendar sharing
Set the title and included fields in **More → Calendar sharing → Options**, then **Share calendar → + Calendar link**. For example, use `Sam - Work` with location on and crew/notes off.

Each link has separate saved options. Use **Apply options** to copy current options to an existing link. Anyone with its long random link can read the selected details. Subscription files are written under `public/calendars/`; GitHub Actions publishes them to Pages. Publishing takes time; calendars refresh periodically rather than instantly. Revoking deletes the published feed on the next deployment. Existing calendar caches may retain old entries until refreshed.

Open the link on iPhone to subscribe. In Google Calendar on a computer, use **Other calendars → From URL**. No Google client ID is needed for subscription sharing. This is one-way sharing; external edits do not change jobs.

## Contractor invitation responses (optional Google integration)
Automatic emailed invitations and RSVP tracking use the Google Calendar API. A GitHub access key cannot authorize Google. Enable Google Calendar API, create a Web OAuth client for origin `https://frederriceh.github.io`, and put its public client ID in `public/config.json` or Calendar options → Calendar connection. Configure consent/test users as required by Google. No client secret goes in the app.

Connect Google from a day’s **Crew** screen. Contractors accept the normal calendar invitation, and the app reads their response while the Google connection is active. Rescheduling requires reconfirmation. Google access tokens stay in memory and may require reconnecting.
