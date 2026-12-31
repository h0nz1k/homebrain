"""Diet labels of an offer: „bez lepku“ / „bez laktózy“ only where it is written (#291).

Why: a household member avoids gluten or lactose and wants to see such offers at a glance.
The label is the union of what the leaflet import states (``diet``) and explicit wording in
the product name and detail („bez lepku“, „bezlaktózový“, „gluten free“, „bez lepku a
laktózy“ …).

Where it ends: a wrong symbol is worse than none, so the rule is closed: the symbol needs
wording known to be safe, anything else drops it and some truly free products lose it too.
- Name: one product, so no list or conjunction („pšeničný a bezlepkový“, comma, slash), no
  abbreviation („vč.“), no doubt word and only a plain form („bezlepkových“ is not one).
- Detail: when only the detail names the diet, everything beside it must be on the short list
  ``_NEUTRAL`` (size, price, „různé druhy“, the store). Any other word may be another variant
  („vaječné, bezlepkové“).
- Doubt words (``_NOT``, ``_PARTIAL``, ``_GRAIN``) anywhere drop the symbol in both.
A named diet without the symbol gets the note ``mixed`` („možná jen některé druhy, ověř na
obalu“), a negation gets nothing. Composition is never inferred, the K-Free line only gets the
note ``k_free``, pet food never gets a label.
A missing label means „not labelled“, never „unsuitable“. Pure functions, no HA imports.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from functools import lru_cache
from typing import Final

from . import sizes
from .matching import TEXT_CACHE, fold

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
    r"|nejen\w*|krome|mimo|vyjma|vyjim\w*|cast|casti|castecn\w*|temer|skoro|drive|puvodn\w*|dle|podle"
    r"|vcetne|napriklad|popripade|pripadne|respektive|eventualne|navic|dale|plus|zejmena|hlavne"
    r"|jin[eyai]|jinych|ostatni\w*|dalsi\w*|sortiment\w*|vyber\w*|nabid\w*"
    r"|vc|napr|popr|prip|resp|event|ev|mj|aj|apod|atd|vybr|klas|nekt|dal|bezn|norm|std)\b"
    r"|[/+]\s*§|§\s*[/+]"
)
# Gluten grain or „lepkový“ named beside the diet: most likely another variant.
_GRAIN: Final = re.compile(r"\b(?:lepkov|psenic|psenicn|zitn|spald|semolin|jecmen|jecn)\w*")
# The name is one product. Closed: any sign that is not listed here (comma, slash, bracket,
# bullet, line break …), a loose or touching dash, a conjunction or an abbreviation is a list.
_NAME_LIST: Final = re.compile(
    r"[^\w\s§%.'’!®™×-]|(?<!\w)-|-(?!\w)|\b(?:a|i|vs)\b|\b(?!dr\.)[a-z]{1,6}\."
)
# „bez laktózy Pragolaktos - 1,5% polotučné“: a dash before a number after the diet.
_NAME_FIGURE: Final = re.compile(r"(§.*?)\s[-–—]\s(?=\d)")
# Said of an ingredient, a side or a purpose: „s bezlepkovou omáčkou“, „v kornoutu bez lepku“.
_NAME_PART: Final = re.compile(
    r"(?<![\w'’-])(?:s|se|v|ve|na|k|ke|ku|do|od|z|ze|pro|pri|po|u|o|za|pod|nad|proti|mezi|pred"
    r"|vedle|misto)(?![\w'’-]).*§"
)
# Uses of the product itself, which may stand before the diet.
_NAME_USE: Final = re.compile(
    r"\b(?:(?:na|ke?)\s+(?:vareni|slehani|peceni|smazeni|grilovani)|do\s+kavy|ve\s+spreji)\b"
    r"|^smes\s+na\s+\w+(?:\s+\w+)?(?=\s+§)"
)
_SUITABLE: Final = re.compile(
    r"\bvhodn\w*\s+(?:pro|pri)\s+(bez(?:lepkov|laktozov))(?:ou|e)\s+diet[ue]\b"
)
_DECIMAL: Final = re.compile(r"\d+[.,]\d+")
# „bezlepkových“, „bezlaktózovým“: said of something else than the product itself.
_OBLIQUE: Final = re.compile(r"\bbez(?:lepkov|laktozov)(?!(?:y|a|e|i)\b)\w*")
# A colon or a bracket is no item end: „různé druhy: bezlepkové“ may be a list.
_ITEM_END: Final = re.compile(r"[,;|·•\n]|\.(?=\s|$)|\s[-–—]\s")
_PRICE: Final = re.compile(
    r"(?:\b(?:bez\s+karty|s\s+kartou|cena(?:\s+za)?)\s*)?=?\s*\d+(?:[.,]\d+)?\s*kc\b"
)
# All that may stand beside a diet named only in the detail.
_NEUTRAL: Final = re.compile(
    r"(?:(?:ruzne|\d+)\s+(?:druh[yu]|prichut[ei]|prichuti)|baleno|balen[eyai]|chlazen[eyai]"
    r"|mrazen[eyai]|do\s+vyprodani\s+zasob)?"
)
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


@lru_cache(maxsize=TEXT_CACHE)
def is_pet_food(*texts: str | None) -> bool:
    """Whether the printed text names pet food (then it never carries a diet label)."""
    return bool(_PET.search(fold(" ".join(t for t in texts if t))))


def _marked(text: str) -> str:
    """Folded text with every diet phrase replaced by ``§``."""
    return _LACTOSE.sub("§", _GLUTEN.sub("§", _BOTH.sub("§", text)))


@lru_cache(maxsize=TEXT_CACHE)
def _rest(name: str | None, detail: str | None) -> str:
    """What the doubt words are looked up in: marked name and detail without store notes."""
    return " | ".join(_STORES.sub(" ", _marked(fold(t or ""))) for t in (name, detail))


@lru_cache(maxsize=TEXT_CACHE)
def is_negated(name: str | None, detail: str | None = None) -> bool:
    """Whether the wording says the product is NOT (surely) free: no symbol, no note."""
    rest = _rest(name, detail)
    return "§" in rest and bool(_NOT.search(rest))


@lru_cache(maxsize=TEXT_CACHE)
def is_mixed(name: str | None, detail: str | None = None) -> bool:
    """Whether a diet is named without being certain for the whole offer: only a note."""
    if is_pet_food(name, detail) or is_negated(name, detail):
        return False
    return bool(_all_named(name, detail) - from_wording(name, detail))


@lru_cache(maxsize=TEXT_CACHE)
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


def _all_named(name: str | None, detail: str | None) -> set[str]:
    return _named(fold(name or "")) | _named(fold(detail or ""))


def _fold_lines(text: str | None) -> str:
    """Folded text that keeps a line break as ``|`` (``fold`` would hide it)."""
    return fold(re.sub(r"\s*[\r\n]+\s*", " | ", (text or "").strip()))


def _name_states(name: str) -> set[str]:
    """Diets a folded name states of the one product it names."""
    name = _SUITABLE.sub(r"\1y", name)
    rest = _NAME_FIGURE.sub(r"\1 ", _DECIMAL.sub("0", _marked(name)), count=1)
    if _OBLIQUE.search(name) or _NAME_LIST.search(rest):
        return set()
    if _NAME_PART.search(_NAME_USE.sub(" ", rest)):
        return set()
    return _named(name)


def _detail_states(detail: str) -> set[str]:
    """Diets a folded detail states of the whole offer: nothing unknown beside them."""
    if _OBLIQUE.search(detail) or sizes.is_ambiguous(detail):
        return set()
    # „bez lepku, laktózy“ is one phrase: its comma must not split it.
    joined = _BOTH.sub(" bez lepku ; bez laktozy ", _STORES.sub(" ", detail))
    items = [i.strip() for i in _ITEM_END.split(sizes.without_size(_PRICE.sub(" ", joined)))]
    if not all(_marked(item) == "§" or _NEUTRAL.fullmatch(item) for item in items):
        return set()
    return _named(joined)


def from_wording(name: str | None, detail: str | None = None) -> set[str]:
    """Diet labels stated explicitly in the text; nothing is inferred from ingredients."""
    return set(_from_wording(name, detail))


@lru_cache(maxsize=TEXT_CACHE)
def _from_wording(name: str | None, detail: str | None) -> frozenset[str]:
    if _blocked(name, detail):
        return frozenset()
    title, more = _fold_lines(name), _fold_lines(detail)
    by_name, by_detail = _name_states(title), _detail_states(more)
    # The name says what the product is: a detail cannot make an uncertain name certain.
    found = by_name | (by_detail - _named(title))
    if _GRAIN.search(_rest(name, detail)):
        found.discard(GLUTEN_FREE)
    return frozenset(found)


def labels(imported: Iterable[str] | None, name: str | None, detail: str | None) -> list[str]:
    """Union of the imported labels and the wording, in the fixed order of ``DIETS``.

    Pet food and any doubt word get none, whatever the import says. When the text names a diet
    without certainty the import counts for nothing: it read the same text. A gluten grain in
    the text also overrules an imported „bez lepku“.
    """
    if _blocked(name, detail):
        return []
    said = from_wording(name, detail)
    unclear = _all_named(name, detail) - said
    found = said if unclear else said | {d for d in imported or () if d in DIETS}
    if _GRAIN.search(_rest(name, detail)):
        found = found - {GLUTEN_FREE}
    return [d for d in DIETS if d in found]


def without_wording(folded: str) -> str:
    """Folded text without the diet phrases („bez lepku“, „bezlaktózový“, „gluten free“)."""
    return _marked(folded).replace("§", " ")


TEXT: Final = {GLUTEN_FREE: "bez lepku", LACTOSE_FREE: "bez laktózy"}
_SUFFIX: Final = re.compile(r"\s*\((?:bez (?:lepku|laktozy))(?:, bez (?:lepku|laktozy))?\)\s*$")


def item_text(summary: str, diet: Iterable[str]) -> str:
    """List item text that keeps the offer's labels: „Těstoviny (bez lepku)“.

    Only labels the text does not already say are appended (the label may come from the
    detail or the import). The list then shows the symbol again (``item_labels``).
    """
    wanted = [d for d in DIETS if d in set(diet)]
    # An offer name may itself end like our suffix. With the labels it is written anew; without
    # them the brackets go, so the list does not read them as a confirmed label.
    if suffix := _SUFFIX.search(fold(summary)):
        stem, said = re.sub(r"\s*\([^()]*\)\s*$", "", summary), _named(suffix[0])
        if said <= set(wanted):
            summary = stem
        else:
            summary = f"{stem}, {', '.join(TEXT[d] for d in DIETS if d in said)}"
    missing = [d for d in wanted if d not in from_wording(summary)]
    if not missing or _blocked(summary):
        return summary
    return f"{summary} ({', '.join(TEXT[d] for d in missing)})"


def item_labels(summary: str | None) -> list[str]:
    """Labels of a list item: the suffix of ``item_text`` counts whatever the name looks like."""
    folded = fold(summary or "")
    suffix = _SUFFIX.search(folded)
    stem = folded[: suffix.start()] if suffix else folded
    if not suffix or _blocked(stem):
        return labels(None, summary, None)
    said = from_wording(stem)
    found = said | (_named(suffix[0]) - (_named(stem) - said))
    if _GRAIN.search(_marked(stem)):
        found.discard(GLUTEN_FREE)
    return [d for d in DIETS if d in found]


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
