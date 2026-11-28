# Brunacci Concreting
Offline-first iPhone app for jobs, contractors, photos and scheduling.

The app and its custom logic are hosted on GitHub Pages. The separate **private FrederriceH/BCBackups repository** stores backups and photos through GitHub's API. No separately hosted custom server is used.

Google Calendar handles calendar invitations, updates and contractor responses directly. Apple Calendar users receive normal calendar invitations.

## Features
- Month calendar; selectable excavate, prep and pour days; assigned contractors.
- Reusable contractors, contacts, usual rates and notes.
- Jobs with address, concrete booking, delivery time, area, thickness and volume.
- Photos, invoices, receipts, expenses and a gallery.
- Job map pins and directions.
- Offline editing and photo storage, with queued sync.
- Private GitHub backup and replacement-phone restore.
- Calendar invitations with acceptance shown as Confirmed.
- Custom shared calendar titles and selected fields.
- Conflict review and full backup export/import.

## Setup
See [docs/SETUP.md](docs/SETUP.md). Open in Safari → Share → Add to Home Screen.

Backup needs a private repository and a narrowly scoped access key entered in the app. Calendar invitations need a Google OAuth client ID and calendar connection. Local functions work before these are configured.

## Offline and recovery
IndexedDB stores phone data; a service worker caches the app. Sync runs while open, when connection returns and when reopened.

A replacement phone can reconnect the same private repository using a valid access key. Jobs, contractors, settings and photo metadata restore. Photos download when opened, or use **Save all offline** on each job.

Credentials stay on the phone and are excluded from backup files. A new GitHub key can be generated after phone loss. Unsynced work cannot be recovered from GitHub.

The app's calendar is authoritative. Google delivers invitations and stores replies while the app is closed. Replies refresh when its Google connection is active; Google periodically requires reconnecting. Schedule and location changes invalidate previous confirmations and send updates while connected.

## Development
Node 24:
~~~sh
npm install
npm test
npm run check
npm run build
npm run dev
~~~
The build downloads Brunacci's original logo and vendors Leaflet. GitHub Actions tests private backup, recovery, calendar privacy and offline phone workflows in Chromium and WebKit.

## Limits
Map tiles, sending invitations, uncached photos and syncing need internet. Files are limited to 8 MB; supported large photos resize to 2000 px. GitHub storage/API limits apply. The app does not have a separate email/password server or continuous background execution on iPhone.

Leaflet 1.9.4 is BSD-2-Clause licensed. OpenStreetMap attribution is retained; map tiles are not bulk downloaded.
