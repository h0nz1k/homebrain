"""Nákupy page (#291): offer listing with views, counts, „Co kupujete“ and leaflet status.

Why: the owner could not find the offers that matter to the household among ~2 000 leaflet
items. One read returns a page of offers for a view (``all``, ``gluten_free``,
``lactose_free``, ``usual``, ``for_you``) plus the counts every chip shows.

Where it ends: pure computation over plain data the store loaded (no DB, no HA, no clock –
``today`` is passed in). Expired offers are never returned; offers that start later are
flagged. There is no regular price in the data, so no discount is ever computed: „usual“
compares with the median unit price the household paid. ``usual`` needs a CERTAIN match
(automatic ``sure`` or a confirmed decision, never ``maybe``, never a rejected one) and a
comparable package size on both sides; otherwise the product is not shown.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable, Mapping
from datetime import date, timedelta
from statistics import median
from typing import Any, Final

from . import diet, rules, sizes
from .matching import CONFIRMED, REJECTED, SURE, analyse, fold, index_keys, match_analysed

VIEWS: Final = ("for_you", "usual", "gluten_free", "lactose_free", "all")
SORTS: Final = ("ending", "price", "name")
USUAL_WINDOW_DAYS: Final = 180
USUAL_MIN_DAYS: Final = 3
# „Co kupujete“ takes offers valid today or starting within this many days (#291).
USUAL_AHEAD_DAYS: Final = 7
PAGE_SIZE: Final = 20
# The Kupi search source of the importer (``letaky-<chain>`` are the chains' own leaflets).
KUPI_SOURCE: Final = "letaky-kupi"
PAGE_SIZE_MAX: Final = 100


def offer_target(shop: str, name_fold: str) -> str:
    return f"o:{shop}:{name_fold}"


def _offer(row: Mapping[str, Any], today: date) -> dict[str, Any] | None:
    """Public row of one stored offer, ``None`` when it has expired."""
    end = date.fromisoformat(row["valid_to"]) if row["valid_to"] else None
    if end is not None and end < today:
        return None
    start = date.fromisoformat(row["valid_from"]) if row["valid_from"] else None
    package = sizes.parse_size(row["name"], row["detail"])
    # Rows stored before the mixed / negation rules may still carry a label; the wording wins.
    labels = diet.labels(diet.decode(row["diet"]), row["name"], row["detail"])
    return {
        "id": row["id"],
        "source": row["source"],
        "shop": row["shop"],
        "name": row["name"],
        "detail": row["detail"],
        "price_h": row["price_h"],
        "price_without_card_h": row["price_without_card_h"],
        "needs_card": bool(row["needs_card"]),
        "max_qty": row["max_qty"],
        "kind": row["kind"],
        "url": row["url"],
        "valid_from": start.isoformat() if start else None,
        "valid_to": end.isoformat() if end else None,
        "starts_later": start is not None and start > today,
        "unit_price": sizes.unit_price(row["price_h"], package),
        "diet": labels,
        "diet_note": diet.note(labels, row["name"], row["detail"]),
        "usual": None,
        "on_list": False,
        "_fold": fold(f"{row['name']} {row['detail'] or ''}"),
        "_name_fold": row["name_fold"],
        "_package": package,
        "_variant": _variant(row["detail"]),
    }


def _variant(detail: str | None) -> str:
    """Detail wording without sizes, diet phrases and punctuation („jahoda“, „bílý“).

    Two rows of one product name with another non-empty variant are different products.
    """
    rest = diet.without_wording(sizes.without_size(detail))
    return " ".join(re.sub(r"[^\w%]+", " ", rest).split())


def _dedupe(offers: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One row per offer seen by several sources (same shop, name, price and validity).

    Rows of another package size, another diet wording („Jogurt 150 g“ vs „Jogurt, bez
    laktózy, 400 g“) or another variant in the detail („jahoda 150 g“ vs „bílý 150 g“) are
    different products and stay apart. A row without a printed size joins the one with a size
    only when the group prints a single size; with 150 g and 400 g it stays on its own.

    The chain's own leaflet wins over the Kupi search. Labels are the union of both rows,
    unless either wording is mixed (then no label, only the ``mixed`` note) or negated
    („není bez lepku“: no label, and no ``mixed`` note).
    """

    def same(offer: Mapping[str, Any]) -> tuple[Any, ...]:
        keys = ("shop", "_name_fold", "price_h", "valid_from", "valid_to")
        return tuple(offer[k] for k in keys)

    # Printed sizes per group: an unsized row cannot tell 150 g from 400 g.
    sized: dict[tuple[Any, ...], set[tuple[Any, ...]]] = defaultdict(set)
    for offer in offers:
        if (package := offer["_package"]) is not None:
            sized[same(offer)].add((package["dim"], package["amount"]))
    kept: dict[tuple[Any, ...], list[dict[str, Any]]] = {}
    ordered = sorted(offers, key=lambda o: (o["source"] == KUPI_SOURCE, o["id"]))
    for offer in ordered:
        key = same(offer)
        rows = kept.setdefault(key, [])
        one_size = len(sized[key]) <= 1
        first = next((row for row in rows if _same_product(row, offer, one_size)), None)
        if first is None:
            rows.append(offer)
            continue
        if diet.MIXED in (first["diet_note"], offer["diet_note"]):
            first["diet"], first["diet_note"] = [], diet.MIXED
        elif any(diet.is_negated(o["name"], o["detail"]) for o in (first, offer)):
            first["diet"] = []
            first["diet_note"] = diet.note([], first["name"], first["detail"])
        else:
            found = set(first["diet"]) | set(offer["diet"])
            first["diet"] = [d for d in diet.DIETS if d in found]
            first["diet_note"] = diet.note(first["diet"], first["name"], first["detail"])
    return sorted((o for rows in kept.values() for o in rows), key=lambda o: o["id"])


