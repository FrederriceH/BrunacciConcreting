# Hosting and account setup

The repository is public source code. Jobs, contact details, photos, rates, backup exports and passwords must never be committed here.

## 1. Quick phone version
In GitHub → Settings → Pages, choose **GitHub Actions** as the build source if the Publish phone app workflow cannot enable Pages automatically. Re-run **Publish phone app** in Actions.

The expected URL after a successful deployment is:
https://frederriceh.github.io/BrunacciConcreting/

Without a configured backend this saves data on the current phone. After cloud setup, the same GitHub Pages app supports sign-in and online backup. It uses a bearer session over HTTPS so it does not depend on third-party cookies on iPhone. No private token is written into the public repository.

## 2. Full cloud version

### Deploy from GitHub (no local computer needed)
Create a Cloudflare account with Workers, D1 and R2 enabled. In this GitHub repository's Settings → Secrets and variables → Actions, add these **repository secrets**:

| Secret | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | A Cloudflare API token scoped to this account with Workers Scripts Edit, D1 Edit, Workers R2 Storage Edit, and Account Settings Read for provisioning |
| `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare account ID |
| `APP_PASSWORD` | Chosen account password, 12+ characters |
| `APP_SESSION_SECRET` | Random secret, 32+ characters; keep the same value across updates |
| `RESEND_API_KEY` | Optional email provider key |

Enter secrets in GitHub, not in chat or source files. Review any Cloudflare billing requirements before enabling R2.

The external deployment workflow is stored in `examples/cloud-deployment.yml` and is not active in the GitHub-only build. Only if you later choose external backend hosting, move it into `.github/workflows/cloud.yml`. Then go to Actions → **Publish cloud app** → **Run workflow**, enter the account email and optional verified email sender, and run it. It provisions the database and photo bucket, applies the schema, deploys the app and sets its secrets. It writes the public backend address into `public/config.json`, then republishes GitHub Pages. The Home Screen app keeps its GitHub Pages address. Work request pages and private calendar feeds use the backend's address. The cloud deployment is manual so it will not run before you configure credentials.

### Or deploy from a computer
Use a Cloudflare account with Workers, D1 and R2. R2 availability or usage may require billing setup; review Cloudflare's current plans before enabling it.

On a computer, with Node 24 and this repository cloned:
~~~sh
npm install
npx wrangler login
npx wrangler d1 create brunacci
npx wrangler r2 bucket create brunacci-photos
~~~
Add the returned D1 database ID as `database_id` in the `d1_databases` entry in `wrangler.jsonc`. Wrangler also supports automatic resource creation when no ID is provided.

Set `ACCOUNT_EMAIL` to the business owner's email in `wrangler.jsonc`. This is the account used to sign in. This version supports one business account shared across the owner's devices; contractors use individual invitation links.

Initialise the database:
~~~sh
npx wrangler d1 migrations apply brunacci --remote
~~~

Create a strong password (12+ characters) and a random session secret (32+ characters) using a password manager. Enter them through Wrangler's hidden prompts:
~~~sh
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
~~~
Do not paste these into chat or commit them. The session secret also protects work-request links; keep it stable. Rotate it if compromised.

Build and deploy:
~~~sh
npm run deploy
~~~
Set `apiBase` in `public/config.json` to the returned HTTPS Worker URL, commit it and publish GitHub Pages. Keep using the GitHub Pages URL on each phone. Sign in with `ACCOUNT_EMAIL` and the password above. The backend hosts the API, private calendar feeds and work request pages.

Existing phone-only jobs stay on the phone. Signing in queues them for cloud backup. On a new phone, open the same GitHub Pages address and sign in to pull saved jobs and settings.

## 3. Email requests
Create a Resend account and verify a sender/domain you control. Set `EMAIL_FROM` to that verified sender in `wrangler.jsonc`.
~~~sh
npx wrangler secret put RESEND_API_KEY
npm run deploy
~~~
Until email is configured, signed-in users can use **Get request link** and share it manually. Sending is explicit; assigning contractors does not email them.

## 4. Wife's calendar
In **More → Calendar options**, set the name and title (for example `Sam - Work`), booking types, jobs, and which details to share. Leave private notes and crew names off unless needed.

In **Shared calendars → Create calendar link**, use **Open in Calendar**, or copy the HTTPS URL and add it as a subscription in Apple Calendar or Google Calendar's **Other calendars → From URL**.

The subscription URL is a private bearer link. Anyone with it can read the selected fields. Revoke it from the app if shared accidentally. Change saved options and use **Apply options** on an existing feed to update it, or create a separate feed for different details.

A calendar download is a snapshot; a subscription follows changes.

## 5. Backups
Sync copies records, settings and photos to D1/R2. It is device-loss recovery and cross-device sync, not immutable historical backup. Export complete JSON backups regularly from the app, after saving any wanted cloud photos offline. D1 Time Travel and separate R2 backup policies can add historical recovery under your Cloudflare plan.

There is no direct Apple iCloud integration in this release. Network backup meets the same device restore requirement. No GitHub storage limit is used for business files.

## Checks and known limits
- Tests run in GitHub Actions; direct testing on a physical iPhone is still needed.
- Cookie sessions expire after 30 days; cached work remains available offline.
- Contractor request links expire after 180 days.
- New calendar subscriptions show only selected public fields. External calendars decide when they refresh.
- A date/time or address change requires the contractor to reconfirm. The owner sends a new request with **Send email**.
- Sending, syncing and uploads resume while the app is open; background execution on iOS is limited.
- Each image/PDF is limited to 8 MB. Photos are resized on-device to at most 2000px when the format is supported.
- The map uses online tiles. Saved addresses and job details work offline.
- The sign-in is a single business account; public user registration, password-reset emails and multiple employee permission levels are not included.
