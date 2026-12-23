"""Validate catalogue fields and calculate package dates independently of storage."""

from __future__ import annotations

import calendar
import math
import re
import unicodedata
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

EXPIRY_SOON_DAYS = 60
COFFEE_TEXT = (
    "name",
    "brand",
    "line",
    "originCountry",
    "originRegion",
    "process",
    "flavourNotes",
    "description",
    "brewMethods",
    "ean",
    "note",
    "source",
    "confidence",
)
FORMS = ("beans", "ground", "capsules", "instant", "other")
SPECIES = ("arabica", "robusta", "blend")
TASTE_VALUES = ("intensity", "acidity", "bitterness", "body", "sweetness")
TASTE_SOURCES = ("producer", "retailer", "own")
TASTE_DEFAULTS = dict.fromkeys((*TASTE_VALUES, "tasteSource"))
PACKAGE_DATES = ("bestBefore", "roastedOn", "openedOn", "finishedOn", "purchasedOn")


class CoffeeError(Exception):
    """Stable domain error and optional field for the WebSocket response."""

    def __init__(self, code: str, field: str | None = None) -> None:
        super().__init__(code, field)
        self.code = code
        self.field = field


def prague_today(now: datetime | None = None) -> date:
    """Get the civil date used for package transitions."""
    zone = ZoneInfo("Europe/Prague")
    return (now.astimezone(zone) if now is not None else datetime.now(zone)).date()


def end_date(value: str, *, month: bool = False) -> date:
    """Resolve an ISO date or month to the last day of its stated precision."""
    if month and re.fullmatch(r"[0-9]{4}-[0-9]{2}", value):
        year, number = map(int, value.split("-"))
        return date(year, number, calendar.monthrange(year, number)[1])
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError(value)
    return date.fromisoformat(value)


def expiry_status(best_before: str | None, today: date) -> str:
    """Classify a quality date using Prague calendar days."""
    if best_before is None:
        return "unknown"
    remaining = (end_date(best_before, month=True) - today).days
    return "expired" if remaining < 0 else "soon" if remaining <= EXPIRY_SOON_DAYS else "ok"


def _number(value: Any, field: str, minimum: float, maximum: float, step: float) -> None:
    if value is not None and (
        type(value) not in (int, float)
        or not minimum <= value <= maximum
        or not math.isfinite(value)
        or (step and value % step)
    ):
        raise CoffeeError("INVALID_FIELD", field)


def coffee_fields(changes: dict, previous: dict | None = None) -> dict:
    """Normalize editable catalogue fields and keep unknown facts nullable."""
    record = dict.fromkeys(
        (
            *COFFEE_TEXT,
            "roastLevel",
            "species",
            "arabicaPercent",
            "form",
            "defaultWeightG",
            "rating",
            "image",
        )
    )
    record.update(TASTE_DEFAULTS, favourite=False, archived=False)
    for field, value in changes.items():
        if field not in record or field == "image":
            raise CoffeeError("INVALID_FIELD", field)
        if field in COFFEE_TEXT:
            if value is not None and (not isinstance(value, str) or len(value) > 4000):
                raise CoffeeError("INVALID_FIELD", field)
            value = value.strip() or None if value is not None else None
        record[field] = value
    record = {**record, **previous, **{key: record[key] for key in changes}} if previous else record
    if not record["name"]:
        raise CoffeeError("INVALID_FIELD", "name")
    for field, allowed in (("form", FORMS), ("species", SPECIES), ("tasteSource", TASTE_SOURCES)):
        if record[field] is not None and record[field] not in allowed:
            raise CoffeeError("INVALID_FIELD", field)
    for field in ("favourite", "archived"):
        if type(record[field]) is not bool:
            raise CoffeeError("INVALID_FIELD", field)
    for field, lo, hi, step in (
        ("roastLevel", 1, 5, 1),
        *((field, 1, 5, 0.5) for field in TASTE_VALUES),
        ("arabicaPercent", 0, 100, 0),
        ("defaultWeightG", 0.01, 100000, 0),
        ("rating", 0, 5, 0.5),
    ):
        _number(record[field], field, lo, hi, step)
    if record["ean"] is not None and not valid_ean(record["ean"]):
        raise CoffeeError("INVALID_FIELD", "ean")
    return record


def same_kind(left: dict, right: dict) -> bool:
    """Match coffee by GTIN or by its recorded brand and normalized name."""

    def fold(value: str) -> str:
        return "".join(
            char
            for char in unicodedata.normalize("NFD", value.lower())
            if not unicodedata.category(char).startswith("M")
        )

    if left["ean"] and left["ean"] == right["ean"]:
        return True
    return bool(
        left["brand"]
        and right["brand"]
        and fold(left["brand"]) == fold(right["brand"])
        and fold(left["name"]) == fold(right["name"])
    )


def valid_ean(value: str) -> bool:
    """Accept standard GTIN lengths with a valid check digit."""
    return (
        len(value) in (8, 12, 13, 14)
        and bool(re.fullmatch(r"[0-9]+", value))
        and sum(int(digit) * (1 if i % 2 == 0 else 3) for i, digit in enumerate(reversed(value)))
        % 10
        == 0
    )


def package_fields(changes: dict, previous: dict) -> dict:
    """Merge editable package facts, enforcing precision and transition dates."""
    for field, value in changes.items():
        if field in PACKAGE_DATES:
            if value is not None:
                try:
                    end_date(value, month=field == "bestBefore")
                except (TypeError, ValueError):
                    raise CoffeeError("INVALID_FIELD", field) from None
        elif field == "weightG":
            _number(value, field, 0.01, 100000, 0)
        elif field == "priceCzk":
            _number(value, field, 0, 10000000, 0)
        elif field == "seller":
            if value is not None and (not isinstance(value, str) or len(value) > 400):
                raise CoffeeError("INVALID_FIELD", field)
        else:
            raise CoffeeError("INVALID_FIELD", field)
    result = {**previous, **changes}
    best = result["bestBefore"]
    result["bestBeforePrecision"] = None if best is None else "month" if len(best) == 7 else "day"
    opened, finished = result["openedOn"], result["finishedOn"]
    state = result["state"]
    if (
        (opened and state == "sealed")
        or (finished and state != "finished")
        or (state == "opened" and not opened)
        or (state == "finished" and not finished)
        or (opened and finished and opened > finished)
    ):
        raise CoffeeError("INVALID_DATE_ORDER")
    return result
