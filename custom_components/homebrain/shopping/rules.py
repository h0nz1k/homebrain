"""Shopping rules without HA imports: list quantity, paid price, suggestions, prices, totals.

Why: the rules (4–6 in #288) decide what the household sees; keeping them pure makes each one
testable on its own, including its negative case.
Where it ends: inputs are plain dicts prepared by the store (one executor job); nothing here
reads the database, the todo entity or the clock (``today`` is always passed in).
Money is integer haléře inside; prices per unit may be fractional haléře until rounded.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from datetime import date, timedelta
from math import ceil
from statistics import median
from typing import Any, Final

from .matching import LEVEL_RANK, counts_in_totals, fold
from .sizes import UNITS

OLD_PRICE_DAYS: Final = 30
OFFER_LOOKAHEAD_DAYS: Final = 7
OFFERS_PER_SHOP: Final = 5
SUGGEST_MIN_TIMES: Final = 3
SUGGEST_DUE_FACTOR: Final = 0.8
SUGGEST_MAX_MEDIAN: Final = 60
SUGGEST_STOPPED_FACTOR: Final = 3

_QTY = r"(\d+(?:[.,]\d+)?)\s*(x|×|ks|kg|dkg|g|l|cl|ml)?"
_LEADING: Final = re.compile(rf"^\s*{_QTY}\s+(\S.*)$", re.IGNORECASE)
_LEADING_X: Final = re.compile(r"^\s*(\d+(?:[.,]\d+)?)\s*([x×])(\S.*)$", re.IGNORECASE)
_TRAILING: Final = re.compile(rf"^(.*\S)\s+{_QTY}\s*$", re.IGNORECASE)
_PACKAGE_EPS: Final = 1e-6


def list_quantity(text: str, package: Mapping[str, Any] | None = None) -> tuple[float, str]:
    """Quantity of one list text in packages of the matched product, plus the text without it.

    A bare number or ``x`` is a count (``2x mléko``, ``3 rohlíky``), and so is ``ks`` at the
    start (``3 ks rohlík``). A number with a unit is a size (``mléko 2 l``, ``Vejce 10 ks``):
    it is turned into packages of ``package`` (``{"dim", "amount", "weighed"?}``, the matched
    product's package), rounded up; one package without a comparable package size. A weighed
    product (paid per kg / l) takes the amount itself. Pieces of a product without a printed
    size are a count (``rohlík 3 ks``).
    Where it ends: only the start or end of the text is read; ``rest`` (and so the decision
    key) is the same whatever ``package`` is.
    """
    found = _LEADING_X.match(text) or _LEADING.match(text)
    leading = found is not None
    if found:
        number, unit, rest = found.groups()
    elif found := _TRAILING.match(text):
        rest, number, unit = found.groups()
    else:
        return 1.0, text.strip()
    qty = float(number.replace(",", "."))
    unit = (unit or "").lower()
    if qty <= 0:
        return 1.0, text.strip()
    if unit in ("", "x", "×") or (unit == "ks" and leading):
        return qty, rest.strip()
    return _packages(qty, unit, package), rest.strip()


def _packages(amount: float, unit: str, package: Mapping[str, Any] | None) -> float:
    """Packages of ``package`` needed for ``amount`` of ``unit`` (rule 6)."""
    dim, factor = UNITS[unit]
    if package is None or package.get("dim") != dim or not package.get("amount"):
        return amount if dim == "ks" and package is None else 1.0
    ratio = amount * factor / package["amount"]
    if package.get("weighed"):
        return round(ratio, 6)
    return float(max(1, ceil(ratio - _PACKAGE_EPS)))


def subject_key(text: str) -> str:
    """Key a person's decision is stored under: folded text without the quantity."""
    return fold(list_quantity(text)[1])


def paid_unit_price(
    qty: float, total_h: int | None, discount_h: int, unit_price_h: int | None
) -> float | None:
    """Paid price per unit = (total - discount) / qty; returns and free lines have none."""
    if qty <= 0:
        return None
    if total_h is not None:
        paid = (total_h - discount_h) / qty
    elif unit_price_h is not None:
        paid = unit_price_h - discount_h / qty
    else:
        return None
    return paid if paid > 0 else None


def purchase_days(rows: Iterable[tuple[Any, float]]) -> list[Any]:
    """Distinct purchase days; a return (negative qty) is subtracted from the latest purchase.

    Two receipts on one day are one purchase. A day whose net quantity drops to zero or below
    is not a purchase. Days are anything sortable by date (``date`` or ISO ``YYYY-MM-DD``).
    """
    per_day: dict[Any, float] = {}
    for day, qty in rows:
        per_day[day] = per_day.get(day, 0.0) + qty
    kept: list[list[Any]] = []
    for day in sorted(per_day):
        qty = per_day[day]
        if qty > 0:
            kept.append([day, qty])
            continue
        while qty < 0 and kept:
            kept[-1][1] += qty
            if kept[-1][1] > 1e-9:
                qty = 0.0
            else:
                qty = kept[-1][1]
                kept.pop()
    return [day for day, _ in kept]


def suggestion(days: list[date], today: date) -> dict[str, Any] | None:
    """Reason in numbers when the product is probably running out, else ``None``.

    Bought on ≥ 3 days, median gap ≤ 60 days, ≥ 0.8 × median since the last purchase and the
    last purchase within 3 × median (otherwise the household stopped buying it).
    """
    if len(days) < SUGGEST_MIN_TIMES:
        return None
    gaps = [(b - a).days for a, b in zip(days, days[1:], strict=False)]
    every = median(gaps)
    if every <= 0 or every > SUGGEST_MAX_MEDIAN:
        return None
    ago = (today - days[-1]).days
    if ago < SUGGEST_DUE_FACTOR * every or ago > SUGGEST_STOPPED_FACTOR * every:
        return None
    return {"every_days": every, "last_days_ago": ago, "times": len(days)}


def offer_state(offer: Mapping[str, Any], today: date) -> str | None:
    """``valid`` today, ``from`` when it starts within 7 days, else ``None`` (never expired)."""
    start, end = offer.get("valid_from"), offer.get("valid_to")
    if end is not None and end < today:
        return None
    if start is None or start <= today:
        return "valid"
    if start <= today + timedelta(days=OFFER_LOOKAHEAD_DAYS):
        return "from"
    return None


def item_prices(
    matched_lines: Iterable[Mapping[str, Any]],
    matched_offers: Iterable[tuple[Mapping[str, Any], str]],
    today: date,
) -> dict[str, Any]:
    """Last paid price, valid / upcoming promo offers and e-shop prices of one list item.

    ``matched_lines``: the last paid line per (product, shop) with its ``match`` level.
    Only the best match level present is used, so a ``maybe`` never hides a ``sure``. Offers:
    ``maybe`` ones only when nothing better matched, at most 5 per shop (cheapest first).
    """
    lines = list(matched_lines)
    last = None
    if lines:
        best = max(LEVEL_RANK.get(line["match"], 0) for line in lines)
        last = max(
            (line for line in lines if LEVEL_RANK.get(line["match"], 0) == best),
            key=lambda line: (line["at"], line["shop"]),
        )
    views = [
        {**offer, "match": level, "from": state == "from"}
        for offer, level in matched_offers
        if (state := offer_state(offer, today)) is not None
    ]
    if any(counts_in_totals(v["match"]) for v in views):
        views = [v for v in views if counts_in_totals(v["match"])]
    views.sort(key=lambda o: (o["shop"], o["from"], o["price_h"]))
    promo = _per_shop([v for v in views if v["kind"] != "regular"])
    eshop = _per_shop([v for v in views if v["kind"] == "regular"])
    return {"last_paid": last, "offers": promo, "eshop": eshop}


def _per_shop(views: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """At most ``OFFERS_PER_SHOP`` offers per shop (``views`` sorted by shop and price)."""
    seen: dict[str, int] = {}
    kept = []
    for view in views:
        if (count := seen.get(view["shop"], 0)) < OFFERS_PER_SHOP:
            kept.append(view)
            seen[view["shop"]] = count + 1
    return kept


def shop_price(
    shop: str,
    lines: Iterable[Mapping[str, Any]],
    offers: Iterable[tuple[Mapping[str, Any], str]],
    today: date,
) -> dict[str, Any] | None:
    """Price of one list item in one shop for the totals (rule 6), ``maybe`` never counts.

    A valid offer first (lowest), else the last paid price in THAT shop (``old`` after 30 days).
    """
    valid = [
        o
        for o, level in offers
        if o["shop"] == shop and counts_in_totals(level) and offer_state(o, today) == "valid"
    ]
    if valid:
        best = min(valid, key=lambda o: o["price_h"])
        return {
            "price_h": best["price_h"],
            "source": "offer",
            "needs_card": bool(best.get("needs_card")),
            "old": False,
        }
    paid = [ln for ln in lines if ln["shop"] == shop and counts_in_totals(ln["match"])]
    if not paid:
        return None
    last = max(paid, key=lambda ln: ln["at"])
    return {
        "price_h": last["paid_h"],
        "source": "receipt",
        "needs_card": False,
        "old": (today - last["day"]).days > OLD_PRICE_DAYS,
    }


def shop_totals(items: list[Mapping[str, Any]], shops: Iterable[str]) -> dict[str, Any]:
    """Sum per shop for the open list plus the comparison over items priced in every shop.

    ``items``: ``{"key", "qty", "prices": {shop: shop_price(...) | None}}``. A shop with fewer
    priced items must never look cheaper only because items are missing, hence ``common``.
    """
    rows = []
    priced_by_shop: dict[str, set[str]] = {}
    for shop in sorted(set(shops)):
        total = 0.0
        priced, missing, old, card = [], [], [], []
        for item in items:
            price = item["prices"].get(shop)
            if price is None:
                missing.append(item["key"])
                continue
            total += price["price_h"] * item["qty"]
            priced.append(item["key"])
            if price["old"]:
                old.append(item["key"])
            if price["needs_card"]:
                card.append(item["key"])
        if not priced:
            continue
        priced_by_shop[shop] = set(priced)
        rows.append(
            {
                "shop": shop,
                "sum_h": round(total),
                "priced": len(priced),
                "missing": len(missing),
                "missing_items": missing,
                "old_items": old,
                "card_items": card,
            }
        )
    common_keys = set.intersection(*priced_by_shop.values()) if priced_by_shop else set()
    common_items = [item["key"] for item in items if item["key"] in common_keys]
    common = {
        "items": common_items,
        "sums_h": {
            shop: round(
                sum(
                    item["prices"][shop]["price_h"] * item["qty"]
                    for item in items
                    if item["key"] in common_keys
                )
            )
            for shop in priced_by_shop
        },
    }
    return {"shops": rows, "common": common}
