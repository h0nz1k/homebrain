"""Shared parsing and transport for user-confirmed catalogue proposals."""

from __future__ import annotations

import base64
import binascii
import json
import re
from typing import Any


class LookupError(Exception):
    """Report a stable failure code from the shared catalogue helpers."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


MAX_PHOTO_BYTES = 3_000_000
PHOTO_TYPES = {b"\xff\xd8\xff": "image/jpeg", b"\x89PNG": "image/png", b"RIFF": "image/webp"}
OFF_API = "https://world.openfoodfacts.org/api/v2/product/{ean}.json"


def decode_photo(data: str, error: type[Exception] = LookupError) -> tuple[bytes, str]:
    """Base64 / data URL → bytes + sniffed type (JPEG/PNG/WebP only, ≤ 3 MB)."""
    if "," in data[:100] and data.startswith("data:"):
        data = data.split(",", 1)[1]
    try:
        raw = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError) as err:
        raise error("LOOKUP_PHOTO_INVALID") from err
    if len(raw) > MAX_PHOTO_BYTES:
        raise error("LOOKUP_PHOTO_TOO_LARGE")
    for magic, mime in PHOTO_TYPES.items():
        if raw.startswith(magic) and (mime != "image/webp" or raw[8:12] == b"WEBP"):
            return raw, mime
    raise error("LOOKUP_PHOTO_INVALID")


_LD = re.compile(r'<script[^>]+type="application/ld\+json"[^>]*>(.*?)</script>', re.S | re.I)


def ld_products(page: str) -> list[dict[str, Any]]:
    """Read Product nodes from embedded JSON-LD without interpreting their fields."""
    found: list[dict[str, Any]] = []

    def walk(node: Any) -> None:
        if isinstance(node, list):
            for item in node[:50]:
                walk(item)
        elif isinstance(node, dict):
            kind = node.get("@type")
            kinds = kind if isinstance(kind, list) else [kind]
            if "Product" in kinds:
                found.append(node)
            walk(node.get("@graph"))

    for block in _LD.findall(page)[:10]:
        try:
            walk(json.loads(block))
        except ValueError:
            continue
    return found


async def off_product(
    fetcher: Any, ean: str, fields: str, error: type[Exception] = LookupError
) -> dict | None:
    """Fetch one Open Food Facts product, leaving field mapping to the caller."""
    body, _final, _ctype = await fetcher.get(f"{OFF_API.format(ean=ean)}?fields={fields}", "json")
    try:
        data = json.loads(body)
    except ValueError as err:
        raise error("LOOKUP_PARSE_FAILED") from err
    if not isinstance(data, dict) or data.get("status") != 1:
        return None
    product = data.get("product")
    return product if isinstance(product, dict) else None
