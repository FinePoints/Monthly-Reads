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

After editing CSS or JavaScript, run `python3 scripts/version-assets.py` and commit
the updated `index.html` with the assets. Each asset URL includes a version derived
from its contents, so browsers fetch changed assets once they receive the new HTML.

GitHub Pages can cache the HTML itself for up to 10 minutes. To bypass a stale
page during a release check, open the site with a fresh query string such as
`?release=<commit>`.
