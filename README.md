# AART — physical media library

A small web app for cataloguing vinyl, CDs, cassettes, DVDs and Blu-rays from a phone or laptop.

- Add items by barcode (camera or USB/Bluetooth scanner), cover photo (Gemini), or text search
- Metadata from MusicBrainz and Cover Art Archive, with Discogs as a fallback
- Library stored in your own Google Drive (`AART/library.json`, `covers/`, `photos/`)
- No server: static files on GitHub Pages, works offline, installable to the home screen

## Scan to get started

Point your phone's camera at a code.

<table>
  <tr>
    <td align="center"><a href="mailto:ryandroid956@gmail.com?subject=AART%20access%20request&body=Hi%21%20Please%20add%20me%20to%20AART.%20My%20Gmail%20address%20is%3A%20"><img src="docs/qr/aart-request-access.svg" width="180" alt="QR code: request access"></a><br><b>1. Request access</b><br><sub>Opens an email; add your Gmail and send</sub></td>
    <td align="center"><a href="https://mrrobotto512.github.io/aart/"><img src="docs/qr/aart-app.svg" width="180" alt="QR code: open AART"></a><br><b>2. Open AART</b><br><sub>Once you've been added</sub></td>
  </tr>
</table>

See [SETUP.md](SETUP.md) to run your own copy.

**Using the shared app?** Read [FRIENDS.md](FRIENDS.md).

## Releases

The live app only changes when a GitHub Release is published (see `.github/workflows/release.yml`).
Pushing to `main` does not affect it.

1. Push your changes to `main` and test them locally (`python -m http.server 8765`).
2. Create a release with a new tag, e.g. `gh release create v1.1.0 --generate-notes`.
3. The workflow stamps the version into the app and deploys it to GitHub Pages in about a minute.
