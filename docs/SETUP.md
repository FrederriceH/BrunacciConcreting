# One-time setup

## Publish
Repository → Settings → Pages → **Source: GitHub Actions**.
Run **Publish phone app** under Actions if necessary.

App address: https://frederriceh.github.io/BrunacciConcreting/

Open in Safari → Share → Add to Home Screen.

## Private GitHub backup
Create **FrederriceH/BrunacciConcretingData**, set it to **Private**, and add a README.

Create a fine-grained personal access token in GitHub account settings:
- Only select the **BrunacciConcretingData** repository.
- **Contents → Read and write**. Metadata read access is automatic.
- Choose an expiry and keep the key in a password manager.

In the app, choose **More → Connect backup**. Enter the private repository name and access key.

Enter the key in the app, not in chat or source code. Public backup repositories are rejected. Credentials stay on the phone and are excluded from exports and synced settings.

ChatGPT's GitHub connection authorizes ChatGPT's tools; it does not give credentials to the app on a phone.

### Replacement phone
Open the app and reconnect the same repository. A new access key can be generated from the owning GitHub account; the original device/key is not required. Jobs, contractors and settings restore. Open photos to download them, or choose **Save all offline**.

Unsynced work still needs a local export or device backup.

## Calendar invitations and replies
The app calls Google Calendar directly from the browser. No custom backend is hosted outside GitHub.

In Google Cloud Console:
1. Enable **Google Calendar API**.
2. Configure the OAuth consent screen. In testing mode, add the owner's Google email as a test user.
3. Create a **Web application** OAuth client.
4. Add Authorized JavaScript origin **https://frederriceh.github.io**.
5. Put the public client ID in **public/config.json**, under **googleClientId**, or enter it in **More → Calendar options → Calendar connection**.

The client ID is public configuration. Do not put a client secret in the app.

Choose **Connect Calendar** and grant access to the owner's Google account. Its primary calendar handles work invitations.

Add contractor emails, open a booking's **Crew** button, and select **Send invite**. People respond through their normal calendar invitation. The response appears in the app after syncing with an active Google connection.

Google access is temporary: reconnect when prompted. Its access token is kept in memory and is never saved to GitHub.

## Wife's calendar
Set the title and fields in **Calendar options**. For example, **Sam - Work**, location on, crew/notes off.

Choose **Share calendar → + Share** and enter her name and email. Matching future bookings are sent as calendar invitations with selected fields. Google delivers to Google and non-Google addresses; Apple Calendar users may need to accept invitations.

Each share saves its own options. Use **Apply options** to update an existing share from current options. **Remove** cancels its entries when Calendar is next connected.

External calendar edits do not change app jobs.

## Extra recovery
**Export backup** includes records and locally downloaded photos, but no access keys. **Import backup** restores that file.

The private repository also keeps committed backup history. Monitor its size as photos accumulate. Removing an item from the app does not erase older GitHub commits.

Automated tests cover conflicts, privacy, binary photo storage, offline workflows and a simulated replacement phone. Test real GitHub/Google connections and a physical iPhone after setup.
