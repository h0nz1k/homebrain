"""Product picture of an offer (#303): import shape, storage and the closed host list.

Why: the offer detail may show the shop's product photo or a cut-out of the leaflet page.
The importer only passes a link; a picture from an unknown host could track the household
or show anything, so the host list is closed and the URL shape strict.

Where it ends: validation and the column form only. HomeBrain never downloads, proxies or
checks a picture; the browser loads it when the detail opens. ``box`` is a share 0–1 of the
picture (x, y, w, h): required for ``leaflet``, ``None`` for ``product``.
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Callable, Mapping
from typing import Any, Final
from urllib.parse import urlsplit

HOSTS: Final = frozenset(
    {
        "cdn.rohlik.cz",
        "kaufland.media.schwarz",
        "images.cdn.europe-west1.gcp.commercetools.com",
        "view.publitas.com",
        "files.rewe.co.at",
        "imgproxy.leaflets.schwarz",
    }
)
KINDS: Final = ("product", "leaflet")
MAX_URL: Final = 500
BOX_TOLERANCE: Final = 0.001
# Whole string: no whitespace, C0/C1 control characters, surrogates, quotes or backslash
# anywhere (``fullmatch``, so no trailing newline either); user info and port are checked on
# the parts.
_URL_CHARS = re.compile(r"https://[^\s\x00-\x20\x7f-\x9f\ud800-\udfff\"'`\\<>]+")


def _url(raw: Any, field: str, fail: Callable[[str], Exception]) -> str:
    if not isinstance(raw, str) or len(raw) > MAX_URL or not _URL_CHARS.fullmatch(raw):
        raise fail(field)
    try:
        parts = urlsplit(raw)
        port = parts.port
    except ValueError as err:
        raise fail(field) from err
    if parts.scheme != "https" or "@" in parts.netloc or port is not None:
        raise fail(field)
    if parts.netloc not in HOSTS:
        raise fail(field)
    return raw


def _box(raw: Any, field: str, fail: Callable[[str], Exception]) -> list[float]:
    if not isinstance(raw, list) or len(raw) != 4:
        raise fail(field)
    if any(isinstance(v, bool) or not isinstance(v, (int, float)) for v in raw):
        raise fail(field)
    try:
        # An int beyond float range raises OverflowError; it is a bad box like any other.
        x, y, w, h = (float(v) for v in raw)
    except OverflowError as err:
        raise fail(field) from err
    if not all(math.isfinite(v) for v in (x, y, w, h)):
        raise fail(field)
    if x < 0 or y < 0 or w <= 0 or h <= 0:
        raise fail(field)
    if x + w > 1 + BOX_TOLERANCE or y + h > 1 + BOX_TOLERANCE:
        raise fail(field)
    return [x, y, w, h]


def parse(raw: Any, field: str, fail: Callable[[str], Exception]) -> dict[str, Any] | None:
    """Validate one offer's ``image``; ``None`` / missing = no picture.

    Unknown keys, a bad URL or host, an unknown kind, a missing leaflet box or a box on a
    product photo fail the whole import like any other bad field.
    """
    if raw is None:
        return None
    if not isinstance(raw, dict) or set(raw) - {"url", "kind", "box"}:
        raise fail(field)
    url = _url(raw.get("url"), f"{field}.url", fail)
    kind = raw.get("kind")
    if kind not in KINDS:
        raise fail(f"{field}.kind")
    box = raw.get("box")
    if kind == "product":
        if box is not None:
            raise fail(f"{field}.box")
        return {"url": url, "kind": kind, "box": None}
    return {"url": url, "kind": kind, "box": _box(box, f"{field}.box", fail)}


def encode(value: Mapping[str, Any] | None) -> str | None:
    """Column form: SQL NULL = no picture, otherwise compact JSON."""
    if value is None:
        return None
    payload = {"url": value["url"], "kind": value["kind"], "box": value.get("box")}
    return json.dumps(payload, separators=(",", ":"))


def decode(value: str | None) -> dict[str, Any] | None:
    """Inverse of ``encode``. Corrupt or no longer valid text = no picture."""
    if not value:
        return None
    try:
        raw = json.loads(value)
        return parse(raw, "image", ValueError)
    except ValueError:
        return None
