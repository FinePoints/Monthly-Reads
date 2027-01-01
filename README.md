# Monthly Reads (WrapUp Studio)

A zero-build web app for creating aesthetic monthly reading wrap-ups and media collages (Instagram Stories, posts, squares, and pins).

## Features
- **Aesthetic Frames & Themes**: Includes *Celestial Noir* (black & gold crescent moons, starbursts, ornate double frame), *Midnight Tarot*, *Cozy Cream*, *Dark Academia*, *Pastel Dream*, and *Minimalist Gallery*.
- **Cover Search & Upload**: Search for **Books** (Open Library & Google Books), **Movies**, and **Music Albums** by title/author, or drag-and-drop / paste (`Ctrl+V`) your own cover images.
- **Flexible Layouts**: 9:16 Story (`1080×1920`), 4:5 Post (`1080×1350`), 1:1 Square (`1080×1080`), and 2:3 Pin (`1000×1500`), with `2×2` to `6×6` grids and drag-to-reorder slots.
- **Customization & Export**: Editable title, subtitle, credit handle, footer caption, font pairings, custom colors, optional star rating badges, saved local templates, and full-resolution PNG/JPG export.

## Running Locally (Windows)
Run the included zero-dependency PowerShell server (includes an image proxy so searched covers export to PNG with no CORS issues):

```powershell
powershell -ExecutionPolicy Bypass -File .\start-server.ps1
```

Then open **http://localhost:8765/** in your browser.

## Publishing asset changes

After editing HTML, CSS, or JavaScript, run `python3 scripts/version-assets.py`
and commit the updated `index.html` with the changes. The script versions local
asset URLs and the page itself from their contents.

The app checks for a fresh copy of the HTML when opened and hourly while active.
When it finds a different release, select **Update available · Reload**. Visitors
still running a release from before the update checker was added may need to
open the site once with a fresh query string such as `?release=<commit>`.

## Community warnings

Publish the repository's `firestore.rules` to the app's Firebase project before
releasing the Community Warnings controls. In Book Details, save the book with a
title and author or an ISBN, then open **Content Warnings → Community Warnings**
while signed in. Shared warning records hold the warning label, severity, and
vote count. Personal warnings and journal entries stay in the reading library.