def _same_product(one: Mapping[str, Any], other: Mapping[str, Any], one_size: bool) -> bool:
    """Same package size (or one unknown while the group prints ``one_size``), the same
    variant (or one unnamed) and the same diet stated in the wording."""
    known = (one["_package"] is not None) + (other["_package"] is not None)
    if known == 2 and one["_package"] != other["_package"]:
        return False
    if known == 1 and not one_size:
        return False
    if one["_variant"] and other["_variant"] and one["_variant"] != other["_variant"]:
        return False
    return diet.from_wording(one["name"], one["detail"]) == diet.from_wording(
        other["name"], other["detail"]
    )


def _usual(
    offers: list[dict[str, Any]],
    products: Mapping[int, Mapping[str, Any]],
    decisions: Mapping[str, Mapping[str, str]],
    today: date,
) -> None:
    """Attach ``usual`` (paid median, saving) to offers that are cheaper than usual.

    Only offers valid today or starting within ``USUAL_AHEAD_DAYS`` qualify; a later
    offer stays in the other views without ``usual``.

    ``products``: ``{pid: {"names": [...], "days": n, "unit_prices": [(per, value_h), ...]}}``
    for products bought in the window. An offer matched by several products keeps the
    biggest saving.
    """
    index: dict[str, set[int]] = defaultdict(set)
    analysed = []
    by_target: dict[str, set[int]] = defaultdict(set)
    for i, offer in enumerate(offers):
        names = (analyse(offer["name"]), analyse(f"{offer['name']} {offer['detail'] or ''}"))
        analysed.append(names)
        by_target[offer_target(offer["shop"], offer["_name_fold"])].add(i)
        for key in index_keys(names[0]) | index_keys(names[1]):
            index[key].add(i)
    horizon = (today + timedelta(days=USUAL_AHEAD_DAYS)).isoformat()
    for pid, product in products.items():
        if product["days"] < USUAL_MIN_DAYS:
            continue
        subjects = {rules.subject_key(name) for name in product["names"]} | {
            subject
            for subject, targets in decisions.items()
            if targets.get(f"p:{pid}") == CONFIRMED
        }
        texts = [analyse(name) for name in product["names"]]
        candidates: set[int] = set()
        for text in texts:
            for key in index_keys(text):
                candidates |= index.get(key, set())
        for subject in subjects:
            for target, decision in decisions.get(subject, {}).items():
                if decision == CONFIRMED and target in by_target:
                    candidates |= by_target[target]
        for i in candidates:
            offer = offers[i]
            if offer["valid_from"] is not None and offer["valid_from"] > horizon:
                continue
            target = offer_target(offer["shop"], offer["_name_fold"])
            verdicts = {decisions.get(subject, {}).get(target) for subject in subjects}
            if REJECTED in verdicts:
                continue
            certain = CONFIRMED in verdicts or any(
                match_analysed(text, other) == SURE for text in texts for other in analysed[i]
            )
            if not certain:
                continue
            _attach_usual(offer, pid, product)


def _attach_usual(offer: dict[str, Any], pid: int, product: Mapping[str, Any]) -> None:
    unit = offer["unit_price"]
    package = offer["_package"]
    if unit["value_h"] is None or package is None:
        return
    paid = [value for per, value in product["unit_prices"] if per == unit["per"]]
    if not paid:
        return
    usual_unit = median(paid)
    if unit["value_h"] >= usual_unit:
        return
    usual_price = round(usual_unit * package["amount"])
    saving = usual_price - offer["price_h"]
    if saving <= 0:
        return
    current = offer["usual"]
    if current is not None and current["saving_h"] >= saving:
        return
    offer["usual"] = {
        "product_id": pid,
        "price_h": usual_price,
        "unit_price": {"value_h": round(usual_unit), "per": unit["per"], "reason": None},
        "saving_h": saving,
        "days": product["days"],
    }


