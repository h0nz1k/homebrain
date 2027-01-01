"""Most often bought goods for the overview field ``frequent`` (#292).

Why: a backtest showed a plain list of goods bought on the most days beats the old interval
rule. Different receipt names of the same grocery count together (``groups``).

Where it ends: at most 12 rows ``{key, name, times, product_ids}`` from the last 90 days.
``times`` is distinct purchase days (``rules.purchase_days``; returns cancel out), minimum 3.
No interval, no „running out“ claim. ``usual`` stays the offers-cheaper-than-usual view.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping
from datetime import date, timedelta
from typing import Any, Final

from . import diet, groups, rules
from .matching import fold

WINDOW_DAYS: Final = 90
MIN_TIMES: Final = 3
LIMIT: Final = 12


def window_start(today: date) -> date:
    """First day of the 90-day window, inclusive (same shape as ``tips.window_start``)."""
    return today - timedelta(days=WINDOW_DAYS)


_TRAIL_PUNCT: Final = ".,;:!?"


def _plain(text: str) -> str:
    """Folded list or product text without quantity, a diet parenthesis or trailing punctuation.

    ``Těstoviny (bez lepku)`` and ``rohlíky,`` become the same keys as ``listCoversUsual``.
    """
    folded = diet.strip_suffix(fold(text)).rstrip(_TRAIL_PUNCT).strip()
    return fold(rules.list_quantity(folded)[1]).rstrip(_TRAIL_PUNCT).strip()


def _list_covers(summary: str, names: Iterable[str]) -> bool:
    """Whether an open list text is the group or a product in it, as a whole name.

    Quantity, a trailing ``(bez lepku)`` / ``(bez laktózy)`` and trailing punctuation
    are ignored (``rohlíky 5 ks``, ``10 rohlíků``, ``rohlíky,`` cover ``Rohlíky``).
    A longer name is left alone: ``Čaj`` does not cover ``Ledový čaj``, and
    ``Arašídové máslo`` does not cover ``Máslo``. Prefix and substring hits are not a match.
    """
    rest = _plain(summary)
    if not rest:
        return False
    return any(_plain(name) == rest for name in names if name)


def compute(
    products: Mapping[int, Mapping[str, Any]],
    lines: Iterable[Mapping[str, Any]],
    display: Mapping[int, str],
    items: list[dict[str, Any]] | None,
    today: date,
    *,
    merged: Iterable[int] = (),
) -> list[dict[str, Any]]:
    """``frequent`` rows for the overview, already filtered, ordered and capped.

    ``lines``: window rows ``{product_id, day, qty, name}``. ``merged``: product ids that
    received a person's merge – those stay one product and skip the generic table.
    """
    merged_ids = set(merged)
    since = window_start(today).isoformat()
    until = today.isoformat()
    by_product: dict[int, list[Mapping[str, Any]]] = defaultdict(list)
    for line in lines:
        day = line["day"]
        if day < since or day > until:
            continue
        pid = line["product_id"]
        if pid not in products:
            continue
        if groups.skipped(line.get("name")):
            continue
        by_product[pid].append(line)

    buckets: dict[str, dict[str, Any]] = {}
    for pid, rows in by_product.items():
        product = products[pid]
        own = product.get("own_name")
        names = [row["name"] for row in rows]
        grouped = None
        if not own and pid not in merged_ids:
            for name in names:
                grouped = groups.group_for(name)
                if grouped:
                    break
        if grouped is None:
            key = f"p:{pid}"
            bucket = buckets.setdefault(
                key,
                {
                    "key": key,
                    "name": display.get(pid) or names[0],
                    "product_ids": [],
                    "rows": [],
                    "labels": [],
                    "cover": [],
                },
            )
        else:
            key = f"g:{grouped.key}"
            bucket = buckets.setdefault(
                key,
                {
                    "key": key,
                    "name": grouped.name,
                    "product_ids": [],
                    "rows": [],
                    "labels": [],
                    "cover": [grouped.name, *groups.list_forms(grouped.key)],
                },
            )
        if pid not in bucket["product_ids"]:
            bucket["product_ids"].append(pid)
        bucket["rows"].extend((row["day"], row["qty"]) for row in rows)
        bucket["labels"].extend(row["name"] for row in rows if row["qty"] > 0)
        bucket["cover"].append(display.get(pid) or "")
        bucket["cover"].extend(names)

    list_texts = [item.get("summary") or "" for item in items or []]
    ranked: list[tuple[int, str, str, dict[str, Any]]] = []
    for bucket in buckets.values():
        days = rules.purchase_days(bucket["rows"])
        if len(days) < MIN_TIMES:
            continue
        name = bucket["name"]
        cover = list(bucket["cover"])
        if bucket["key"].startswith("g:"):
            name = f"{name}{groups.diet_suffix(bucket['labels'])}"
            cover.append(name)
        if any(_list_covers(text, cover) for text in list_texts):
            continue
        row = {
            "key": bucket["key"],
            "name": name,
            "times": len(days),
            "product_ids": sorted(bucket["product_ids"]),
        }
        last = days[-1] if isinstance(days[-1], str) else str(days[-1])
        ranked.append((len(days), last, bucket["key"], row))
    ranked.sort(key=lambda item: item[2])
    ranked.sort(key=lambda item: item[1], reverse=True)
    ranked.sort(key=lambda item: item[0], reverse=True)
    return [item[3] for item in ranked[:LIMIT]]
