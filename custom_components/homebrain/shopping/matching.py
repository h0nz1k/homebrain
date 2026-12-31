"""Text matching between list items, receipt lines and offers (rule 2).

Why: Czech receipts print abbreviated names without diacritics (``KUR.PRS.RIZKY``) while the
list says ``kuřecí prsní řízky``. Matching folds case and diacritics and compares tokens by
prefix; a token followed by a dot is an abbreviation.

Where it ends: this only scores two texts (``sure`` / ``maybe`` / no match). Same product code
in one shop is handled by the store (one product), a person's decision (``confirmed`` /
rejected) by ``resolve``. Distinguishing words (``bez laktózy``, ``bezlepkový``, ``nealko``,
``BIO``) present on one side only, or a different fat percentage, mean no match at all.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from typing import Final

# Leaflets repeat about 2 500 offers on every read; their texts are analysed once (#300).
TEXT_CACHE: Final = 16384

CONFIRMED: Final = "confirmed"
SURE: Final = "sure"
MAYBE: Final = "maybe"
REJECTED: Final = "rejected"
LEVEL_RANK: Final = {MAYBE: 1, SURE: 2, CONFIRMED: 3}

# Distinguishing words, matched in the folded text (receipt abbreviations included).
MARKERS: Final = {
    "lactose_free": re.compile(r"\bbez\s*laktoz|\bbezlaktoz|\blaktoz\w*\s*free|\bb\.\s*lakt"),
    "gluten_free": re.compile(r"\bbezlep|\bbez\s*lepku|\bgluten\s*free|\bb\.\s*lep"),
    "alcohol_free": re.compile(r"\bnealk|\balkohol\w*\s*free|\b0[.,]0\s*%"),
    "bio": re.compile(r"\bbio\b"),
}
_MARKER_WORDS: Final = re.compile(
    r"\bbez\s*laktoz\w*|\bbezlaktoz\w*|\bbez\s*lepku|\bbezlep\w*|\bnealk\w*|\bbio\b|\bb\.\s*(?:lakt|lep)\w*"
)
_STOP: Final = frozenset(
    {"a", "s", "se", "v", "ve", "na", "z", "ze", "do", "pro", "k", "ke", "o", "i", "u", "x"}
    | {"bal", "pcs", "cca"}
)
# Units are noise after a number (``250 g``); ``ml.`` without one abbreviates ``mléko``.
_UNIT_WORDS: Final = frozenset({"kg", "dkg", "g", "l", "ml", "cl", "ks"})
# ``1,5%`` and ``1,5 %`` are the same percentage (whitespace before ``%`` is optional).
_TOKEN: Final = re.compile(r"([a-z]+|\d+(?:[.,]\d+)?)(\.?)(\s*%)?")
_VOWEL_END: Final = re.compile(r"[aeiouy]+$")


def strip_marks(text: str | None) -> str:
    """Case- and diacritics-insensitive form; whitespace kept."""
    plain = (text or "").casefold()
    if plain.isascii():
        return plain
    # Every combining mark (Mn) lies at U+0300 or above: ordinary letters skip the lookup.
    return "".join(
        ch
        for ch in unicodedata.normalize("NFD", plain)
        if ch < "\u0300" or unicodedata.category(ch) != "Mn"
    )


@lru_cache(maxsize=TEXT_CACHE)
def fold(text: str | None) -> str:
    """Case- and diacritics-insensitive form; whitespace collapsed."""
    return " ".join(strip_marks(text).split())


@dataclass(frozen=True, slots=True)
class Token:
    text: str
    abbr: bool
    stem: str


def _token(text: str, abbr: bool) -> Token:
    return Token(text, abbr, _VOWEL_END.sub("", text) if len(text) >= 5 else text)


@dataclass(frozen=True, slots=True)
class Analysed:
    tokens: tuple[Token, ...]
    markers: frozenset[str]
    percents: frozenset[str]


@lru_cache(maxsize=65536)
def analyse(text: str) -> Analysed:
    """Meaningful tokens, distinguishing markers and percentages of one text."""
    folded = fold(text)
    markers = frozenset(name for name, rx in MARKERS.items() if rx.search(folded))
    rest = _MARKER_WORDS.sub(" ", folded)
    tokens: list[Token] = []
    percents: set[str] = set()
    after_number = False
    for found in _TOKEN.finditer(rest):
        word, dot, pct = found.groups()
        if word[0].isdigit():
            if pct:
                percents.add(word.replace(",", "."))
            after_number = True
            continue
        unit = word in _UNIT_WORDS and (after_number or not dot)
        after_number = False
        if len(word) < 2 or word in _STOP or unit:
            continue
        tokens.append(_token(word, bool(dot)))
    return Analysed(tuple(tokens), markers, frozenset(percents))


def tokens_match(a: Token, b: Token) -> bool:
    """Equal, abbreviation prefix (``ml.`` ~ ``mleko``), truncation (≥ 4 chars) or same stem."""
    at, bt = a.text, b.text
    if at == bt or a.stem == b.stem:
        return True
    if at[:2] != bt[:2]:
        return False
    if len(at) <= len(bt):
        return bt.startswith(at) and (a.abbr or len(at) >= 4)
    return at.startswith(bt) and (b.abbr or len(bt) >= 4)


def index_keys(analysed: Analysed) -> set[str]:
    """Two-letter prefixes; any token match implies a shared key (candidate lookup)."""
    return {t.text[:2] for t in analysed.tokens}


@lru_cache(maxsize=262144)
def match_analysed(a: Analysed, b: Analysed) -> str | None:
    if a.markers != b.markers:
        return None
    if a.percents and b.percents and a.percents.isdisjoint(b.percents):
        return None
    if not a.tokens or not b.tokens:
        return None
    hit_b: set[int] = set()
    all_a = True
    for t in a.tokens:
        hit = False
        for i, u in enumerate(b.tokens):
            if tokens_match(t, u):
                hit = True
                hit_b.add(i)
        all_a = all_a and hit
    if not hit_b:
        return None
    return SURE if all_a and len(hit_b) == len(b.tokens) else MAYBE


def match_level(a: str, b: str) -> str | None:
    """``sure`` when every meaningful token on both sides matches, ``maybe`` for some, else None."""
    return match_analysed(analyse(a), analyse(b))


def resolve(auto: str | None, decision: str | None) -> str | None:
    """A person's decision overrides the automatic level."""
    if decision == REJECTED:
        return None
    if decision == CONFIRMED:
        return CONFIRMED
    return auto


def counts_in_totals(level: str | None) -> bool:
    """A ``maybe`` price is shown labelled but never enters totals."""
    return level in (SURE, CONFIRMED)
