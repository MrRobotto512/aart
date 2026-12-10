# AART — your physical media library

Catalogue your **vinyl, CDs, cassettes, DVDs, Blu-rays and 4K Ultra HD discs** from your phone or laptop.
Scan a barcode, snap the cover or search by title, and AART fills in the details and artwork.
Your library lives in **your own Google Drive**, and you can browse it as a grid or as a 3D shelf of real-looking cases.

**Open the app:** https://mrrobotto512.github.io/aart/

<p align="center"><img src="docs/screenshots/shelf.jpg" alt="The 3D shelf: records, CDs, tapes and films as real-looking cases" width="800"></p>

## Scan to get started

Point your phone's camera at a code.

<table>
  <tr>
    <td align="center"><a href="mailto:ryandroid956@gmail.com?subject=AART%20access%20request&body=Hi%21%20Please%20add%20me%20to%20AART.%20My%20Gmail%20address%20is%3A%20"><img src="docs/qr/aart-request-access.svg" width="180" alt="QR code: request access"></a><br><b>1. Request access</b><br><sub>Opens an email; add your Gmail and send</sub></td>
    <td align="center"><a href="https://mrrobotto512.github.io/aart/"><img src="docs/qr/aart-app.svg" width="180" alt="QR code: open AART"></a><br><b>2. Open AART</b><br><sub>Once you've been added</sub></td>
  </tr>
</table>

Then follow **[Getting started](FRIENDS.md)**: connect your Google Drive and add two free keys (about 2 minutes).

## Features

**Adding things**
- **Barcode:** scan with the phone camera, or use a USB/Bluetooth barcode scanner on a computer. Scan anywhere in the app and it starts a lookup.
- **Cover photo:** photograph the front and Gemini recognises the album or film, then AART looks it up.
- **Search:** by title and artist (or director for films). You pick the exact edition from the matches.
- **Bulk:** paste or scan a whole stack of barcodes. Clear matches are added automatically; anything unclear waits for you.
- **Your copy:** add a photo of your actual copy next to the official artwork, and use it as the cover if you like.

**Six formats**
- Vinyl, CD, cassette, DVD, Blu-ray and 4K Blu-ray, each with its own colour label and its own case shape on the 3D shelf.
- Music details come from MusicBrainz and the Cover Art Archive, with Discogs as a fallback.
- Films come from Wikipedia: poster, director and year.
- Tracklists and album lengths (MusicBrainz) and film running times (Wikidata) fill in when you open an item.

**Browsing**
- **Grid** or **3D shelf** (swipe, drag, scroll or use the arrow keys; tap the front case to flip it over).
- Search across title, artist, label, catalog number, barcode, notes and location.
- Filter by format, location, favourites or what's lent out; sort by artist, title, year, date added, location, rating or value.
- Rate things out of five stars and mark favourites.

**Lending, stats and value**
- **Lend it out:** note who borrowed something and when; tap **Returned** when it's back. Stats lists everything that's out and for how long.
- **Stats:** totals, formats, decades, most-collected artists and where things live.
- **Owned more than once:** spots titles you have twice, in any format.
- **Value:** the cheapest copy for sale on the Discogs Marketplace, per item or for the whole collection (needs your Discogs token).
- **Share your collection:** makes a single read-only web page of your covers and list to send to friends. Locations stay private unless you tick the box.
- **Undo and trash:** deleting shows an **Undo** button, and deleted items wait in Settings → Trash for 30 days.

**Storage locations**
- Record where each item lives ("Living room · Shelf 2", "Box 3").
- Set a location on the Add screen and it sticks, so you can scan a whole shelf in a row.
- Scan something you already own and AART tells you where it is.
- Rename a location in Settings to move everything in it at once.

**Your data**
- Everything is saved in an **AART** folder in your Google Drive: `library.json`, `covers/`, `photos/`.
- AART can only see the files it creates, nothing else in your Drive.
- Works on several devices: your phone and computer stay in sync through Drive.
- Works offline and installs to your home screen like an app. Download a backup any time from Settings.

