# AART setup

AART is a static web app. It runs entirely in your browser and keeps your library in a
Google Drive folder called **AART** (`library.json`, `covers/`, `photos/`, `settings.json`).

You need to do four things once: put the app online, create a Google sign-in ID, get a
Gemini key, and (optionally) get a Discogs token.

## 1. Put the app online (GitHub Pages)

The camera only works on `https://` pages, so the app has to be hosted.

1. Create a new GitHub repository (it can be private only on paid plans; public is fine,
   there is no personal data in the code).
2. Push this folder to it.
3. Repository → **Settings → Pages** → Source: *Deploy from a branch*, branch `main`, folder `/ (root)`.
4. Your app URL will be `https://<your-username>.github.io/<repo-name>/`.

## 2. Google sign-in (for Drive)

1. Go to <https://console.cloud.google.com/> and create a project, e.g. **AART**.
2. **APIs & Services → Library** → enable **Google Drive API**.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform):
   - User type **External**, app name **AART**, your email as support and developer contact.
   - Scopes: add `.../auth/drive.file` (only files this app creates).
   - Audience / Test users: add your own Google account.
   - You can leave it in **Testing** mode. (In Testing mode Google may ask you to sign in again
     about once a week — that's expected.)
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**
   - Application type: **Web application**
   - Authorized JavaScript origins:
     - `https://<your-username>.github.io`
     - `http://localhost:8765` (for local testing)
   - No redirect URIs needed.
5. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) and either paste it into
   `js/config.js` (then you never type it again on any device) or into the app's Settings page.

## 3. Gemini API key (cover recognition)

1. Go to <https://aistudio.google.com/apikey> and create a key (you can pick the same AART project).
2. If Google Cloud lets you, open that key in **Credentials** → **Application restrictions: Websites** and
   add `https://<your-username>.github.io/*` and `http://localhost:8765/*`. (Keys made in AI Studio are
   sometimes tied to a service account and the option is greyed out; that's fine for a personal app.)
3. Paste it into the app's **Settings → Free keys → Gemini key**. It's saved to Drive, so your
   other devices pick it up after you connect Drive.

## 4. Discogs token (optional fallback)

1. Create an account at <https://www.discogs.com/>.
2. <https://www.discogs.com/settings/developers> → **Generate new token**.
3. Paste it into **Settings → Free keys → Discogs token**.

## Using it

- **iPhone:** open the URL in Safari → Share → **Add to Home Screen**.
- **MacBook:** open the URL in Chrome or Safari. Plug in or pair the scanner — it acts like a
  keyboard, so scanning anywhere in the app starts a lookup. On the confirm screen the camera
  starts automatically; press **Space** to capture your copy and **⌘↵** to save.
  Pick your camera (FaceTime, or your iPhone via Continuity Camera) in Settings.
- **First big load:** put the scanner in its offline/inventory mode, scan the shelf, then
  upload the stored codes into the **Bulk** page (or just scan with the Bulk page open).

## Local testing

```powershell
python -m http.server 8765
```

Then open <http://localhost:8765>.
