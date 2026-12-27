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
_TOKEN: Final = re.compile(r"([a-z]+|\d+(?:[.,]\d+)?)(\.?)(%?)")
_VOWEL_END: Final = re.compile(r"[aeiouy]+$")


def fold(text: str | None) -> str:
    """Case- and diacritics-insensitive form; whitespace collapsed."""
    norm = unicodedata.normalize("NFD", (text or "").casefold())
    plain = "".join(ch for ch in norm if unicodedata.category(ch) != "Mn")
    return " ".join(plain.split())


@dataclass(frozen=True, slots=True)
class Token:
    text: str
    abbr: bool

    @property
    def stem(self) -> str:
        return _VOWEL_END.sub("", self.text) if len(self.text) >= 5 else self.text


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
        tokens.append(Token(word, bool(dot)))
    return Analysed(tuple(tokens), markers, frozenset(percents))


def tokens_match(a: Token, b: Token) -> bool:
    """Equal, abbreviation prefix (``ml.`` ~ ``mleko``), truncation (≥ 4 chars) or same stem."""
    if a.text == b.text:
        return True
    short, long_ = (a, b) if len(a.text) <= len(b.text) else (b, a)
    if long_.text.startswith(short.text) and (short.abbr or len(short.text) >= 4):
        return True
    return a.stem == b.stem


def index_keys(analysed: Analysed) -> set[str]:
    """Two-letter prefixes; any token match implies a shared key (candidate lookup)."""
    return {t.text[:2] for t in analysed.tokens}


def match_analysed(a: Analysed, b: Analysed) -> str | None:
    if a.markers != b.markers:
        return None
    if a.percents and b.percents and a.percents.isdisjoint(b.percents):
        return None
    if not a.tokens or not b.tokens:
        return None
    hit_a = [t for t in a.tokens if any(tokens_match(t, u) for u in b.tokens)]
    if not hit_a:
        return None
    hit_b = [u for u in b.tokens if any(tokens_match(t, u) for t in a.tokens)]
    if len(hit_a) == len(a.tokens) and len(hit_b) == len(b.tokens):
        return SURE
    return MAYBE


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
