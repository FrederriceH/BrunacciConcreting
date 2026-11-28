# Brunacci Concreting
Offline-first phone app for jobs, contractors and work scheduling.

## Use the app
The phone app is hosted on GitHub Pages. It works locally without a server, including offline saves. A separate Cloudflare backend adds an account, private cloud backup, photos, shared calendars and work-request confirmations. The app continues to use the GitHub Pages address.

Open in Safari → Share → Add to Home Screen. Open once with internet before relying on offline use.

## Features
- Month calendar. Multiple prep and pour bookings per job, with assigned contractors.
- Reusable contractors, contact details, day rates and notes.
- Jobs with address, concrete supplier/booking, delivery time, area, thickness, volume and notes.
- Photos, invoices, receipts and expenses by job; overall photo gallery.
- Job pins and directions. Tap **Set map pin** on a job to place it.
- IndexedDB stores jobs, settings, edits, expenses and photos on the phone.
- Service worker saves the app itself for offline opening.
- Email work requests, Accept/Decline links and confirmation status.
- Private Apple/Google calendar subscriptions with selected fields, booking types and jobs.
- Email sign-in to a single business account. New devices pull jobs and settings.
- Private D1 database and R2 photos; no customer data goes into GitHub.
- Full JSON export/import of records and locally saved photo files.
- Conflicting edits are shown for manual resolution.

## Shared features
The current GitHub-only deployment saves work on each phone. Sign-in, shared backups, live contractor responses and calendar subscriptions need a running backend; GitHub Pages cannot execute it. Backend source is included for a later hosting decision. No external backend has been deployed.

## Optional backend setup
See [docs/SETUP.md](docs/SETUP.md). Cloud sign-in, sending email, sharing calendar feeds and multi-device sync are unavailable until this is completed. GitHub Pages cannot run the backend.

## Development
Node 24:
~~~sh
npm install
npm run build
npm test
npm run check
npm run dev
~~~
The build fetches the original business logo from brunacciconcreting.com and vendors Leaflet for offline loading. The emitted `dist/assets/branding.json` records the original asset URL, or null if the website could not be reached.

GitHub Actions tests calendar privacy, daylight saving, confirmations, authentication, conflict handling, and phone workflows in Chromium and WebKit, including offline reloads and photo persistence.

## Offline behaviour
| Works without reception | Needs a connection |
|---|---|
| Open app after first online visit | First sign-in on a new phone |
| Jobs, contractors, calendar, notes and expenses | Cloud backup and downloading uncached photos |
| Capture and view locally saved photos | Send requests and receive contractor responses |
| Export backup and calendar files | External calendar refresh and new map tiles |
| Queue edits, photos and work requests | Resolve conflicting changes from two devices |

Sync runs when the app is open, when it regains connection, and when reopened. iOS does not guarantee uploads while a web app is closed. Cloud photos are downloaded to the phone as viewed, or with **Save all offline** on a job.

The phone shows **On this phone**, **Offline**, **pending** or **Backed up**. Signing out removes phone copies and is blocked while work remains pending. Keep an export for work that has not reached the server; device/browser storage can be cleared by the user or operating system.

Calendar feeds are one-way from this app. Calendar changes outside the app do not edit jobs. External calendars control refresh timing. Confirmation uses the request page; accepting supplies an **Add to my calendar** download. Calendar providers may still ask the contractor to save it. Rescheduling, a changed address, or removing a contractor invalidates the old confirmation.

## Third-party software
Leaflet 1.9.4 (BSD-2-Clause), served locally from build output. OpenStreetMap tiles require internet; attribution is retained. No bulk tile downloads.
