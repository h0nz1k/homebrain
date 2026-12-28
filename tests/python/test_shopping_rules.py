"""Nákupy (#288): pure rules – sizes, matching, suggestions, item prices, shop totals.

Synthetic product names only; shop ids are chain ids.
"""

from datetime import date, timedelta

import pytest

from custom_components.homebrain.shopping import matching, rules, sizes

TODAY = date(2026, 3, 10)


# --- rule 1: package size and unit price ----------------------------------------------------


@pytest.mark.parametrize(
    ("name", "detail", "expected"),
    [
        ("Máslo test", "250 g", {"dim": "kg", "amount": 0.25}),
        ("Mléko test 1,5 l", None, {"dim": "l", "amount": 1.5}),
        ("Voda test", "6x0,5 l", {"dim": "l", "amount": 3.0}),
        ("Vejce test 10 ks", None, {"dim": "ks", "amount": 10.0}),
        ("Sirup test 0,7L", None, {"dim": "l", "amount": 0.7}),
        ("Jogurt test 150g", None, {"dim": "kg", "amount": 0.15}),
        ("Džus test", "500 ml", {"dim": "l", "amount": 0.5}),
    ],
)
def test_size_parsed_from_name_and_detail(name, detail, expected):
    assert sizes.parse_size(name, detail) == expected


@pytest.mark.parametrize("name", ["Rohlík test", "Trv.ml.polot.1,5%", "KUR.PRS.RIZKY", ""])
def test_size_never_guessed(name):
    assert sizes.parse_size(name, None) is None
    assert sizes.unit_price(2990, sizes.parse_size(name)) == {
        "value_h": None,
        "per": None,
        "reason": "size_unknown",
    }


def test_unit_price_per_base_unit_and_weighed_lines():
    assert sizes.unit_price(2290, {"dim": "kg", "amount": 0.25}) == {
        "value_h": 9160,
        "per": "kg",
        "reason": None,
    }
    assert sizes.unit_size("g", 500) == {"dim": "kg", "amount": 0.5}
    assert sizes.unit_size("ks", 3) is None
    assert sizes.unit_size("balík", 3) is None  # free text = unknown unit


def test_unit_prices_compared_only_within_one_dimension():
    per_kg = sizes.unit_price(2290, {"dim": "kg", "amount": 0.25})
    per_l = sizes.unit_price(2000, {"dim": "l", "amount": 1})
    cheaper_kg = sizes.unit_price(2000, {"dim": "kg", "amount": 0.25})
    assert sizes.compare_unit_prices(cheaper_kg, per_kg) == -1
    assert sizes.compare_unit_prices(per_kg, per_l) is None
    assert sizes.compare_unit_prices(per_kg, sizes.unit_price(None, None)) is None


# --- rule 2: matching -----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("a", "b", "level"),
    [
        ("kuřecí prsní řízky", "KUR.PRS.RIZKY", "sure"),
        ("Rohlíky", "Rohlík test", "maybe"),
        ("rohlík test", "ROHLIK TEST", "sure"),
        ("polotučné mléko", "Trv.ml.polot.1,5%", "maybe"),
        ("mléko", "Mléko test 1,5 l", "maybe"),
        ("mléko test", "MLEKO TEST 1l", "sure"),
        ("máslo", "Rohlík test", None),
        ("", "Rohlík test", None),
    ],
)
def test_match_levels(a, b, level):
    assert matching.match_level(a, b) == level
    assert matching.match_level(b, a) == level


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("mléko test", "Mléko test bez laktózy"),
        ("chléb test", "Chléb test bezlepkový"),
        ("pivo test", "Pivo test nealko"),
        ("jogurt test", "BIO jogurt test"),
        ("mléko test 1,5%", "Mléko test 3,5%"),
        ("mléko test 1,5 %", "Mléko test 3,5 %"),
        ("mléko test 1,5 %", "Mléko test 3,5%"),
        ("mléko test 1,5%", "Mléko test 3,5 %"),
    ],
)
def test_distinguishing_words_prevent_a_match(a, b):
    assert matching.match_level(a, b) is None
    # Present on both sides it matches again.
    assert matching.match_level(b, b) == "sure"


def test_abbreviation_needs_a_dot_short_truncation_does_not_match():
    assert matching.match_level("ml.", "mléko") == "sure"
    assert matching.match_level("ml", "mléko") is None
    assert matching.match_level("mlé", "mléko") is None


def test_person_decision_overrides_auto_level():
    assert matching.resolve("maybe", "confirmed") == "confirmed"
    assert matching.resolve("sure", "rejected") is None
    assert matching.resolve(None, None) is None
    assert matching.counts_in_totals("sure") and matching.counts_in_totals("confirmed")
    assert not matching.counts_in_totals("maybe")


