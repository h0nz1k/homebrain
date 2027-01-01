"""Strict validation of the admin import (``homebrain/shopping/import``).

Why: receipts and offers come from an outside tool; one bad field must reject the whole call
(all-or-nothing) and say which field (``receipts.3.items.0.qty``), never echo the value.
Where it ends: pure conversion to the stored shape (money in integer haléře, ``at`` in UTC
plus the local day in Europe/Prague). Deciding added / updated / unchanged is the store's job.
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import UTC, date, datetime
from typing import Any, Final
from zoneinfo import ZoneInfo

from . import allergens as allergen_mod
from . import images as image_mod
from .diet import DIETS
from .diet import labels as diet_labels
from .matching import fold

MAX_RECEIPTS: Final = 200
MAX_OFFERS: Final = 2000
MAX_ITEMS: Final = 500
MAX_MONEY: Final = 1_000_000  # CZK, absolute
MAX_QTY: Final = 100_000
KNOWN_UNITS: Final = ("ks", "kg", "g", "l", "ml")
KINDS: Final = ("promo", "regular")
PRAGUE: Final = ZoneInfo("Europe/Prague")
INVALID_FIELD: Final = "invalid_field"

_SHOP = re.compile(r"^[a-z0-9_-]{1,32}$")
_ID = re.compile(r"^[A-Za-z0-9:_.-]{1,80}$")
_URL = re.compile(r"^https?://\S{1,490}$")


class ShoppingError(Exception):
    """Validation or lookup failure; ``field`` names the offending field (no values)."""

    def __init__(self, code: str, field: str | None = None) -> None:
        super().__init__(code if field is None else f"{code}:{field}")
        self.code = code
        self.field = field


def _fail(field: str) -> ShoppingError:
    return ShoppingError(INVALID_FIELD, field)


def _text(value: Any, field: str, max_len: int, required: bool = True) -> str | None:
    if value is None and not required:
        return None
    if not isinstance(value, str) or not value.strip() or len(value) > max_len:
        raise _fail(field)
    return value.strip()


def _number(value: Any, field: str, *, nullable: bool = False, limit: float = MAX_MONEY) -> Any:
    if value is None and nullable:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        raise _fail(field)
    if abs(value) > limit:
        raise _fail(field)
    return float(value)


def _money(value: Any, field: str, *, nullable: bool = False) -> int | None:
    amount = _number(value, field, nullable=nullable)
    return None if amount is None else round(amount * 100)


def _bool(value: Any, field: str) -> bool:
    if value is None:
        return False
    if not isinstance(value, bool):
        raise _fail(field)
    return value


def _datetime(value: Any, field: str) -> datetime:
    if not isinstance(value, str) or len(value) > 40:
        raise _fail(field)
    try:
        moment = datetime.fromisoformat(value)
    except ValueError as err:
        raise _fail(field) from err
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=PRAGUE)
    return moment


def _date(value: Any, field: str) -> date | None:
    if value is None:
        return None
    if not isinstance(value, str) or len(value) != 10:
        raise _fail(field)
    try:
        return date.fromisoformat(value)
    except ValueError as err:
        raise _fail(field) from err


def _dict(value: Any, field: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise _fail(field)
    return value


def _list(value: Any, field: str, max_len: int, min_len: int = 0) -> list[Any]:
    if not isinstance(value, list) or not min_len <= len(value) <= max_len:
        raise _fail(field)
    return value


def utc_iso(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def _item(raw: Any, field: str) -> dict[str, Any]:
    raw = _dict(raw, field)
    qty = _number(raw.get("qty"), f"{field}.qty", limit=MAX_QTY)
    if qty == 0:
        raise _fail(f"{field}.qty")
    unit = _text(raw.get("unit"), f"{field}.unit", 12)
    name = _text(raw.get("name"), f"{field}.name", 120)
    discount = _money(raw.get("discount") or 0, f"{field}.discount")
    if discount < 0:
        raise _fail(f"{field}.discount")
    return {
        "name": name,
        "name_fold": fold(name),
        "code": _text(raw.get("code"), f"{field}.code", 32, required=False),
        "qty": qty,
        "unit": unit.lower() if unit.lower() in KNOWN_UNITS else unit,
        "unit_price_h": _money(raw.get("unit_price"), f"{field}.unit_price", nullable=True),
        "total_h": _money(raw.get("total"), f"{field}.total", nullable=True),
        "discount_h": discount,
    }


RECEIPT_IDENTIFIERS = ("number", "barcode", "barcode_format")


def receipt_identifiers(raw: dict[str, Any], field: str) -> dict[str, str | None]:
    """Validate supplied identifiers while retaining the distinction between absent and null."""
    out = {}
    for key, limit in (("number", 40), ("barcode", 64), ("barcode_format", 7)):
        if key not in raw:
            continue
        value = raw[key]
        if (
            key == "barcode"
            and value is not None
            and (not isinstance(value, str) or not re.fullmatch(r"[ -~]{1,64}", value))
        ):
            raise _fail(f"{field}.{key}")
        checked = _text(value, f"{field}.{key}", limit, required=False)
        if key == "barcode_format" and value not in (None, "itf", "code128", "ean13"):
            raise _fail(f"{field}.{key}")
        out[key] = value if key == "barcode" else checked
    return out


def receipt(raw: Any, field: str, *, manual: bool = False) -> dict[str, Any]:
    """One receipt in stored shape plus a content ``hash`` (unchanged re-import detection)."""
    raw = _dict(raw, field)
    rid = _text(raw.get("id"), f"{field}.id", 80)
    if not _ID.match(rid):
        raise _fail(f"{field}.id")
    shop = _text(raw.get("shop"), f"{field}.shop", 120 if manual else 32, required=not manual) or ""
    if not manual and not _SHOP.match(shop):
        raise _fail(f"{field}.shop")
    currency = raw.get("currency", "CZK")
    if currency != "CZK":
        raise _fail(f"{field}.currency")
    moment = _datetime(raw.get("at"), f"{field}.at")
    items = [
        _item(item, f"{field}.items.{i}")
        for i, item in enumerate(
            _list(raw.get("items"), f"{field}.items", MAX_ITEMS, 0 if manual else 1)
        )
    ]
    out = {
        "id": rid,
        "shop": shop,
        "store": _text(raw.get("store"), f"{field}.store", 120, required=False),
        "at": utc_iso(moment),
        "day": moment.astimezone(PRAGUE).date().isoformat(),
        "total_h": _money(raw.get("total"), f"{field}.total", nullable=True),
        "currency": currency,
        "unexplained_h": _money(raw.get("unexplained") or 0, f"{field}.unexplained"),
        "items": items,
    }
    out["hash"] = receipt_content_hash(out)
    return {**out, **receipt_identifiers(raw, field)}


def receipt_content_hash(receipt: dict[str, Any]) -> str:
    """Hash the stored receipt body used to detect unchanged content.

    Identifiers stay outside the hash so a later import can enrich them. Callers
    must pass the same stored keys that ``receipt`` hashed; this does not persist.
    """
    payload = {
        key: receipt[key]
        for key in (
            "id",
            "shop",
            "store",
            "at",
            "day",
            "total_h",
            "currency",
            "unexplained_h",
            "items",
        )
    }
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()


def offer(raw: Any, field: str) -> dict[str, Any]:
    raw = _dict(raw, field)
    shop = _text(raw.get("shop"), f"{field}.shop", 32)
    if not _SHOP.match(shop):
        raise _fail(f"{field}.shop")
    name = _text(raw.get("name"), f"{field}.name", 160)
    price = _money(raw.get("price"), f"{field}.price")
    if price <= 0:
        raise _fail(f"{field}.price")
    start = _date(raw.get("valid_from"), f"{field}.valid_from")
    end = _date(raw.get("valid_to"), f"{field}.valid_to")
    if start and end and end < start:
        raise _fail(f"{field}.valid_to")
    kind = raw.get("kind", "promo")
    if kind not in KINDS:
        raise _fail(f"{field}.kind")
    max_qty = raw.get("max_qty")
    if max_qty is not None and (
        isinstance(max_qty, bool) or not isinstance(max_qty, int) or not 1 <= max_qty <= 999
    ):
        raise _fail(f"{field}.max_qty")
    url = _text(raw.get("url"), f"{field}.url", 500, required=False)
    if url is not None and not _URL.match(url):
        raise _fail(f"{field}.url")
    # #291: optional; old payloads without them stay valid.
    imported_diet = raw.get("diet")
    if imported_diet is not None and (
        not isinstance(imported_diet, list)
        or len(imported_diet) > len(DIETS)
        or any(d not in DIETS for d in imported_diet)
    ):
        raise _fail(f"{field}.diet")
    without_card = _money(
        raw.get("price_without_card"), f"{field}.price_without_card", nullable=True
    )
    if without_card is not None and without_card <= 0:
        raise _fail(f"{field}.price_without_card")
    detail = _text(raw.get("detail"), f"{field}.detail", 80, required=False)
    # #302: optional; missing and null both mean „not stated“. Old payloads stay valid.
    stated = allergen_mod.parse(raw.get("allergens"), f"{field}.allergens", _fail)
    # #303: optional picture; missing and null both mean no picture.
    image = image_mod.parse(raw.get("image"), f"{field}.image", _fail)
    labels = diet_labels(imported_diet, name, detail)
    labels, _note = allergen_mod.apply_gluten_safety(labels, None, stated)
    return {
        "shop": shop,
        "name": name,
        "name_fold": fold(name),
        "detail": detail,
        "price_h": price,
        "price_without_card_h": without_card,
        "diet": labels,
        "allergens": stated,
        "valid_from": start.isoformat() if start else None,
        "valid_to": end.isoformat() if end else None,
        "needs_card": _bool(raw.get("needs_card"), f"{field}.needs_card"),
        "max_qty": max_qty,
        "kind": kind,
        "url": url,
        "image": image,
    }


def import_payload(raw: Any) -> dict[str, Any]:
    """Validate a whole import call; raises on the first bad field, nothing is half-stored."""
    raw = _dict(raw, "payload")
    receipts_raw = raw.get("receipts", [])
    receipts = [
        receipt(item, f"receipts.{i}")
        for i, item in enumerate(_list(receipts_raw, "receipts", MAX_RECEIPTS))
    ]
    ids = [r["id"] for r in receipts]
    if len(set(ids)) != len(ids):
        raise _fail("receipts.id")
    offers = None
    if raw.get("offers") is not None:
        block = _dict(raw["offers"], "offers")
        source = _text(block.get("source"), "offers.source", 32)
        if not _SHOP.match(source):
            raise _fail("offers.source")
        fetched = _datetime(block.get("fetched_at"), "offers.fetched_at")
        offers = {
            "source": source,
            "fetched_at": utc_iso(fetched),
            "items": [
                offer(item, f"offers.items.{i}")
                for i, item in enumerate(_list(block.get("items"), "offers.items", MAX_OFFERS))
            ],
        }
    if not receipts and offers is None:
        raise _fail("receipts")
    return {
        "receipts": receipts,
        "offers": offers,
        "replace_empty": _bool(raw.get("replace_empty"), "replace_empty"),
    }
