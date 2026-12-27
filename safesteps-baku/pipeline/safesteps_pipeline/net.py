"""Small HTTP helpers with caching, retries and checksum checks."""
from __future__ import annotations

import hashlib
import time
from pathlib import Path

import requests

UA = {"User-Agent": "safesteps-pipeline/1.0"}
_session = requests.Session()
_session.headers.update(UA)


def get(url: str, *, timeout: int = 60, tries: int = 4, **kw) -> requests.Response:
    last: Exception | None = None
    for attempt in range(tries):
        try:
            r = _session.get(url, timeout=timeout, **kw)
            if r.status_code in (429, 500, 502, 503, 504):
                raise requests.HTTPError(f"{r.status_code} for {url}")
            r.raise_for_status()
            return r
        except requests.RequestException as e:
            last = e
            if isinstance(e, requests.HTTPError) and e.response is not None and e.response.status_code in (401, 403, 404):
                raise
            time.sleep(1.5 * 2**attempt)
    raise RuntimeError(f"Could not fetch {url}: {last}")


def post_json(url: str, body: dict, *, timeout: int = 60) -> dict:
    r = _session.post(url, json=body, timeout=timeout)
    r.raise_for_status()
    return r.json()


def download(url: str, dest: Path, *, sha256: str | None = None, timeout: int = 300) -> Path:
    """Download once. A file that is already there and passes its checksum is reused."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0 and (sha256 is None or _sha(dest) == sha256):
        return dest
    tmp = dest.with_suffix(dest.suffix + ".part")
    with _session.get(url, timeout=timeout, stream=True) as r:
        r.raise_for_status()
        with tmp.open("wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
    if sha256 and _sha(tmp) != sha256:
        tmp.unlink()
        raise RuntimeError(f"Checksum mismatch for {url}")
    tmp.rename(dest)
    return dest


def _sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()
