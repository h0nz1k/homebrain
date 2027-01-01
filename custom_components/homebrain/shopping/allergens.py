"""Allergens stated on an offer: import shape, storage and the gluten safety rule (#302).

Why: soy and the composition sheet may only repeat what the shop wrote. Missing or
``null`` means „not stated“ and is never treated as „without soy“. A stated empty
object is different: the shop listed allergens and named none.

Where it ends: closed list of codes, no inference from the product name, no diet
label derived from allergens. The only effect on diet labels is the safety rule:
gluten in ``contains`` or ``may`` drops ``gluten_free`` and any gluten note.
``lactose_free`` stays when milk is listed (lactose-free milk still has milk protein).
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping
from typing import Any, Final

from .diet import GLUTEN_FREE, K_FREE, MIXED

CODES: Final = (
    "gluten",
    "milk",
    "soy",
    "egg",
    "mustard",
    "sulphites",
    "nuts",
    "celery",
    "fish",
    "sesame",
    "peanut",
    "crustaceans",
    "molluscs",
    "lupin",
    "other",
)
CODE_SET: Final = frozenset(CODES)
MAX_PER_LIST: Final = 15
SOY: Final = "soy"
GLUTEN: Final = "gluten"

TEXT: Final = {
    "gluten": "lepek",
    "milk": "mléko",
    "soy": "sója",
    "egg": "vejce",
    "mustard": "hořčice",
    "sulphites": "siřičitany",
    "nuts": "skořápkové plody",
    "celery": "celer",
    "fish": "ryby",
    "sesame": "sezam",
    "peanut": "arašídy",
    "crustaceans": "korýši",
    "molluscs": "měkkýši",
    "lupin": "lupina",
    "other": "jiné",
}


def parse(raw: Any, field: str, fail: Any) -> dict[str, list[str]] | None:
    """Validate one offer's ``allergens``; ``None`` / missing = not stated.

    A code listed in both ``contains`` and ``may`` is kept only in ``contains``.
    Unknown keys, unknown codes, duplicates and lists longer than 15 fail.
    """
    if raw is None:
        return None
    if not isinstance(raw, dict) or set(raw) - {"contains", "may"}:
        raise fail(field)
    contains = _codes(raw.get("contains"), f"{field}.contains", fail)
    may = _codes(raw.get("may"), f"{field}.may", fail)
    may = [code for code in may if code not in contains]
    return {"contains": contains, "may": may}


def _codes(raw: Any, field: str, fail: Any) -> list[str]:
    if not isinstance(raw, list) or len(raw) > MAX_PER_LIST:
        raise fail(field)
    seen: set[str] = set()
    out: list[str] = []
    for i, code in enumerate(raw):
        if not isinstance(code, str) or code not in CODE_SET or code in seen:
            raise fail(f"{field}.{i}" if isinstance(code, str) else field)
        seen.add(code)
        out.append(code)
    return [code for code in CODES if code in seen]


def encode(value: Mapping[str, Iterable[str]] | None) -> str | None:
    """Column form: SQL NULL = not stated; JSON object = stated (lists may be empty)."""
    if value is None:
        return None
    payload = {
        "contains": [c for c in CODES if c in set(value.get("contains") or ())],
        "may": [c for c in CODES if c in set(value.get("may") or ())],
    }
    payload["may"] = [c for c in payload["may"] if c not in payload["contains"]]
    return json.dumps(payload, separators=(",", ":"), ensure_ascii=False)


def decode(value: str | None) -> dict[str, list[str]] | None:
    """Inverse of ``encode``. Corrupt stored text is treated as not stated."""
    if value is None or value == "":
        return None
    try:
        raw = json.loads(value)
    except json.JSONDecodeError:
        return None
    if not isinstance(raw, dict):
        return None
    contains = [c for c in CODES if c in set(raw.get("contains") or ()) and c in CODE_SET]
    may = [
        c for c in CODES if c in set(raw.get("may") or ()) and c in CODE_SET and c not in contains
    ]
    return {"contains": contains, "may": may}


def merge(
    left: Mapping[str, Iterable[str]] | None, right: Mapping[str, Iterable[str]] | None
) -> dict[str, list[str]] | None:
    """Union of two stated rows. ``None`` stays ``None`` only when both are ``None``."""
    if left is None:
        return None if right is None else decode(encode(right))
    if right is None:
        return decode(encode(left))
    contains = set(left.get("contains") or ()) | set(right.get("contains") or ())
    may = (set(left.get("may") or ()) | set(right.get("may") or ())) - contains
    return {
        "contains": [c for c in CODES if c in contains],
        "may": [c for c in CODES if c in may],
    }


def stated_soy_free(value: Mapping[str, Iterable[str]] | None) -> bool:
    """True only when allergens are stated and soy is in neither list."""
    if value is None:
        return False
    listed = set(value.get("contains") or ()) | set(value.get("may") or ())
    return SOY not in listed


def has_gluten(value: Mapping[str, Iterable[str]] | None) -> bool:
    if value is None:
        return False
    listed = set(value.get("contains") or ()) | set(value.get("may") or ())
    return GLUTEN in listed


def apply_gluten_safety(
    labels: list[str], note: str | None, value: Mapping[str, Iterable[str]] | None
) -> tuple[list[str], str | None]:
    """Drop ``gluten_free`` and gluten notes when the shop lists gluten. Never adds a label."""
    if not has_gluten(value):
        return labels, note
    kept = [d for d in labels if d != GLUTEN_FREE]
    if note in (K_FREE, MIXED):
        note = None
    return kept, note
