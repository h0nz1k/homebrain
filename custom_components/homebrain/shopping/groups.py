"""Generic Czech grocery groups for the „Obvyklé“ list (#292).

Why: receipts print many names for the same thing (``Rohlík tukový``, ``Houska``). Counting
those names together is most of the gain of a most-frequent list over the old interval rule.

Where it ends: folded receipt names only, first matching row wins. A miss leaves the product
ungrouped. The table never infers composition, never labels ``bezl.``, and never overrides an
owner's own name or a merge. Returnable bottles, crates, deposits and carrier bags are not
groups – ``frequent`` drops them before this table is asked. ``ml.`` is milk only as a whole
word followed by a milk adjective, never as a volume after a number.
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

# Stem end: a glued size (``mleko1,5%``, ``sunka100g``) still counts; a following letter does not.
_END: Final = r"(?![a-z])"

# ``ml.`` is the milk abbreviation only as a whole word, not a volume, and only before a milk
# adjective (``Ml. polotučné``). ``400 ml.``, ``400ml.`` and ``Koření ml.`` stay unmatched.
_ML_MILK: Final = (
    r"(?<![0-9])(?<![0-9] )\bml\.\s*"
    r"(?:polotucn|plnotucn|odtucnen|cerstv|trvanliv)"
)

# Deposits and carrier bags: never listed as usual goods. A line that starts with ``lahev``
# is a bottle deposit even without the word ``zaloha``.
_SKIP: Final = re.compile(
    r"(?:^lahev\b)|(?:\b(?:"
    r"zaloh\w*"
    r"|vratn\w*(?:\s+\w+){0,2}\s+(?:lahev|lahve|lahvi|obal\w*|prepravk\w*|sklenic\w*)"
    r"|prepravk\w*"
    r"|nosn\w*\s+task\w*|nakupn\w*\s+task\w*|igelit\w*"
    r"|taska|tasky|tasku"
    r")\b)"
)

# Folded whole-text forms that name a group on the shopping list (``10 rohlíků``, ``houska``).
# Substrings and longer product names are not listed here.
LIST_FORMS: Final[dict[str, frozenset[str]]] = {
    "rohliky": frozenset({"rohliky", "rohlik", "rohliku", "houska", "housky", "housek", "housku"}),
    "banany": frozenset({"banany", "banan", "bananu"}),
    "jablka": frozenset({"jablka", "jablko", "jablek"}),
    "okurky": frozenset({"okurky", "okurka", "okurek"}),
    "rajcata": frozenset({"rajcata", "rajce", "rajcat"}),
    "vejce": frozenset({"vejce", "vajicka", "vajicek", "vajicko"}),
}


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


# First match wins: narrower names (ledový čaj, tavený sýr, nanuky) stand before broader ones.
GROUPS: Final[tuple[Group, ...]] = (
    _g(
        "rohliky",
        "Rohlíky",
        rf"\brohlik|\bhousk(?:a|y|u|ou|am|ach|ami)?{_END}|\bhousk\.",
        r"\bknedlik",
    ),
    _g("nanuky", "Nanuky", r"\bnanuk(?!ovac)", r"dort|polev|forma"),
    _g(
        "jogurt",
        "Jogurt",
        r"\bjogurt",
        r"\b(?:banan|susenk|musli|napoj|nanuk)",
    ),
    _g(
        "mineralka",
        "Minerálka",
        rf"\b(?:mineral|mineralk)|"
        rf"(?:\b(?:mgn|bilinsk\w*|korunn\w*|mattoni|magnesia|gemerk\w*|rajec){_END})",
        r"\b(?:make-?up|tablet|hnojiv|zubni|koreni|sirup|sklenic)|(?<![a-z])tbl",
    ),
    _g("ledovy_caj", "Ledový čaj", r"\bledov\w*\s+caj|\bicetea|\bice\s*tea"),
    _g("cottage", "Cottage", r"\bcottage"),
    _g(
        "taveny_syr",
        "Tavený sýr",
        rf"\btaven\w*\s+syr|\btav\.\s*syr|\bsmetanito{_END}",
    ),
    _g(
        "maslo",
        "Máslo",
        rf"\bmasl[oa]{_END}",
        r"\b(?:popcorn|arasid|burak|bursk|susenk|keks|peciv|telov|kakaov)",
    ),
    _g(
        "mleko",
        "Mléko",
        rf"\b(?:mleko|mleka|mlekem){_END}|{_ML_MILK}",
        r"\b(?:kondenz|susen|kokos|rostlin|mandl|ryzov|ovesn|sojov|telov|opalov|sampon)",
    ),
    _g("actimel", "Actimel", rf"\bactimel{_END}"),
    _g(
        "mlecny_dezert",
        "Mléčný dezert",
        rf"\b(?:termix|pribinacek|lipanek|tvarohacek){_END}",
        # Sliced cheese and chocolate bars sold under the same brands.
        r"\b(?:platk|pl\.|tyc)",
    ),
    _g(
        "smetana",
        "Smetana",
        rf"\bsmetan(?:a|y|e|u|ou)?{_END}",
        r"\b(?:zmrzlin|nanuk|jogurt|syr)",
    ),
    _g(
        "banany",
        "Banány",
        r"\bbanan",
        r"\b(?:chips|susen|tycink|jogurt|snack|musli|keks|platky|napoj|mleko|"
        r"smoothie|cokolad|kapsick|pudink|jablk)",
    ),
    _g(
        "jablka",
        "Jablka",
        r"\bjabl(?:k|ec)",
        r"\b(?:dzus|stava|ocet|susen|pyre|napoj|most|zavin|kren|banan|platk)",
    ),
    _g(
        "okurky",
        "Okurky",
        r"\bokurk",
        r"\b(?:naklad|steril|kvasen|salatov)",
    ),
    # Paprika and bacon are also flavours of snacks, cheese and meat; 10–99 g is the spice.
    _g(
        "paprika",
        "Paprika",
        rf"\bpaprik(?:a|y|u|ou)?{_END}",
        r"\b(?:koreni|mlet|susen|chip|krouzk|tyc|arasid|pringles|syr|klob|krk|prichut)"
        r"|\bsladka\s+\d{2}\s*g\b",
    ),
    _g(
        "slanina",
        "Slanina",
        rf"\bslanin(?:a|y|e|u|ou)?{_END}",
        r"\b(?:chip|syr|cras+h|krouzk|tyc|arasid|prichut)",
    ),
    _g(
        "platkovy_syr",
        "Plátkový sýr",
        r"\bplatk\w*\s+syr|\bsyr\w*\s+platk|\bpl\.\s*syr|\bplatky\s+(?:eidam|gouda|emental|syr)",
        r"\b(?:jabl|banan|sunk|slanin)",
    ),
    _g("sunka", "Šunka", rf"\bsunk(?:a|y|e|u|ou)?{_END}", r"\b(?:chlebick|pizza|syr)"),
    _g(
        "kureci_maso",
        "Kuřecí maso",
        r"\bkurec|\bkur\.",
        r"\b(?:vejce|vajec|vyvar|polevk|bujon|konzerv|pastik|krmiv|park)",
    ),
    _g("chleb", "Chléb", r"\bchleb", r"\b(?:strouhank|kroket|mouk|chlebic|ryzov)"),
    _g("toaletni_papir", "Toaletní papír", rf"\btoaletn\w*\s+papir|\btp{_END}"),
    _g("kapesniky", "Kapesníky", r"\bkapesnik"),
    _g(
        "kava",
        "Káva",
        rf"\bkav(?:a|y|e|u|ou)?{_END}",
        r"\b(?:kavovar|filtr\s+do|kapsle\s+prazdn|dezert)",
    ),
    _g("cukr", "Cukr", rf"\bcukr(?:u|em)?{_END}", r"\b(?:bez\s+cukru|cukrovink|cukrar|cukrovi)"),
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
        r"\b(?:protlak|pyre|passat|kecup|stava|omack|dzus|susen|\bpr\.)",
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
        rf"\bolej(?:e|em|i|u)?{_END}",
        r"\b(?:svick|kahan|lamp|tunak|sardink|olejovk|v\s+oleji)",
    ),
    _g(
        "pivo",
        "Pivo",
        rf"\b(?:pivo|lezak|radegast|gambrinus){_END}",
        r"\b(?:syr|sunk|klobas)",
    ),
    _g("vino", "Víno", rf"\b(?:vino|cabernet){_END}", r"\b(?:ocet|syr|hrozn|hroz\.)"),
    # Salted sticks only: not cotton buds, glue, incense, surimi, cereal bars or pet treats.
    _g(
        "tycinky",
        "Tyčinky",
        rf"\btycink(?:a|y|u|ou|am|ach)?{_END}",
        r"\b(?:mixer|vysavac|vat\.|vatov|vonn|surimi|musli|sojov|protein|ovocn|cokolad)"
        r"|(?<![a-z])lep(?:\.|ic)|\bdo\s+usi\b|\bpro\s+(?:psy|kocky)\b",
    ),
    _g(
        "piskoty",
        "Piškoty",
        rf"\bpiskot(?:y|u|um|ech|ama)?{_END}",
        r"\bpro\s+(?:psy|kocky)\b",
    ),
    _g(
        "testoviny",
        "Těstoviny",
        rf"\b(?:testovin\w*|fusilli|spaget(?:y|u|ami)?|penne){_END}",
        r"\b(?:dyn|salat|omack|koren|hotov)",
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


def list_forms(key: str) -> frozenset[str]:
    """Folded whole-text aliases that hide this group on the list; empty when none."""
    return LIST_FORMS.get(key, frozenset())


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