# --- list quantity --------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "qty", "rest"),
    [
        ("2x mléko", 2.0, "mléko"),
        ("2 x mléko", 2.0, "mléko"),
        ("3 ks rohlík", 3.0, "rohlík"),
        ("rohlík 3 ks", 3.0, "rohlík"),
        ("3 rohlíky", 3.0, "rohlíky"),
        ("mléko", 1.0, "mléko"),
        ("0 rohlíků", 1.0, "0 rohlíků"),
        ("200 g mouka", 1.0, "mouka"),
        ("mouka 500 g", 1.0, "mouka"),
        # A size without a known package is one package, never a count.
        ("mléko 2 l", 1.0, "mléko"),
        ("Voda test 1,5 l", 1.0, "Voda test"),
    ],
)
def test_list_quantity(text, qty, rest):
    assert rules.list_quantity(text) == (qty, rest)
    assert rules.subject_key(text) == matching.fold(rest)


EGGS = {"dim": "ks", "amount": 10.0}
MILK_1L = {"dim": "l", "amount": 1.0}
KG_WEIGHED = {"dim": "kg", "amount": 1.0, "weighed": True}


@pytest.mark.parametrize(
    ("text", "package", "qty"),
    [
        # The size printed in the product name is that product's package: one package.
        ("Vejce test M 10 ks", EGGS, 1.0),
        ("Vejce test M 20 ks", EGGS, 2.0),
        ("2x Vejce test M 10 ks", EGGS, 2.0),
        ("3 ks vejce", EGGS, 3.0),
        # ``mléko 2 l``: packages needed for 2 l, rounded up.
        ("mléko 2 l", MILK_1L, 2.0),
        ("mléko 2 l", {"dim": "l", "amount": 1.5}, 2.0),
        ("mléko 2 l", {"dim": "l", "amount": 2.0}, 1.0),
        ("mléko 0,5 l", MILK_1L, 1.0),
        ("mléko 2 l", EGGS, 1.0),  # other dimension: not comparable
        # Weighed goods are paid per kg, so the amount is the quantity.
        ("řízky 0,5 kg", KG_WEIGHED, 0.5),
        ("200 g sýr", KG_WEIGHED, 0.2),
        ("2x řízky", KG_WEIGHED, 2.0),
    ],
)
def test_list_quantity_with_package(text, package, qty):
    assert rules.list_quantity(text, package)[0] == qty


@pytest.mark.parametrize(
    ("text", "key"),
    [
        ("Vejce test M 10 ks", "vejce test m"),
        ("2x Vejce test M 10 ks", "vejce test m 10 ks"),
        ("mléko 2 l", "mleko"),
        ("200 g mouka", "mouka"),
        ("3 rohlíky", "rohliky"),
    ],
)
def test_subject_key_is_unchanged(text, key):
    """Decisions stored before the package rule are still found under the same key."""
    assert rules.subject_key(text) == key


# --- paid price -----------------------------------------------------------------------------


def test_paid_unit_price_and_returns():
    assert rules.paid_unit_price(10, 2900, 400, 290) == 250
    assert rules.paid_unit_price(2, None, 100, 500) == 450
    assert rules.paid_unit_price(-1, -2900, 0, 2900) is None  # returned goods: never a price
    assert rules.paid_unit_price(1, None, 0, None) is None
    assert rules.paid_unit_price(1, 500, 500, None) is None  # free line


# --- rule 4: suggestions --------------------------------------------------------------------


def _days(*offsets):
    return [TODAY - timedelta(days=o) for o in offsets]


def test_suggestion_due():
    days = rules.purchase_days((d, 1) for d in _days(29, 22, 15, 8))
    assert rules.suggestion(days, TODAY) == {"every_days": 7, "last_days_ago": 8, "times": 4}


def test_two_receipts_on_one_day_are_one_purchase():
    rows = [(d, 1) for d in _days(22, 15, 15, 8)]
    days = rules.purchase_days(rows)
    assert len(days) == 3
    assert rules.suggestion(days, TODAY)["times"] == 3


@pytest.mark.parametrize(
    "offsets",
    [
        (15, 8),  # only two days
        (21, 14, 7, 2),  # bought recently: 2 < 0.8 * 7
        (100, 93, 86, 79),  # stopped buying: 79 > 3 * 7
        (300, 200, 100, 70),  # median gap > 60 days
    ],
)
def test_no_suggestion(offsets):
    assert rules.suggestion(rules.purchase_days((d, 1) for d in _days(*offsets)), TODAY) is None


def test_return_is_subtracted_from_history():
    rows = [(d, 1) for d in _days(29, 22, 15)] + [(TODAY - timedelta(days=14), -1)]
    assert rules.purchase_days(rows) == _days(29, 22)


# --- rule 5: per item prices ----------------------------------------------------------------


def _offer(shop, price_h, start, end, kind="promo", **extra):
    return {
        "shop": shop,
        "name": "Máslo test",
        "detail": "250 g",
        "price_h": price_h,
        "valid_from": start,
        "valid_to": end,
        "needs_card": False,
        "max_qty": None,
        "kind": kind,
        "url": None,
        **extra,
    }


