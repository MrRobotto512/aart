# Getting started with AART

AART catalogues your vinyl and CDs. Your library is stored in **your own Google Drive**,
in a folder called `AART`. Nobody else, including whoever runs the app, can see it.

App link: **https://mrrobotto512.github.io/aart/**

## 1. Get access (one time)

AART is a small private app, so Google only lets in people on its guest list.
Send your **Gmail address** to the person who shared AART with you and wait until
they confirm you've been added.

## 2. Open the app

- **iPhone:** open the link in Safari → Share → **Add to Home Screen**.
- **Android:** open it in Chrome → ⋮ menu → **Add to Home screen** / **Install app**.
- **Computer:** open it in Chrome, Safari or Edge.

## 3. Connect your Google Drive

Go to **Settings → Connect Google Drive** and pick your Google account.

Google will say **"Google hasn't verified this app"**. That's expected for a small
private app: click **Continue**, then **Allow**. AART can only see the files it creates
itself, nothing else in your Drive.

While the app is in this "testing" stage, Google may ask you to sign in again about once a week.

## 4. Optional: cover-photo recognition (free)

To add an album by photographing its cover, AART uses Google's Gemini AI with **your own** key:

1. Go to <https://aistudio.google.com/apikey> and click **Create API key**.
2. Copy it and paste it into **Settings → Gemini API key**, then click outside the box.

The free tier is plenty for a personal collection. The key is saved in your own Drive,
so your other devices pick it up automatically.

## 5. Optional: Discogs (finds more barcodes)

1. Create a free account at <https://www.discogs.com>.
2. Go to <https://www.discogs.com/settings/developers> → **Generate new token**.
3. Paste it into **Settings → Discogs personal token**.

## Adding albums

- **Barcode:** tap **Add → Scan with camera** and point at the barcode. A USB or Bluetooth
  barcode scanner also works on a computer: just scan, anywhere in the app.
- **Cover photo:** **Add → Cover photo** (needs the Gemini key).
- **Search:** **Add → Search** by artist and album title.
- **Lots at once:** **Bulk** lets you paste or scan many barcodes in a row.

## Sharing a device

If two people use the same phone or computer, use **Settings → Disconnect / switch account**
and connect the other Google account. The app clears the previous person's library from
that device and loads the new one from their Drive.
