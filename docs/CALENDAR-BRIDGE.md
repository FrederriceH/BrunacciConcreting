# Google Calendar without a Cloud Console client ID

Manual mode needs no setup: tap Google Calendar on a scheduled day and save the prefilled event in Google's own editor. Google may ask you to confirm sending invitations. Do not use manual mode for an event that is already synced automatically, to avoid duplicates.

Automatic mode uses a Google Apps Script deployed by the calendar owner. No separate OAuth Client ID is needed.

1. Open [script.new](https://script.new) while signed in as the calendar owner. Name it Brunacci Calendar.
2. Replace Code.gs with [calendar-bridge.gs](https://raw.githubusercontent.com/FrederriceH/BrunacciConcreting/main/docs/calendar-bridge.gs).
3. Under Services, click + and add **Google Calendar API** (Calendar, v3). Google manages the associated default Cloud project.
4. Select the setup function, click Run, and approve the requested calendar permissions. Copy the connection key from the execution log. Keep it private.
5. Deploy > New deployment > Web app. Execute as **Me**. Access **Anyone** (the bridge rejects every request without the private connection key). Copy the deployment URL ending in /exec.
6. In the concreting app, More > Connect Google Calendar, enter the deployment URL and key. A test request must succeed before the app saves the connection. If it fails, check the deployment settings and browser cross-origin access. Never put the key in GitHub or share it.

The script only handles Brunacci-marked events on the primary calendar and sends updates to guests. The key is stored locally on the phone, not synced to the backup repo. Remove the deployment to revoke access. Automatic sync runs while the app is open and online. A live Google deployment and an iPhone still need testing.