def test_item_prices_valid_upcoming_eshop_and_never_expired():
    offers = [
        (_offer("albert", 2290, TODAY - timedelta(days=1), TODAY + timedelta(days=5)), "sure"),
        (
            _offer("lidl", 2190, TODAY + timedelta(days=3), TODAY + timedelta(days=9)),
            "maybe",
        ),
        (_offer("penny", 1990, TODAY - timedelta(days=9), TODAY - timedelta(days=1)), "sure"),
        (_offer("kaufland", 1890, TODAY + timedelta(days=8), None), "sure"),
        (_offer("rohlik", 2590, None, None, kind="regular"), "sure"),
        (
            _offer("albert", 1990, TODAY, TODAY, needs_card=True, max_qty=2),
            "sure",
        ),
    ]
    lines = [
        {"shop": "lidl", "at": "2026-03-01T08:00:00Z", "match": "sure", "paid_h": 2500},
        {"shop": "penny", "at": "2026-03-05T08:00:00Z", "match": "maybe", "paid_h": 2000},
    ]
    result = rules.item_prices(lines, offers, TODAY)
    assert result["last_paid"]["shop"] == "lidl"  # a newer maybe never hides a sure
    shops = [(o["shop"], o["price_h"], o["from"]) for o in result["offers"]]
    assert shops == [("albert", 1990, False), ("albert", 2290, False)]  # maybe dropped
    assert result["offers"][0]["needs_card"] and result["offers"][0]["max_qty"] == 2
    assert [o["shop"] for o in result["eshop"]] == ["rohlik"]
    # Without a better match the maybe offer is shown, labelled and marked ``from``.
    only_maybe = rules.item_prices([], [offers[1]], TODAY)["offers"]
    assert [(o["shop"], o["from"], o["match"]) for o in only_maybe] == [("lidl", True, "maybe")]


def test_item_offers_capped_per_shop():
    many = [(_offer("albert", 1000 + n, TODAY, TODAY), "sure") for n in range(8)]
    offers = rules.item_prices([], many, TODAY)["offers"]
    assert [o["price_h"] for o in offers] == [1000, 1001, 1002, 1003, 1004]


def test_item_prices_without_anything():
    assert rules.item_prices([], [], TODAY) == {"last_paid": None, "offers": [], "eshop": []}


# --- rule 6: per shop totals ----------------------------------------------------------------


def _line(shop, paid_h, days_ago, match="sure"):
    day = TODAY - timedelta(days=days_ago)
    return {"shop": shop, "paid_h": paid_h, "day": day, "at": day.isoformat(), "match": match}


def test_shop_price_offer_then_last_paid_old_then_missing():
    offer = (_offer("albert", 2000, TODAY, TODAY), "sure")
    assert rules.shop_price("albert", [_line("albert", 3000, 1)], [offer], TODAY)["source"] == (
        "offer"
    )
    old = rules.shop_price("lidl", [_line("lidl", 2500, 40)], [offer], TODAY)
    assert old == {"price_h": 2500, "source": "receipt", "needs_card": False, "old": True}
    assert not rules.shop_price("lidl", [_line("lidl", 2500, 30)], [], TODAY)["old"]
    # Price paid elsewhere is not used; a maybe never counts.
    assert rules.shop_price("penny", [_line("lidl", 2500, 1)], [], TODAY) is None
    assert rules.shop_price("lidl", [_line("lidl", 2500, 1, "maybe")], [], TODAY) is None
    maybe_offer = (_offer("albert", 1000, TODAY, TODAY), "maybe")
    assert rules.shop_price("albert", [], [maybe_offer], TODAY) is None


def test_shop_totals_compare_over_common_items():
    def price(h):
        return {"price_h": h, "source": "offer", "needs_card": False, "old": False}

    items = [
        {"key": "a", "qty": 2, "prices": {"lidl": price(1000), "penny": price(900)}},
        {"key": "b", "qty": 1, "prices": {"lidl": price(5000), "penny": None}},
    ]
    result = rules.shop_totals(items, ["lidl", "penny", "albert"])
    by_shop = {row["shop"]: row for row in result["shops"]}
    assert set(by_shop) == {"lidl", "penny"}  # albert prices nothing
    assert by_shop["lidl"]["sum_h"] == 7000 and by_shop["lidl"]["missing"] == 0
    assert by_shop["penny"]["sum_h"] == 1800
    assert by_shop["penny"]["missing_items"] == ["b"] and by_shop["penny"]["priced"] == 1
    # penny looks cheaper only because "b" is missing; the common comparison is fair.
    assert result["common"] == {"items": ["a"], "sums_h": {"lidl": 2000, "penny": 1800}}


def test_shop_totals_empty_list():
    assert rules.shop_totals([], ["lidl"]) == {"shops": [], "common": {"items": [], "sums_h": {}}}


@pytest.mark.parametrize("text", ["Mléko test 1,5%", "Mléko test 1,5 %", "Mléko test 1.5  %"])
def test_percentage_with_or_without_space(text):
    assert matching.analyse(text).percents == frozenset({"1.5"})
    assert matching.match_level("mléko test 1,5 %", text) == "sure"
