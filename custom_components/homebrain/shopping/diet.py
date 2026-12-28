"""Diet labels of an offer: „bez lepku“ / „bez laktózy“ only where it is written (#291).

Why: a household member avoids gluten or lactose and wants to see such offers at a glance.
The label is the union of what the leaflet import states (``diet``) and explicit wording in
the product name and detail („bez lepku“, „bezlaktózový“, „gluten free“, „bez lepku a
laktózy“ …).

Where it ends: composition is never inferred. „se sníženým obsahem laktózy“, „bez cukru“ or a
brand line (``K-Free``) give no label; the K-Free line only gets the note ``k_free`` („ověř na
obalu“). A mixed offer („klasické i bezlepkové“, „i bez laktózy“, „v nabídce také bez lepku“)
gets no label either, even when the import sends ``diet``: only the note ``mixed`` („jen
některé druhy, ověř na obalu“). Pet food never gets a label (a dog food „bez lepku“ is not
food for the household). A missing label means „not labelled“, never „unsuitable“. Pure
functions, no HA imports.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Final

from .matching import fold

GLUTEN_FREE: Final = "gluten_free"
LACTOSE_FREE: Final = "lactose_free"
DIETS: Final = (GLUTEN_FREE, LACTOSE_FREE)
K_FREE: Final = "k_free"
MIXED: Final = "mixed"

# Matched in the folded text (lower case, no diacritics).
_BOTH: Final = re.compile(
    r"\bbez\s+(?:lepku|laktozy)\s*(?:a|i|,|&)\s*(?:bez\s+)?(?:lepku|laktozy)\b"
    r"|\bgluten\s*(?:a|and|&|,)\s*lactose[\s-]*free\b"
    r"|\blactose\s*(?:a|and|&|,)\s*gluten[\s-]*free\b"
)
_GLUTEN: Final = re.compile(r"\bbez\s+lepku\b|\bbezlepkov\w*|\bgluten[\s-]*free\b")
_LACTOSE: Final = re.compile(r"\bbez\s+laktozy\b|\bbezlaktozov\w*|\blactose[\s-]*free\b")
_FREE: Final = r"(?:bez\s+(?:lepku|laktozy)|bezlepkov\w*|bezlaktozov\w*)"
# Only some variants are free: „klasické i bezlepkové“, „běžný nebo bezlepkový“, „i bez
# laktózy“, „s laktózou i bez laktózy“, „v nabídce také bez lepku“ (checked after removing
# the „bez lepku a/i laktózy“ wording, which labels one product).
_MIXED: Final = re.compile(
    rf"\b(?:i|nebo|ci|take|tez|rovnez)\s+{_FREE}"
    r"|\b(?:s|se)\s+(?:lepkem|laktozou)\b"
)
_K_FREE: Final = re.compile(r"\bk[\s-]*free\b")
_PET: Final = re.compile(
    r"\bpro\s+(?:psy|psa|pejsky|kocky|kocku|kotata|stenata|mazlicky|zvirata)\b"
    r"|\b(?:psi|kocici)\b|\bkrmivo\b|\bgranule\b|\bpamlsk\w*|\bkapsick\w*\s+pro\b"
    r"|\b(?:dog|cat|pet)\s*food\b"
)


def is_pet_food(*texts: str | None) -> bool:
    """Whether the printed text names pet food (then it never carries a diet label)."""
    return bool(_PET.search(fold(" ".join(t for t in texts if t))))


def is_mixed(*texts: str | None) -> bool:
    """Whether the wording says only some variants are free (then no symbol, only a note)."""
    folded = _BOTH.sub(" ", fold(" ".join(t for t in texts if t)))
    return bool(_MIXED.search(folded))


def from_wording(*texts: str | None) -> set[str]:
    """Diet labels stated explicitly in the text; nothing is inferred from ingredients."""
    folded = fold(" ".join(t for t in texts if t))
    if not folded or _PET.search(folded) or is_mixed(folded):
        return set()
    found: set[str] = set()
    if _BOTH.search(folded):
        found |= {GLUTEN_FREE, LACTOSE_FREE}
    if _GLUTEN.search(folded):
        found.add(GLUTEN_FREE)
    if _LACTOSE.search(folded):
        found.add(LACTOSE_FREE)
    return found


def labels(imported: Iterable[str] | None, name: str | None, detail: str | None) -> list[str]:
    """Union of the imported labels and the wording, in the fixed order of ``DIETS``.

    Pet food and mixed offers get none, whatever the import says.
    """
    if is_pet_food(name, detail) or is_mixed(name, detail):
        return []
    found = {d for d in imported or () if d in DIETS} | from_wording(name, detail)
    return [d for d in DIETS if d in found]


TEXT: Final = {GLUTEN_FREE: "bez lepku", LACTOSE_FREE: "bez laktózy"}
_SUFFIX: Final = re.compile(r"\s*\((?:bez (?:lepku|laktozy))(?:, bez (?:lepku|laktozy))?\)\s*$")


def item_text(summary: str, diet: Iterable[str]) -> str:
    """List item text that keeps the offer's labels: „Těstoviny (bez lepku)“.

    Only labels the text does not already say are appended (the label may come from the
    detail or the import). The list then shows the symbol again from the wording.
    """
    wanted = [d for d in DIETS if d in set(diet)]
    missing = [d for d in wanted if d not in from_wording(summary)]
    if not missing or is_pet_food(summary) or is_mixed(summary):
        return summary
    return f"{summary} ({', '.join(TEXT[d] for d in missing)})"


def strip_suffix(folded: str) -> str:
    """Folded list text without the label suffix of ``item_text`` (for matching offers)."""
    return _SUFFIX.sub("", folded)


def encode(values: Iterable[str]) -> str:
    """Column form (``"gluten_free,lactose_free"``); empty string = not labelled."""
    return ",".join(d for d in DIETS if d in set(values))


def decode(value: str | None) -> list[str]:
    return [d for d in (value or "").split(",") if d in DIETS]


def note(diet: Iterable[str], name: str | None, detail: str | None) -> str | None:
    """Text tag without a symbol: ``mixed`` for a mixed offer, ``k_free`` for the K-Free line."""
    if list(diet) or is_pet_food(name, detail):
        return None
    if is_mixed(name, detail):
        return MIXED
    return K_FREE if _K_FREE.search(fold(f"{name or ''} {detail or ''}")) else None
