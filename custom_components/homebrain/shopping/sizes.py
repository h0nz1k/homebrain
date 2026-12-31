"""Package size and unit price from a product name (rule 1).

Why: a price per package says little when packages differ; a price per kg, l or piece does.
Where it ends: the size is read only from what is printed (name + detail) or set by a person.
Nothing is guessed: no printed size, a range („90–150 g“) or several sizes („150 g, 90 g“)
mean no unit price (``size_unknown``), because the price per kg differs. Unit prices are
only comparable within one dimension (``kg`` / ``l`` / ``ks``).
"""

from __future__ import annotations

import re
from functools import lru_cache
from typing import Any, Final

from .matching import TEXT_CACHE, strip_marks

# unit -> (dimension, factor to the base unit of that dimension)
UNITS: Final = {
    "kg": ("kg", 1.0),
    "dkg": ("kg", 0.01),
    "g": ("kg", 0.001),
    "l": ("l", 1.0),
    "cl": ("l", 0.01),
    "ml": ("l", 0.001),
    "ks": ("ks", 1.0),
}
DIMENSIONS: Final = ("kg", "l", "ks")
SIZE_UNKNOWN: Final = "size_unknown"
DIMENSION_MISMATCH: Final = "dimension_mismatch"

_NUM = r"\d+(?:[.,]\d+)?"
_MULTI = re.compile(rf"(?<![\d.,])(\d+)\s*[x×]\s*({_NUM})\s*(kg|dkg|g|ml|cl|l|ks)(?![a-z])")
_SINGLE = re.compile(rf"(?<![\d.,])({_NUM})\s*(kg|dkg|g|ml|cl|l|ks)(?![a-z])")
_UNIT = r"(?:kg|dkg|g|ml|cl|l|ks)(?![a-z])"
_PRICE = r"(?:\d{1,3}(?:\s\d{3})+|\d+)(?:[.,]\d+)?"
_PRICES = rf"{_PRICE}(?:\s*[-–]\s*{_PRICE})?"
# „100 g = 17,96 Kč“, „1 kg 89,90 Kč“: a printed unit price; „max. 5 ks“: a limit. No package.
_PER_UNIT = re.compile(
    r"(?<![\d.,])(?:100\s*(?:g|ml)|1\s*(?:kg|l|ks))\s*"
    rf"(?:=\s*{_PRICES}(?!\d|[.,]\d|\s*{_UNIT})(?:\s*kc\b)?|(?:-|–|:|/)?\s*{_PRICES}\s*kc\b)"
    r"|(?<!dr\.)(?<!dr\.\s)\b(?:max|min|maximalne|minimalne)\b\.?\s*\d+\s*ks\b"
)
# A number tied to the size after it: „90–150 g“, „90 a 150 g“, „90, 150 g“, „od 100 g“,
# „az 150 g“. Any sign but %, a dot and a bracket ties them; a decimal comma has no space.
_TIE = r"(?:[^\w\s%.,()]|,(?=\s)|\b(?:a|i|nebo|anebo|ci|az|do|vs|resp|popr|prip|pripadne)\b\.?)"
_RANGE = re.compile(
    rf"(?<![\w.,]){_NUM}\s*(?:{_TIE}\s*)+{_NUM}\s*{_UNIT}"
    rf"|(?<![\d.,]){_NUM}\s*{_UNIT}\s*(?:-|–|—|/|\baz\b|\bdo\b)\s*{_NUM}\s*{_UNIT}"
    rf"|(?<!dr\.)(?<!dr\.\s)\b(?:od|do|az|min|max|minimalne|maximalne)\b\.?\s*{_NUM}\s*{_UNIT}"
    # „90,150 g“ and „1 196 g“: a list or thousands, never 90.15 g or 196 g.
    r"|(?<![\w.,-])\d{1,3}(?:[.,]|\s)\d{3}\s*(?:g|ml)(?![a-z])"
)


_fold = lru_cache(maxsize=TEXT_CACHE)(strip_marks)


def _number(text: str) -> float:
    return float(text.replace(",", "."))


@lru_cache(maxsize=TEXT_CACHE)
def printed(text: str | None) -> frozenset[tuple[str, float]]:
    """Every different package size a text prints (``3 ks, 100 g`` -> pieces and weight)."""
    return frozenset(_printed(_fold(text)))


def _printed(folded: str) -> list[tuple[str, float]]:
    """Every package size printed in a folded text, in order, as ``(dim, amount)``."""
    text = _PER_UNIT.sub(" ", folded)
    found = []
    for match in _MULTI.finditer(text):
        count, amount, unit = match.groups()
        dim, factor = UNITS[unit]
        found.append((match.start(), dim, round(int(count) * _number(amount) * factor, 6)))
    for match in _SINGLE.finditer(_MULTI.sub(lambda m: " " * len(m[0]), text)):
        amount, unit = match.groups()
        dim, factor = UNITS[unit]
        found.append((match.start(), dim, round(_number(amount) * factor, 6)))
    return [(dim, amount) for _, dim, amount in sorted(found) if amount > 0]


@lru_cache(maxsize=TEXT_CACHE)
def is_ambiguous(text: str | None) -> bool:
    """Whether the text prints a range or several different sizes of one dimension."""
    folded = _fold(text)
    if _RANGE.search(_MULTI.sub(" ", _PER_UNIT.sub(" ", folded))):
        return True
    found = printed(text)
    return len(found) > len({dim for dim, _ in found})


def parse_size(*texts: str | None) -> dict[str, Any] | None:
    """``{"dim", "amount"}`` in base units (kg, l, ks) from the first text that prints one.

    ``"6x0,5 l"`` -> ``{"dim": "l", "amount": 3.0}``; ``"Rohlík"`` -> ``None``.
    A text with a range or several sizes gives ``None``. Later texts win (``detail`` is more
    specific than the name), so pass ``name, detail``.
    """
    for text in reversed(texts):
        folded = _fold(text)
        if not folded:
            continue
        if is_ambiguous(text):
            return None
        if found := _printed(folded):
            return {"dim": found[0][0], "amount": found[0][1]}
    return None


@lru_cache(maxsize=TEXT_CACHE)
def without_size(text: str | None) -> str:
    """Folded text with every printed size removed (``"jahoda 6x150 g"`` -> ``"jahoda "``)."""
    return _SINGLE.sub(" ", _MULTI.sub(" ", _fold(text)))


def unit_size(unit: str | None, qty: float) -> dict[str, Any] | None:
    """Size implied by a receipt line sold by weight or volume (``0,532 kg``)."""
    if unit in UNITS and UNITS[unit][0] != "ks" and qty > 0:
        dim, factor = UNITS[unit]
        return {"dim": dim, "amount": round(qty * factor, 6)}
    return None


def unit_price(price_h: float | None, size: dict[str, Any] | None) -> dict[str, Any]:
    """Price per base unit in haléře, or ``None`` with the reason ``size_unknown``."""
    if price_h is None or size is None or not size.get("amount"):
        return {"value_h": None, "per": None, "reason": SIZE_UNKNOWN}
    return {"value_h": round(price_h / size["amount"]), "per": size["dim"], "reason": None}


def compare_unit_prices(a: dict[str, Any], b: dict[str, Any]) -> int | None:
    """``-1`` / ``0`` / ``1`` when ``a`` is cheaper / equal / dearer; ``None`` if not comparable."""
    if a.get("value_h") is None or b.get("value_h") is None or a.get("per") != b.get("per"):
        return None
    return (a["value_h"] > b["value_h"]) - (a["value_h"] < b["value_h"])