def _in_view(offer: Mapping[str, Any], view: str) -> bool:
    if view == "all":
        return True
    if view == "usual":
        return offer["usual"] is not None
    if view == "for_you":
        return offer["usual"] is not None or bool(offer["diet"])
    return view in offer["diet"]


def _matches_text(offer: Mapping[str, Any], words: list[str]) -> bool:
    return all(word in offer["_fold"] for word in words)


def _sort_key(sort: str, view: str) -> Any:
    def key(offer: Mapping[str, Any]) -> tuple[Any, ...]:
        group = 0 if view == "for_you" and offer["usual"] is not None else 1
        if sort == "price":
            main: tuple[Any, ...] = (offer["price_h"],)
        elif sort == "name":
            main = (offer["_fold"],)
        else:
            main = (offer["valid_to"] or "9999-12-31", offer["starts_later"])
        return (group, *main, offer["_fold"], offer["shop"], offer["id"])

    return key


def list_texts(items: Iterable[Mapping[str, Any]]) -> list[tuple[str, Any]]:
    """Folded and analysed list texts without their quantity (``on_list`` input)."""
    texts = []
    for item in items:
        rest = rules.list_quantity(item.get("summary") or "")[1]
        # „Těstoviny (bez lepku)“ (``diet.item_text``) is the same text as the offer name.
        texts.append((diet.strip_suffix(fold(rest)), analyse(rest)))
    return texts


def on_list(offer: Mapping[str, Any], texts: list[tuple[str, Any]]) -> bool:
    """Whether an open list item names this offer (same text or a ``sure`` match)."""
    name = analyse(offer["name"])
    return any(
        folded == offer["_name_fold"] or match_analysed(text, name) == SURE
        for folded, text in texts
    )


def leaflets(sources: Iterable[Mapping[str, Any]], today: date) -> list[dict[str, Any]]:
    """Per source: fetched at, latest valid-to and how many offers are valid now / later.

    HomeBrain does not know why a source has no valid offers; it reports the facts only.
    """
    out = []
    for source in sources:
        out.append(
            {
                "source": source["source"],
                "fetched_at": source["fetched_at"],
                "valid_to": source["valid_to"],
                "valid": source["valid"],
                "upcoming": source["upcoming"],
                "shops": sorted(source["shops"]),
                "stale": source["valid"] == 0,
            }
        )
    return out


def compute(
    data: Mapping[str, Any],
    items: list[dict[str, Any]] | None,
    today: date,
    *,
    text: str | None = None,
    shops: Iterable[str] | None = None,
    view: str = "for_you",
    sort: str = "ending",
    page: int = 0,
    page_size: int = PAGE_SIZE,
) -> dict[str, Any]:
    """One page of offers for ``view`` with counts per view and per shop.

    View counts honour the text and shop filters, shop counts the text and the view, so
    every chip says what tapping it would show.
    """
    offers = _dedupe([o for row in data["offers"] if (o := _offer(row, today)) is not None])
    _usual(offers, data["products"], data["decisions"], today)
    open_items = items or []
    texts = list_texts(open_items)
    for offer in offers:
        offer["on_list"] = on_list(offer, texts)

    words = fold(text).split() if text else []
    wanted = set(shops or ())
    texted = [o for o in offers if _matches_text(o, words)]
    shopped = [o for o in texted if not wanted or o["shop"] in wanted]
    view_counts = {v: sum(1 for o in shopped if _in_view(o, v)) for v in VIEWS}
    shop_counts: dict[str, int] = dict.fromkeys(sorted({o["shop"] for o in offers}), 0)
    for offer in texted:
        if _in_view(offer, view):
            shop_counts[offer["shop"]] += 1
    selected = sorted((o for o in shopped if _in_view(o, view)), key=_sort_key(sort, view))
    start = page * page_size
    rows = [
        {
            **{k: v for k, v in o.items() if not k.startswith("_")},
            "group": None if view != "for_you" else ("usual" if o["usual"] else "diet"),
        }
        for o in selected[start : start + page_size]
    ]
    return {
        "rows": rows,
        "total": len(selected),
        "page": page,
        "page_size": page_size,
        "offers_total": len(offers),
        "counts": {"views": view_counts, "shops": shop_counts},
        "leaflets": leaflets(data["sources"], today),
        "has_receipts": data["has_receipts"],
        "list": {
            "available": items is not None,
            "items": [
                {
                    "uid": item.get("uid"),
                    "summary": item.get("summary") or "",
                    "diet": diet.labels(None, item.get("summary"), None),
                }
                for item in open_items
            ],
        },
    }


def window_start(today: date) -> date:
    return today - timedelta(days=USUAL_WINDOW_DAYS)
