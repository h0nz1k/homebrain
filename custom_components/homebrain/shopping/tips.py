"""Nákupy page (#291): offer listing with views, counts, „Co kupujete“ and leaflet status.

Why: the owner could not find the offers that matter to the household among ~2 000 leaflet
items. One read returns a page of offers for a view (``all``, ``gluten_free``,
``lactose_free``, ``soy_free``, ``usual``, ``for_you``) plus the counts every chip shows.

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

from . import allergens, diet, images, rules, sizes
from .matching import CONFIRMED, REJECTED, SURE, analyse, fold, index_keys, match_analysed

VIEWS: Final = ("for_you", "usual", "gluten_free", "lactose_free", "soy_free", "all")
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
    stated = allergens.decode(row["allergens"] if "allergens" in row.keys() else None)
    note = diet.note(labels, row["name"], row["detail"])
    labels, note = allergens.apply_gluten_safety(labels, note, stated)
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
        "diet_note": note,
        "allergens": stated,
        "usual": None,
        "on_list": False,
        "_fold": fold(f"{row['name']} {row['detail'] or ''}"),
        "_name_fold": row["name_fold"],
        "_package": package,
        "_sizes": sizes.printed(row["name"]) | sizes.printed(row["detail"]),
        "_variant": _variant(row["detail"]),
        # Column text; decoded only for the returned page (#303), the listing stays as fast.
        "_image": row["image"] if "image" in row.keys() else None,
    }


def _variant(detail: str | None) -> str:
    """Detail wording without sizes, diet phrases and punctuation („jahoda“, „bílý“)."""
    rest = diet.without_wording(sizes.without_size(detail))
    return " ".join(re.sub(r"[^\w%]+", " ", rest).split())


def _dedupe(offers: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One row per offer seen by several sources; the chain's own leaflet wins over Kupi.

    Only rows that agree in everything merge: shop, name, price, validity, package size, the
    rest of the detail and the diet wording. Any difference keeps both rows: a product shown
    twice is harmless, a label handed to another product is not. For the same reason a label
    only the import states is dropped when a row of the same name, price and validity says
    „není bez lepku“ or „jen některé druhy“.

    Pictures (#303): the shown row keeps its own; without one it takes the first picture of a
    merged row. Merged rows always share the shop, so a picture never crosses shops.
    """

    def group(offer: Mapping[str, Any]) -> tuple[Any, ...]:
        keys = ("shop", "_name_fold", "price_h", "valid_from", "valid_to")
        return tuple(offer[k] for k in keys)

    doubted = {
        group(o)
        for o in offers
        if diet.is_mixed(o["name"], o["detail"]) or diet.is_negated(o["name"], o["detail"])
    }
    kept: dict[tuple[Any, ...], dict[str, Any]] = {}
    for offer in sorted(offers, key=lambda o: (o["source"] == KUPI_SOURCE, o["id"])):
        said = diet.from_wording(offer["name"], offer["detail"])
        if group(offer) in doubted:
            offer["diet"] = [d for d in offer["diet"] if d in said]
        package = offer["_package"]
        # Without one certain size („90–150 g“) only the same detail is the same offer.
        # Every printed size counts: „3 ks, 100 g“ is not „3 ks, 200 g“.
        size = (
            (package["dim"], package["amount"], offer["_sizes"])
            if package
            else fold(offer["detail"] or "")
        )
        first = kept.setdefault((group(offer), size, offer["_variant"], frozenset(said)), offer)
        found = {*first["diet"], *offer["diet"]}
        first["diet"] = [d for d in diet.DIETS if d in found]
        if first["_image"] is None and offer["shop"] == first["shop"]:
            first["_image"] = offer["_image"]
        first["allergens"] = allergens.merge(first.get("allergens"), offer.get("allergens"))
        labels, note = allergens.apply_gluten_safety(
            first["diet"],
            diet.note(first["diet"], first["name"], first["detail"]),
            first["allergens"],
        )
        first["diet"] = labels
        first["diet_note"] = note
    return sorted(kept.values(), key=lambda o: o["id"])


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
    if view == "soy_free":
        return allergens.stated_soy_free(offer.get("allergens"))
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


def prepare(data: Mapping[str, Any], today: date) -> list[dict[str, Any]]:
    """Every running offer with labels and ``usual``: the slow part, the same for each query.

    The result depends only on ``data`` and ``today``, so the store keeps it until either
    changes (#300). Nobody may change the rows afterwards.
    """
    offers = _dedupe([o for row in data["offers"] if (o := _offer(row, today)) is not None])
    _usual(offers, data["products"], data["decisions"], today)
    return offers


def compute(
    data: Mapping[str, Any],
    items: list[dict[str, Any]] | None,
    today: date,
    *,
    offers: list[dict[str, Any]] | None = None,
    text: str | None = None,
    shops: Iterable[str] | None = None,
    view: str = "for_you",
    sort: str = "ending",
    page: int = 0,
    page_size: int = PAGE_SIZE,
) -> dict[str, Any]:
    """One page of offers for ``view`` with counts per view and per shop.

    View counts honour the text and shop filters, shop counts the text and the view, so
    every chip says what tapping it would show. ``offers``: the kept result of ``prepare``.
    """
    if offers is None:
        offers = prepare(data, today)
    listed = items or []
    open_items = [item for item in listed if not item.get("done")]
    texts = list_texts(open_items)

    words = fold(text).split() if text else []
    wanted = set(shops or ())
    texted = [o for o in offers if _matches_text(o, words)]
    shopped = [o for o in texted if not wanted or o["shop"] in wanted]
    # One pass over the filtered offers: six separate `_in_view` scans made `soy_free` slower.
    view_counts = dict.fromkeys(VIEWS, 0)
    selected_src: list[dict[str, Any]] = []
    for offer in shopped:
        diet_labels = offer["diet"]
        usual = offer["usual"] is not None
        soy_free = allergens.stated_soy_free(offer.get("allergens"))
        view_counts["all"] += 1
        if usual:
            view_counts["usual"] += 1
        if usual or diet_labels:
            view_counts["for_you"] += 1
        if "gluten_free" in diet_labels:
            view_counts["gluten_free"] += 1
        if "lactose_free" in diet_labels:
            view_counts["lactose_free"] += 1
        if soy_free:
            view_counts["soy_free"] += 1
        if _in_view(offer, view):
            selected_src.append(offer)
    shop_counts: dict[str, int] = dict.fromkeys(sorted({o["shop"] for o in offers}), 0)
    for offer in texted:
        if _in_view(offer, view):
            shop_counts[offer["shop"]] += 1
    selected = sorted(selected_src, key=_sort_key(sort, view))
    start = page * page_size
    rows = [
        {
            **{k: v for k, v in o.items() if not k.startswith("_")},
            "image": images.decode(o["_image"]),
            "on_list": on_list(o, texts),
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
                    "diet": diet.item_labels(item.get("summary")),
                    "done": bool(item.get("done")),
                }
                for item in listed
            ],
        },
    }


def window_start(today: date) -> date:
    return today - timedelta(days=USUAL_WINDOW_DAYS)
