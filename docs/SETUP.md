# Brunacci Concreting

Open https://frederriceh.github.io/BrunacciConcreting/ in Safari, then Share → Add to Home Screen.

## Backup and recovery
The first launch asks for a GitHub backup access key. Sam enters it once; it is remembered on his phone. Cancel keeps local use available. **More → Connect backup** reconnects later. There is no bundled key or app password.

Create a fine-grained token with **Contents: Read and write** on **FrederriceH/BCBackups**. Include **FrederriceH/BrunacciConcreting** too if publishing shared calendar links. Keep `BCBackups` private. A replacement phone uses the same repository and a valid key to restore records; photos download when opened or via **Download for offline**.

`backup/state.json` and `photos/` go only to `BCBackups`. App code and explicitly shared calendar subscription files go to `BrunacciConcreting`, which can be public for free Pages hosting. Keys stay in the device database and are excluded from exported backups, synced settings and source code. Existing device data is retained when changing the backup destination.

Jobs, days, contractors, notes, expenses and downloaded photos work offline. Changes upload when the app is open with internet. Unsynced work still needs an exported backup. **Other options → Export backup** includes locally saved photos; exports exclude access keys.

Keep the app repository public to use free GitHub Pages. The separate backup repository stays private.

## Calendar
Swipe left/right to change month. Tap an empty day to create/link a job. Tap an occupied day to see its jobs. Use **Select days**, tap dates (including dates in different months), then **Continue**. Choose an existing/new job, each day’s Excavate/Prep/Pour type, working hours and contractors. Individual days remain editable under **Days**.

## Addresses
Address suggestions use Photon/OpenStreetMap with an Australian filter and Sydney location bias. Selecting a result sets the address and map coordinates. A unique house-number/street match can be applied automatically on save. Ambiguous addresses are retained for selection; the app does not invent precise pins. Offline addresses save immediately and retry matching when online. Address coverage depends on OpenStreetMap data. Map tiles require internet.

## Calendar sharing
Set the title and included fields in **More → Calendar sharing → Options**, then **Share calendar → + Calendar link**. For example, use `Sam - Work` with location on and crew/notes off.

Each link has separate saved options. Use **Apply options** to copy current options to an existing link. The selected calendar details are public, including the subscription file in the public app repository. Subscription files are written under `public/calendars/`; GitHub Actions publishes them to Pages. Publishing takes time; calendars refresh periodically rather than instantly. Revoking deletes the published feed on the next deployment. Existing calendar caches may retain old entries until refreshed.

Open the link on iPhone to subscribe. In Google Calendar on a computer, use **Other calendars → From URL**. No Google client ID is needed for subscription sharing. This is one-way sharing; external edits do not change jobs.

## Contractor invitation responses (optional Google integration)
Automatic emailed invitations and RSVP tracking use the Google Calendar API. A GitHub access key cannot authorize Google. Enable Google Calendar API, create a Web OAuth client for origin `https://frederriceh.github.io`, and put its public client ID in `public/config.json` or Calendar options → Calendar connection. Configure consent/test users as required by Google. No client secret goes in the app.

Connect Google from a day’s **Crew** screen. Contractors accept the normal calendar invitation, and the app reads their response while the Google connection is active. Rescheduling requires reconfirmation. Google access tokens stay in memory and may require reconnecting.

### Google Calendar sign-in and automatic work invitations
Configure the OAuth web application Client ID in public/config.json (googleClientId) once, enable Calendar API and allow the GitHub Pages origin in Google Cloud. Never add a client secret or refresh token to the public repository. The app then shows Sign in with Google in More. An unexpired browser session can be reused; Google requires a new user gesture once it expires. Future assigned work is automatically invited once connected; missing email is flagged. The signed-in account's primary calendar is used. ZIP exports contain saved photo bytes, not necessarily original camera resolution.


The app now includes its registered OAuth client ID in public/config.json. End users do not enter an ID or client secret. Go to More > Sign in with Google, grant Calendar access, and reconnect when Google expires the short-lived access token. Add permitted accounts under Google Auth Platform > Audience > Test users if the project is still in Testing.

Phone UX: refresh and notifications are available in the top bar. Contractor responses are checked every 30 seconds while the app is open and Google is connected; notification history is stored locally. OAuth access tokens are cached locally until expiry and are never included in backups. Google still requires a user gesture for a new token once it expires. Address-only edits preserve invitations and patch Google without guest emails (Google may not propagate silent updates to guest calendars). NSW address-point lookup is attempted before OpenStreetMap and never substitutes a road-only match for a numbered address.

Google Calendar connects directly with the registered Google sign-in. Valid sessions are remembered on the phone. Calendar sync and assigned-contractor invites run automatically while open and online. If Google access expires, the app attempts reconnecting on a job/day Save or Refresh tap; Google may require a confirmation. No custom backend or bridge is used. Jobs still save offline and pending calendar changes wait for reconnection.

Job costs include each assigned contractor’s current day rate once per calendar date, concrete booking price, and manually entered expenses. Concrete delivery is managed from the job’s Book concrete button; it records a booking arranged with the supplier. The legacy booked status displays as Planned and is removed from the status selector. Photos upload before their metadata and show pending status until sync completes. A map pin requires exact saved coordinates; unclear addresses are flagged and can be resolved with a suburb or a manual pin.

Version 2026.11.29.20: the compact job overview includes quote, cost breakdown, calculated surplus and quick actions. + Days opens calendar selection with that job preselected. New invoice files use invoices/ in the private backup; older invoices stored under photos/ remain readable. Expense Scan invoice opens the phone camera and attaches the captured image to the expense (no OCR or automatic amount extraction). Job photos and invoices have separate views, including the global file browser. Auto-confirmed calendar-owner responses do not create app notifications. Calendar swipes follow the finger and animate on release; Reduce Motion uses a short fade. Saving a typed address is immediate while exact pin resolution continues online.
