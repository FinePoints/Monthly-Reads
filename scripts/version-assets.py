"""Refresh cache-busting URLs for local stylesheets and scripts."""

import hashlib
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "index.html"
ASSET_URL = re.compile(r'((?:href|src)=")(styles\.css|js/[\w-]+\.js)(?:\?v=[\w-]+)?(")')


def version_url(match):
    prefix, asset, suffix = match.groups()
    digest = hashlib.sha256((ROOT / asset).read_bytes()).hexdigest()[:16]
    return f"{prefix}{asset}?v={digest}{suffix}"


if __name__ == "__main__":
    original = INDEX.read_bytes().decode("utf-8")
    updated = ASSET_URL.sub(version_url, original)
    if updated != original:
        INDEX.write_bytes(updated.encode("utf-8"))
