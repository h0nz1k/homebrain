"""Diet labels of an offer: „bez lepku“ / „bez laktózy“ only where it is written (#291).

Why: a household member avoids gluten or lactose and wants to see such offers at a glance.
The label is the union of what the leaflet import states (``diet``) and explicit wording in
the product name and detail („bez lepku“, „bezlaktózový“, „gluten free“, „bez lepku a
laktózy“ …).

Where it ends: composition is never inferred. „se sníženým obsahem laktózy“, „bez cukru“ or a
brand line (``K-Free``) give no label; the K-Free line only gets the note ``k_free`` („ověř na
obalu“). A mixed offer („klasické i bezlepkové“, „bezlepkový nebo běžný“, „vybrané druhy
bez lepku“, „také v bezlepkové variantě“) gets no label either, even when the import sends
``diet``: only the note ``mixed`` („jen některé druhy, ověř na obalu“). A negation („není bez
lepku“, „nevhodné pro bezlepkovou dietu“) gets neither a label nor a note. Pet food never
gets a label (a dog food „bez lepku“ is not food for the household). A missing label means
„not labelled“, never „unsuitable“. Pure functions, no HA imports.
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
_G: Final = r"(?:bez\s+lepku|bezlepkov\w*)"
_L: Final = r"(?:bez\s+laktozy|bezlaktozov\w*)"
_AND: Final = r"(?:\s*(?:,|&)\s*|\s+(?:a|i)\s+)"
_OR: Final = r"(?:\s*(?:,|&|/|\+)\s*|\s+(?:a|i|nebo|ci)\s+)"
# One product free of both: „bez lepku a laktózy“, „bezlepkový i bezlaktózový“.
_BOTH: Final = re.compile(
    rf"\b{_G}{_AND}(?:{_L}|laktozy)\b|\b{_L}{_AND}(?:{_G}|lepku)\b"
    r"|\bgluten\s*(?:a|and|&|,)\s*lactose[\s-]*free\b"
    r"|\blactose\s*(?:a|and|&|,)\s*gluten[\s-]*free\b"
)
_GLUTEN: Final = re.compile(r"\bbez\s+lepku\b|\bbezlepkov\w*|\bgluten[\s-]*free\b")
_LACTOSE: Final = re.compile(r"\bbez\s+laktozy\b|\bbezlaktozov\w*|\blactose[\s-]*free\b")
_FREE: Final = rf"(?:{_G}|{_L})"
_PLAIN: Final = r"(?:klasick|bezn|normaln|standardn|tradicn)\w*"
_SOME: Final = r"(?:nektere|nekter[aey]|vybran\w*)"
# Between the words of a partial phrase: spaces, or a comma / bracket / dash with spaces.
_SEP: Final = r"(?:\s*[,;:(\-–]\s*|\s+)"
# Only some variants are free: „klasické i bezlepkové“, „bezlepkový nebo běžný“,
# „klasický/bezlepkový“, „i bez laktózy“, „s laktózou i bez laktózy“, „v nabídce také bez
# lepku“, „také v bezlepkové variantě“, „některé / vybrané druhy (jsou) bez lepku“, „bez lepku
# jen vybrané druhy“ (also „bez lepku, jen vybrané druhy“, „bez lepku (vybrané druhy)“),
# „klasické + bezlepkové“ (checked after the one-product wording „bez lepku a/i laktózy“
# became a plain „bez lepku“).
_MIXED: Final = re.compile(
    rf"\b(?:i|nebo|ci|take|tez|rovnez)\s+(?:(?:v|ve|jako)\s+)?{_FREE}"
    rf"|\b{_FREE}{_OR}{_PLAIN}\b|\b{_PLAIN}{_OR}{_FREE}"
    rf"|\b{_SOME}\s+(?:(?:druh|variant|prichut|typ)\w*{_SEP})?(?:(?:je|jsou)\s+)?{_FREE}"
    rf"|\b{_FREE}{_SEP}(?:(?:jen|pouze|jsou)\s+)?{_SOME}"
    r"|\b(?:s|se)\s+(?:lepkem|laktozou)\b"
)
# Said to be NOT free: „není (zcela) bez lepku“, „není bezlepkový“, „není vhodné pro bezlepkovou
# dietu“, „nevhodný pro osoby s bezlaktózovou dietou“, „nevhodné při bezlepkové dietě“, „není
# určeno pro bezlepkovou dietu“, „není garantováno bez lepku“, „nelze označit jako bez lepku“.
# Up to three words („pro osoby s“, „v rámci“, „označit jako“) may stand before the diet.
_NOT: Final = re.compile(
    rf"\b(?:neni|nejsou|nejde\s+o)\s+(?:(?:zcela|uplne|nutne|vzdy)\s+)?{_FREE}"
    r"|\b(?:(?:neni|nejsou)\s+(?:vhodn|urcen|garantovan|zarucen|oznacen|doporucen)|nevhodn"
    rf"|nelze\b)\w*(?:\s+\w+){{0,3}}?\s+{_FREE}"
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


def _apart(texts: tuple[str | None, ...]) -> str:
    """Folded texts joined by `` | ``: a phrase never runs from the name into the detail.

    „Sýr bez laktózy“ + „vybrané druhy“ (the flavours on offer) is not „bez laktózy vybrané
    druhy“.
    """
    return " | ".join(fold(t) for t in texts if t)


def is_negated(*texts: str | None) -> bool:
    """Whether the wording says the product is NOT free (then no symbol and no note)."""
    return bool(_NOT.search(_apart(texts)))


def is_mixed(*texts: str | None) -> bool:
    """Whether the wording says only some variants are free (then no symbol, only a note)."""
    folded = _apart(texts)
    if _NOT.search(folded):
        return False
    return bool(_MIXED.search(_BOTH.sub(" bez lepku ", folded)))


def _blocked(*texts: str | None) -> bool:
    return is_pet_food(*texts) or is_negated(*texts) or is_mixed(*texts)


def from_wording(*texts: str | None) -> set[str]:
    """Diet labels stated explicitly in the text; nothing is inferred from ingredients."""
    folded = fold(" ".join(t for t in texts if t))
    if not folded or _blocked(*texts):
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

    Pet food, mixed and negated wording get none, whatever the import says.
    """
    if _blocked(name, detail):
        return []
    found = {d for d in imported or () if d in DIETS} | from_wording(name, detail)
    return [d for d in DIETS if d in found]


def without_wording(folded: str) -> str:
    """Folded text without the diet phrases („bez lepku“, „bezlaktózový“, „gluten free“)."""
    return _LACTOSE.sub(" ", _GLUTEN.sub(" ", _BOTH.sub(" ", folded)))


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
