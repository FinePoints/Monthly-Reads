"""Refresh cache-busting URLs and the page release identifier."""

import hashlib
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "index.html"
ASSET_URL = re.compile(r'((?:href|src|data-template-src|data-decoder-src)=")(styles\.css|js/[\w-]+\.js|assets/[\w-]+\.(?:jpg|png|ico)|manifest\.webmanifest)(?:\?v=[\w-]+)?(")')

PAGE_VERSION = re.compile(r'(name="monthly-reads-version" content=")[a-f0-9]{16}(")')


def version_url(match):
    prefix, asset, suffix = match.groups()
    digest = hashlib.sha256((ROOT / asset).read_bytes()).hexdigest()[:16]
    return f"{prefix}{asset}?v={digest}{suffix}"


if __name__ == "__main__":
    original = INDEX.read_bytes().decode("utf-8")
    updated = ASSET_URL.sub(version_url, original)
    canonical = PAGE_VERSION.sub(r"\g<1>0000000000000000\2", updated)
    release = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]
    updated = PAGE_VERSION.sub(rf"\g<1>{release}\2", canonical)
    if updated != original:
        INDEX.write_bytes(updated.encode("utf-8"))
