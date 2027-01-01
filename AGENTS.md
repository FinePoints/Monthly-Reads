# Monthly Reads project instructions

These instructions apply to this repository. Monthly Reads is a static, mobile-first web app for making book-cover wrap-ups and keeping a personal reading library. The repository is `FinePoints/Monthly-Reads` and the public site is [books.novixops.app](https://books.novixops.app/).

## Project layout

- `index.html` and `styles.css` define the editor, Library, dialogs, and mobile layout. The JavaScript modules share their public functions through `window.WrapUp`.
- `js/app.js` runs the editor. `js/renderer.js` draws the preview and export, and `js/detector.js` finds slots in uploaded templates.
- `js/library.js` owns IndexedDB, book details, reread history, finished images, and backup validation. `js/projects.js` handles drafts and the download and share preview. `js/reports.js` handles reading reports and the printable journal.
- `js/search.js` handles cover lookup through Open Library, Google Books, and Apple Books. `js/reading-import.js` parses Goodreads and StoryGraph CSVs. `js/cover-finder.js` matches and validates covers. `js/isbn-scanner.js` uses the bundled ZXing decoder and its license in `js/`.
- `js/install.js`, `js/updates.js`, `sw.js`, and `manifest.webmanifest` handle PWA installation, offline assets, and release detection.

## Product behavior

- Keep the burgundy and blush theme and the romance-book styling when changing the interface. Keep **Use Your Own Template** prominent and preserve the bundled After Dark template and its nine aligned cover slots.
- Keep the editor tabs in this order: **Covers**, **Template & Slots**, **Drafts**, **Library**. The Library takes the full screen. In the mobile editor, let cover tools flow below the preview so the wrap-up has room without collapsing the tools.
- The toolbar **Download** button opens the preview with star and spice controls, **Download PNG**, and native image sharing where supported. Downloading or successfully sharing a finished wrap-up automatically saves the image and its reads to the Library. Older JPEGs in the Library must remain downloadable.
- Drafts, templates, and the Library are stored on the device. Keep existing records and backups readable when changing storage. Verify both a fresh restore and a restore into an existing library when changing merge behavior.
- Keep **Would reread** as a preference separate from dated reread history. A reread is logged explicitly in Book Details. Saving another copy of a wrap-up must not log a reread.
- CSV imports should retain the books if cover providers are unavailable. Prefer matching ISBNs, then exact title and author matches. Leave unresolved entries in **Missing Covers**. Use exportable images so covers can be drawn on the PNG canvas.
- Scan ISBNs from the rear camera or a photo using the bundled decoder. Stop camera tracks when scanning succeeds, the dialog closes, or the page is left. Keep manual title, author, and ISBN search available.
- On Apple devices, the install guide should refer to the browser’s Share control and **Add to Home Screen**. On supported browsers, use the native install prompt.

## Run, check, and publish

1. Run `python3 -m http.server 3000` from the repository root for a basic local preview. On Windows, `start-server.ps1` also provides the local image proxy. Test camera and PWA features on HTTPS or localhost.
2. Run `node --check` on changed JavaScript and `git diff --check`. For UI work, exercise the affected flow at phone and desktop widths. For provider integrations, use controlled responses for repeatable checks and cover a missing or failed result.
3. After changing a runtime asset or HTML, run `python3 scripts/version-assets.py` and include the resulting `index.html` changes. Keep the asset URLs, service worker cache matching, and HTML release identifier in sync so the installed app can detect updates.
4. Preserve unrelated changes. Push only when the user asks. Releases go to `main`. After pushing, check the regular public URL for the expected release and changed asset. A successful Git push can precede the public deployment.
