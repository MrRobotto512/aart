# AART — physical music library

A small web app for cataloguing vinyl, CDs, cassettes, DVDs and Blu-rays from a phone or laptop.

- Add albums by barcode (camera or USB/Bluetooth scanner), cover photo (Gemini), or text search
- Metadata from MusicBrainz and Cover Art Archive, with Discogs as a fallback
- Library stored in your own Google Drive (`AART/library.json`, `covers/`, `photos/`)
- No server: static files on GitHub Pages, works offline, installable to the home screen

See [SETUP.md](SETUP.md) to run your own copy.

**Using the shared app?** Read [FRIENDS.md](FRIENDS.md).

## Releases

The live app only changes when a GitHub Release is published (see `.github/workflows/release.yml`).
Pushing to `main` does not affect it.

1. Push your changes to `main` and test them locally (`python -m http.server 8765`).
2. Create a release with a new tag, e.g. `gh release create v1.1.0 --generate-notes`.
3. The workflow stamps the version into the app and deploys it to GitHub Pages in about a minute.
