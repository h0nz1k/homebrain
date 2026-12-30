"""Validate receipt and warranty inputs in integer haléře and Prague dates."""

from datetime import datetime
from uuid import uuid4

from . import validate as v

MAX_HALERE = v.MAX_MONEY * 100


def halere(value, field, *, required=False, nonnegative=False):
    """Check exact integer haléře without float or boolean coercion."""
    if value is None and not required:
        return None
    if type(value) is not int or abs(value) > MAX_HALERE or (nonnegative and value < 0):
        raise v.ShoppingError(v.INVALID_FIELD, field)
    return value


def past_moment(value, field):
    """Normalize a purchase timestamp, rejecting future instants."""
    try:
        moment = v._datetime(value, field)
        if moment > datetime.now(v.PRAGUE):
            raise v.ShoppingError(v.INVALID_FIELD, field)
        return v.utc_iso(moment)
    except (ValueError, OverflowError) as err:
        raise v.ShoppingError(v.INVALID_FIELD, field) from err


def date_field(value, field, *, required=False, past=False):
    """Validate a calendar date with optional purchase-date bounds."""
    day = v._date(value, field)
    if (required and day is None) or (past and day and day > datetime.now(v.PRAGUE).date()):
        raise v.ShoppingError(v.INVALID_FIELD, field)
    return day.isoformat() if day else None


def line_difference(items, total_h):
    """Sum printed line totals less discounts and subtract the receipt total."""
    if total_h is None:
        return None
    return (
        sum((item.get("total_h") or 0) - (item.get("discount_h") or 0) for item in items) - total_h
    )


OPTIONAL_MANUAL_FIELDS = ("shop", "store", "items")


def omitted_manual_fields(raw):
    """Return optional manual fields that the caller left out of this payload."""
    return tuple(key for key in OPTIONAL_MANUAL_FIELDS if key not in raw)


def restore_omitted_manual_fields(receipt, existing, omitted):
    """Fill omitted shop, store and items from a stored manual receipt.

    Explicit ``null`` or ``items: []`` stay cleared. ``unexplained_h`` and the
    content hash are recomputed from the resulting snapshot. This does not write.
    """
    restored = {key: value for key, value in receipt.items() if key != "omitted"}
    if "shop" in omitted:
        restored["shop"] = existing["shop"]
    if "store" in omitted:
        restored["store"] = existing["store"]
    if "items" in omitted:
        restored["items"] = [dict(item) for item in existing["items"]]
    if omitted:
        restored["unexplained_h"] = line_difference(restored["items"], restored["total_h"])
        restored["hash"] = v.receipt_content_hash(restored)
    return restored


def manual_receipt(raw):
    """Convert a confirmed manual receipt to the existing store/import representation."""
    omitted = omitted_manual_fields(raw)
    items = v._list(raw.get("items", []), "items", v.MAX_ITEMS)
    total = halere(raw["total_h"], "total_h", required=True)
    converted = []
    for index, value in enumerate(items):
        field = f"items.{index}"
        item = v._dict(value, field)
        converted.append({**item})
        for key in ("unit_price", "total", "discount"):
            amount = halere(item.get(key + "_h"), f"{field}.{key}_h", nonnegative=key == "discount")
            converted[-1][key] = amount / 100 if amount is not None else None
    data = {
        **raw,
        "id": raw.get("receipt_id") or f"manual:{uuid4().hex}",
        "at": past_moment(raw["at"], "at"),
        "total": total / 100,
        "items": converted,
    }
    receipt = v.receipt(data, "receipt", manual=True)
    receipt["unexplained_h"] = line_difference(receipt["items"], total)
    # The discrepancy is completely derived from the already-hashed input.
    receipt["omitted"] = omitted
    return receipt


def warranty(raw):
    """Validate a complete warranty snapshot, independent from volatile line ids."""
    bought_on = date_field(raw.get("bought_on"), "bought_on", past=True)
    until = date_field(raw["until"], "until", required=True)
    if bought_on and until < bought_on:
        raise v.ShoppingError(v.INVALID_FIELD, "until")
    return {
        "name": v._text(raw["name"], "name", 160),
        "bought_on": bought_on,
        "until": until,
        "receipt_id": v._text(raw.get("receipt_id"), "receipt_id", 80, required=False),
        "line_name": v._text(raw.get("line_name"), "line_name", 120, required=False),
        "shop": v._text(raw.get("shop"), "shop", 120, required=False),
        "price_h": halere(raw.get("price_h"), "price_h", nonnegative=True),
        "serial": v._text(raw.get("serial"), "serial", 120, required=False),
        "note": v._text(raw.get("note"), "note", 1000, required=False),
    }
