"""Generic Czech grocery groups for the „Obvyklé“ list (#292).

Why: receipts print many names for the same thing (``Rohlík tukový``, ``Houska``). Counting
those names together is most of the gain of a most-frequent list over the old interval rule.

Where it ends: folded receipt names only, first matching row wins. A miss leaves the product
ungrouped. The table never infers composition, never labels ``bezl.``, and never overrides an
owner's own name or a merge. Returnable bottles, crates, deposits and carrier bags are not
groups – ``frequent`` drops them before this table is asked.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final

from .matching import fold

# Explicit wording only. ``bezl.`` is ambiguous and never counts as a diet phrase.
_LACTOSE: Final = re.compile(r"\bbez\s+laktozy\b|\bbezlaktozov\w*|\blactose[\s-]*free\b")
_GLUTEN: Final = re.compile(r"\bbez\s+lepku\b|\bbezlepkov\w*|\bgluten[\s-]*free\b")
_BEZL: Final = re.compile(r"\bbezl\.")

# Deposits and carrier bags: never listed as usual goods.
_SKIP: Final = re.compile(
    r"\b(?:"
    r"zaloh\w*"
    r"|vratn\w*(?:\s+\w+){0,2}\s+(?:lahev|lahve|lahvi|obal\w*|prepravk\w*|sklenic\w*)"
    r"|prepravk\w*"
    r"|nosn\w*\s+task\w*|nakupn\w*\s+task\w*|igelit\w*"
    r"|taska|tasky|tasku"
    r")\b"
)


@dataclass(frozen=True, slots=True)
class Group:
    """One generic grocery: folded include / exclude patterns and the Czech display name."""

    key: str
    name: str
    include: re.Pattern[str]
    exclude: re.Pattern[str] | None = None


def _g(key: str, name: str, include: str, exclude: str | None = None) -> Group:
    return Group(
        key,
        name,
        re.compile(include),
        re.compile(exclude) if exclude else None,
    )


# First match wins: narrower names (ledový čaj, plátkový sýr) stand before broader ones.
GROUPS: Final[tuple[Group, ...]] = (
    _g("rohliky", "Rohlíky", r"\b(?:rohlik|housk)"),
    _g(
        "jogurt",
        "Jogurt",
        r"\bjogurt",
        r"\b(?:banan|susenk|musli|napoj)",
    ),
    _g("mineralka", "Minerálka", r"\b(?:mineral|mineralk)"),
    _g("ledovy_caj", "Ledový čaj", r"\bledov\w*\s+caj|\bicetea|\bice\s*tea"),
    _g("cottage", "Cottage", r"\bcottage"),
    _g(
        "maslo",
        "Máslo",
        r"\bmasl[oa]\b",
        r"\b(?:popcorn|arasid|burak|bursk|susenk|keks|peciv|telov|kakaov)",
    ),
    _g(
        "mleko",
        "Mléko",
        # ``ml.`` after a number is a volume (``Šampon 400 ml.``), not the milk abbreviation.
        r"\b(?:mleko|mleka|mlekem)\b|(?<![0-9] )ml\.",
        r"\b(?:kondenz|susen|kokos|rostlin|mandl|ryzov|ovesn|sojov|telov|opalov|sampon)",
    ),
    _g(
        "smetana",
        "Smetana",
        r"\bsmetan(?:a|y|e|u|ou)?\b",
        r"\b(?:zmrzlin|nanuk|jogurt|syr)",
    ),
    _g(
        "banany",
        "Banány",
        r"\bbanan",
        r"\b(?:chips|susen|tycink|jogurt|snack|musli|keks|platky|napoj|mleko|smoothie|cokolad)",
    ),
    _g(
        "jablka",
        "Jablka",
        r"\bjabl(?:k|ec)",
        r"\b(?:dzus|stava|ocet|susen|pyre|napoj|most|zavin)",
    ),
    _g(
        "okurky",
        "Okurky",
        r"\bokurk",
        r"\b(?:naklad|steril|kvasen|salatov)",
    ),
    _g("paprika", "Paprika", r"\bpaprik(?:a|y|u|ou)?\b", r"\b(?:koreni|mlet|susen|chips)"),
    _g("slanina", "Slanina", r"\bslanin(?:a|y|e|u|ou)?\b", r"\b(?:chips|syr)"),
    _g("sunka", "Šunka", r"\bsunk(?:a|y|e|u|ou)?\b", r"\b(?:chlebick|pizza)"),
    _g("platkovy_syr", "Plátkový sýr", r"\bplatk\w*\s+syr|\bsyr\w*\s+platk"),
    _g(
        "kureci_maso",
        "Kuřecí maso",
        r"\bkurec|\bkur\.",
        r"\b(?:vejce|vajec|vyvar|polevk|bujon|konzerv|pastik|krmiv)",
    ),
    _g("chleb", "Chléb", r"\bchleb", r"\b(?:strouhank|kroket|mouk|chlebic)"),
    _g("toaletni_papir", "Toaletní papír", r"\btoaletn\w*\s+papir|\btp\b"),
    _g("kapesniky", "Kapesníky", r"\bkapesnik"),
    _g(
        "kava",
        "Káva",
        r"\bkav(?:a|y|e|u|ou)?\b",
        r"\b(?:kavovar|filtr\s+do|kapsle\s+prazdn)",
    ),
    _g("cukr", "Cukr", r"\bcukr(?:u|em)?\b", r"\b(?:bez\s+cukru|cukrovink|cukrar|cukrovi)"),
    _g(
        "vejce",
        "Vejce",
        r"\b(?:vejce|vajec|vajick)",
        r"\b(?:cokolad|coko|kinder|prekvapen|liker|testovin)",
    ),
    _g(
        "rajcata",
        "Rajčata",
        r"\brajc",
        r"\b(?:protlak|pyre|passat|kecup|stava|omack|dzus|susen)",
    ),
    _g(
        "cesnek",
        "Česnek",
        r"\bcesnek",
        r"\b(?:omack|dressing|\bdip\b|pasta|susen\w*\s+koreni|baget)",
    ),
    _g(
        "papirove_uterky",
        "Papírové utěrky",
        r"\b(?:papirov\w*\s+)?uter(?:k|ky)|\bkuchynsk\w*\s+uter",
        r"\b(?:hadr|vlhcen|ubrous|cistici|myci|mikrovlakn)",
    ),
    _g(
        "olej",
        "Olej",
        r"\bolej(?:e|em|i|u)?\b",
        r"\b(?:svick|kahan|lamp|tunak|sardink|olejovk|v\s+oleji)",
    ),
)


def skipped(name: str | None) -> bool:
    """Whether the receipt name is a deposit, crate, returnable bottle or carrier bag."""
    return bool(_SKIP.search(fold(name)))


def group_for(name: str | None) -> Group | None:
    """First table row whose include matches the folded name and whose exclude does not."""
    folded = fold(name)
    if not folded or skipped(name):
        return None
    for group in GROUPS:
        if group.include.search(folded) and not (group.exclude and group.exclude.search(folded)):
            return group
    return None


def diet_suffix(line_names: list[str]) -> str:
    """`` bez laktózy`` / `` bez lepku`` only when every purchase states it; else ``\"\"``.

    Mixed wording, a missing phrase, or the abbreviation ``bezl.`` yield no suffix.
    Composition is never inferred.
    """
    if not line_names:
        return ""
    folded = [fold(name) for name in line_names]
    if any(_BEZL.search(text) for text in folded):
        return ""
    lactose = all(_LACTOSE.search(text) for text in folded)
    gluten = all(_GLUTEN.search(text) for text in folded)
    parts = []
    if gluten:
        parts.append("bez lepku")
    if lactose:
        parts.append("bez laktózy")
    return f" {' a '.join(parts)}" if parts else ""