## Screenshots

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/phone-library.jpg" width="200" alt="Library grid on a phone"><br><sub>Library</sub></td>
    <td align="center"><img src="docs/screenshots/phone-shelf.jpg" width="200" alt="3D shelf on a phone"><br><sub>3D shelf</sub></td>
    <td align="center"><img src="docs/screenshots/phone-add.jpg" width="200" alt="Adding by search, with a location set"><br><sub>Add, with a location</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/phone-confirm.jpg" width="200" alt="Confirm screen with official artwork and your copy"><br><sub>Confirm &amp; save</sub></td>
    <td align="center"><img src="docs/screenshots/phone-detail.jpg" width="200" alt="A film's detail page"><br><sub>Details</sub></td>
    <td align="center"><img src="docs/screenshots/phone-keys.jpg" width="200" alt="Guided key setup"><br><sub>Two-minute key setup</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/screenshots/library.jpg" alt="Library grid on a computer" width="800"></p>

## Setup help

**Using the shared app** (friends and family): see **[FRIENDS.md](FRIENDS.md)**. In short:

1. Request access with the QR code above and wait to be added.
2. Open the app. On iPhone use Safari → Share → **Add to Home Screen**; on Android, Chrome → **Install app**.
3. **Settings → Connect Google Drive.** Google says the app isn't verified; that's expected for a small private app. Tap **Continue**.
4. Add the two free keys when the app asks: **Gemini** (cover photos) and **Discogs** (more barcodes). Each card has a button that opens the right page, and a **Paste** button.

**Running your own copy:** see **[SETUP.md](SETUP.md)**. You need a GitHub Pages site, a Google Cloud OAuth client ID for Drive, and optionally your own keys.

**Barcode scanner:** any USB or Bluetooth scanner in keyboard mode works. On the confirm screen the computer's camera can start automatically: press <kbd>Space</kbd> to photograph your copy and <kbd>⌘</kbd><kbd>↵</kbd> / <kbd>Ctrl</kbd><kbd>↵</kbd> to save.

### Good to know

- **Movie barcodes:** the free barcode databases mostly cover music. When they don't know a barcode, AART asks Gemini to search the web for it (uses your Gemini key) and then finds the film on Wikipedia. If that fails too, use **Cover photo** or **Search**; AART keeps the barcode with the entry.
- **Signing in again:** while the app is in Google's "testing" stage, Google may ask you to reconnect Drive about once a week.
- **Sharing a device:** **Settings → Disconnect / switch account** clears the previous person's library from that device and loads the new one from their Drive.

## For the maintainer

### Releases

The live app only changes when a GitHub Release is published (see `.github/workflows/release.yml`).
Pushing to `main` does not affect it.

1. Push your changes to `main` and test them locally (`python -m http.server 8765`, then open <http://localhost:8765>).
2. Create a release with a new tag, e.g. `gh release create v1.3.0 --generate-notes`.
3. The workflow stamps the version into the app and deploys it to GitHub Pages in about a minute.

### Adding a friend

Add their Gmail in Google Cloud → **Google Auth Platform → Audience → Test users**, then let them know.

### Project layout

| Path | What it is |
| --- | --- |
| `index.html`, `css/app.css` | App shell and styles |
| `js/app.js` | Screens and routing |
| `js/flow3d.js` | 3D shelf |
| `js/icons.js` | Line icons |
| `fonts/` | Archivo typeface (SIL Open Font License) |
| `js/lookup.js` | MusicBrainz, Discogs and Wikipedia lookups |
| `js/gemini.js` | Cover recognition |
| `js/drive.js`, `js/library.js` | Google Drive storage and sync |
| `js/scanner.js` | Camera, barcode reading, hardware scanner |
| `docs/` | QR codes (`make-qr.py`) and screenshots |

## Credits

Data from [MusicBrainz](https://musicbrainz.org), the [Cover Art Archive](https://coverartarchive.org),
[Discogs](https://www.discogs.com) and [Wikipedia](https://www.wikipedia.org). Cover recognition by Google Gemini.
Ideas inspired by [Sleeve](https://github.com/Nicuz/sleeve), [Shelf](https://github.com/dgahagan/shelf)
and [JewelCase](https://github.com/SkaRift/JewelCase); design checked with [impeccable](https://github.com/pbakaus/impeccable). Type is [Archivo](https://github.com/Omnibus-Type/Archivo) (OFL). Artwork in the screenshots belongs to its owners.
