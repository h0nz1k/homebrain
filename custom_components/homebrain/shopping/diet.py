"""Diet labels of an offer: „bez lepku“ / „bez laktózy“ only where it is written (#291).

Why: a household member avoids gluten or lactose and wants to see such offers at a glance.
The label is the union of what the leaflet import states (``diet``) and explicit wording in
the product name and detail („bez lepku“, „bezlaktózový“, „gluten free“, „bez lepku a
laktózy“ …).

Where it ends: a wrong symbol is worse than none, so the wording is not parsed as a sentence.
Any doubt word anywhere in the text (``_NOT``, ``_PARTIAL``, a leftover „lepek“ / „laktóza“)
drops the symbol, whatever its position or the punctuation around it; some truly free products
lose it too. In the detail the diet must also be an item of its own („bezlepkové, 65 g“), not
part of a longer phrase. A partial offer („klasické i bezlepkové“, „jen vybrané druhy“) gets
the note ``mixed`` („jen některé druhy, ověř na obalu“), a negation gets nothing. Only a note
about the store („jen hypermarket“) is ignored: it says nothing about the product. Composition
is never inferred, the K-Free line only gets the note ``k_free``, pet food never gets a label.
A missing label means „not labelled“, never „unsuitable“. Pure functions, no HA imports.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Final

from . import sizes
from .matching import fold

GLUTEN_FREE: Final = "gluten_free"
LACTOSE_FREE: Final = "lactose_free"
DIETS: Final = (GLUTEN_FREE, LACTOSE_FREE)
K_FREE: Final = "k_free"
MIXED: Final = "mixed"

# Matched in the folded text (lower case, no diacritics).
_G: Final = r"(?:bez\s+lepku|bezlepkov\w*)"
_L: Final = r"(?:bez\s+laktozy|bezlaktozov\w*)"
_AND: Final = r"(?:\s*(?:,|&)\s*|\s+(?:a|i)\s+)"
# One product free of both: „bez lepku a laktózy“, „bezlepkový i bezlaktózový“.
_BOTH: Final = re.compile(
    rf"\b{_G}{_AND}(?:{_L}|laktozy)\b|\b{_L}{_AND}(?:{_G}|lepku)\b"
    r"|\bgluten\s*(?:a|and|&|,)\s*lactose[\s-]*free\b"
    r"|\blactose\s*(?:a|and|&|,)\s*gluten[\s-]*free\b"
)
_GLUTEN: Final = re.compile(r"\bbez\s+lepku\b|\bbezlepkov\w*|\bgluten[\s-]*free\b")
_LACTOSE: Final = re.compile(r"\bbez\s+laktozy\b|\bbezlaktozov\w*|\blactose[\s-]*free\b")
# Said to be NOT free, or not guaranteed.
_NOT: Final = re.compile(
    r"\b(?:ne|nikoli\w*|zaruk\w*|muze|mohou|stop(?:y|ove|ach)"
    r"|ne(?:ni|jsou|jde|lze|musi|vhodn|urcen|zaruc|garant|certifik|deklar|oznac|doporuc)\w*)\b"
)
# Only some variants may be free. ``§`` stands for a diet phrase („klasický/bezlepkový“).
_PARTIAL: Final = re.compile(
    r"\b(?:i|nebo|anebo|ci|take|taky|tez|rovnez|jen|jenom|pouze|nekter\w*|vybran\w*|varian\w*"
    r"|klasick\w*|bezn\w*|normaln\w*|standardn\w*"
    r"|krome|mimo|vyjma|cast|casti|castecn\w*|temer|skoro|drive|puvodn\w*|dle|podle)\b"
    r"|[/+]\s*§|§\s*[/+]"
)
# A detail states a diet only as an item of its own: „bezlepkové, různé druhy; 65 g“.
_ITEM_END: Final = re.compile(r"[,;:|·•()\[\]\n]|\.(?=\s|$)|\s[-–—]\s")
_LEFTOVER: Final = re.compile(r"\b(?:lep(?:ek|ku|kem)|laktoz\w*|gluten|lactose)\b")
# Where it is sold, not what it is: „jen hypermarket“, „pouze ve vybraných prodejnách“.
_STORES: Final = re.compile(
    r"\b(?:(?:jen|pouze)\s+)?(?:ve?\s+)?vybranych\s+(?:prodejnach|obchodech)\b"
    r"|\b(?:jen|pouze)\s+(?:v\s+)?(?:hyper|super)market\w*"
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


def _marked(text: str) -> str:
    """Folded text with every diet phrase replaced by ``§``."""
    return _LACTOSE.sub("§", _GLUTEN.sub("§", _BOTH.sub("§", text)))


def _rest(name: str | None, detail: str | None) -> str:
    """What the doubt words are looked up in: marked name and detail without store notes."""
    return " | ".join(_STORES.sub(" ", _marked(fold(t or ""))) for t in (name, detail))


def is_negated(name: str | None, detail: str | None = None) -> bool:
    """Whether the wording says the product is NOT (surely) free: no symbol, no note."""
    rest = _rest(name, detail)
    return "§" in rest and bool(_NOT.search(rest))


def is_mixed(name: str | None, detail: str | None = None) -> bool:
    """Whether the wording says only some variants are free: no symbol, only a note."""
    rest = _rest(name, detail)
    return "§" in rest and not _NOT.search(rest) and bool(_PARTIAL.search(rest))


def _blocked(name: str | None, detail: str | None = None) -> bool:
    rest = _rest(name, detail)
    return is_pet_food(name, detail) or any(
        pattern.search(rest) for pattern in (_NOT, _PARTIAL, _LEFTOVER)
    )


def _named(text: str) -> set[str]:
    """Diets a folded text names, in any context."""
    both = bool(_BOTH.search(text))
    found = {GLUTEN_FREE} if both or _GLUTEN.search(text) else set()
    return found | ({LACTOSE_FREE} if both or _LACTOSE.search(text) else set())


def _own_items(detail: str) -> set[str]:
    """Diets a folded detail states as an item of its own, nothing but a size beside it."""
    found: set[str] = set()
    # „bez lepku, laktózy“ is one phrase: its comma must not split it.
    joined = _BOTH.sub(" bez lepku ; bez laktozy ", detail)
    for item in _ITEM_END.split(sizes.without_size(joined)):
        if _marked(item).strip() == "§":
            found |= _named(item)
    return found


def from_wording(name: str | None, detail: str | None = None) -> set[str]:
    """Diet labels stated explicitly in the text; nothing is inferred from ingredients."""
    if _blocked(name, detail):
        return set()
    return _named(fold(name or "")) | _own_items(fold(detail or ""))


def labels(imported: Iterable[str] | None, name: str | None, detail: str | None) -> list[str]:
    """Union of the imported labels and the wording, in the fixed order of ``DIETS``.

    Pet food and any doubt word get none, whatever the import says. A diet the text names
    counts only as the wording states it: the import read the same text.
    """
    if _blocked(name, detail):
        return []
    said = from_wording(name, detail)
    unclear = (_named(fold(name or "")) | _named(fold(detail or ""))) - said
    found = said | ({d for d in imported or () if d in DIETS} - unclear)
    return [d for d in DIETS if d in found]


def without_wording(folded: str) -> str:
    """Folded text without the diet phrases („bez lepku“, „bezlaktózový“, „gluten free“)."""
    return _marked(folded).replace("§", " ")


TEXT: Final = {GLUTEN_FREE: "bez lepku", LACTOSE_FREE: "bez laktózy"}
_SUFFIX: Final = re.compile(r"\s*\((?:bez (?:lepku|laktozy))(?:, bez (?:lepku|laktozy))?\)\s*$")


def item_text(summary: str, diet: Iterable[str]) -> str:
    """List item text that keeps the offer's labels: „Těstoviny (bez lepku)“.

    Only labels the text does not already say are appended (the label may come from the
    detail or the import). The list then shows the symbol again from the wording.
    """
    wanted = [d for d in DIETS if d in set(diet)]
    missing = [d for d in wanted if d not in from_wording(summary)]
    if not missing or _blocked(summary):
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
    if list(diet) or is_pet_food(name, detail) or is_negated(name, detail):
        return None
    if is_mixed(name, detail):
        return MIXED
    return K_FREE if _K_FREE.search(fold(f"{name or ''} {detail or ''}")) else None
