"""Nákupy (#292): grouping table and the ``frequent`` overview list.

Synthetic product names only.
"""

from datetime import date, timedelta

import pytest

from custom_components.homebrain.shopping import frequent, groups

TODAY = date(2026, 3, 10)


def _line(pid, ago, name, qty=1):
    return {
        "product_id": pid,
        "day": (TODAY - timedelta(days=ago)).isoformat(),
        "qty": qty,
        "name": name,
    }


def _products(*ids, own=None):
    return {pid: {"own_name": (own or {}).get(pid), "size_text": None} for pid in ids}


def _display(products, lines):
    names = {}
    for line in lines:
        names.setdefault(line["product_id"], line["name"])
    return {pid: products[pid]["own_name"] or names.get(pid, "") for pid in products}


def _compute(lines, items=None, own=None, merged=()):
    ids = {line["product_id"] for line in lines}
    products = _products(*ids, own=own)
    return frequent.compute(products, lines, _display(products, lines), items, TODAY, merged=merged)


# --- grouping table -------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("name", "key"),
    [
        ("Rohlík tukový", "rohliky"),
        ("Houska", "rohliky"),
        ("Jogurt bílý 150 g", "jogurt"),
        ("Minerální voda jemně perlivá", "mineralka"),
        ("Ledový čaj citron", "ledovy_caj"),
        ("Cottage sýr", "cottage"),
        ("Máslo 250 g", "maslo"),
        ("Mléko polotučné 1 l", "mleko"),
        ("Smetana ke šlehání", "smetana"),
        ("Banány", "banany"),
        ("Jablka červená", "jablka"),
        ("Okurky hadovky", "okurky"),
        ("Paprika červená", "paprika"),
        ("Slanina", "slanina"),
        ("Šunka nejvyšší jakosti", "sunka"),
        ("Eidam plátkový sýr", "platkovy_syr"),
        ("KUR.PRS.RIZKY", "kureci_maso"),
        ("Chléb kmínový", "chleb"),
        ("Toaletní papír 8 rolí", "toaletni_papir"),
        ("Kapesníky", "kapesniky"),
        ("Káva zrnková", "kava"),
        ("Cukr krystal", "cukr"),
        ("Rohlík bezlepkový", "rohliky"),
        ("Olej řepkový", "olej"),
        ("Ml. polotučné", "mleko"),
    ],
)
def test_table_matches_generic_goods(name, key):
    found = groups.group_for(name)
    assert found is not None and found.key == key


@pytest.mark.parametrize(
    "name",
    [
        "Čokoládová vejce",
        "Kinder vejce překvapení",
        "Popcorn máslo",
        "Rajčatový protlak",
        "Banánové chipsy",
        "Česneková omáčka",
        "Hadr na úklid",
        "Vlhčené ubrousky",
        "Olejová svíčka",
        "Šampon 400 ml.",
        "Tělové mléko",
        "Opalovací mléko",
        "Kaviár červený",
        "Kávenky oplatky",
        "Tuňák v oleji",
        "Sardinky v oleji",
        "Olejovky",
        "Tělové máslo",
        "Kakaové máslo",
        "Jablečný mošt",
        "Jablečný závin",
        "Chipsy paprika",
        "Paprikáš",
        "Chipsy se slaninou",
        "Slaninový sýr",
        "Chlebíček šunkový",
        "Šunková pizza",
        "Smetanový sýr",
        "Cukrářský krém",
        "Cukroví vánoční",
        "Kuřecí paštika",
        "Kuřecí krmivo pro psy",
        "Mouka na chléb",
        "Banán v čokoládě",
        "Česneková bageta",
    ],
)
def test_false_groups_are_rejected(name):
    assert groups.group_for(name) is None


def test_deposits_and_bags_are_skipped():
    for name in ("Záloha PET", "Vratná lahev", "Přepravka", "Nákupní taška", "Igelitová taška"):
        assert groups.skipped(name)
        assert groups.group_for(name) is None


def test_diet_suffix_only_when_every_purchase_states_it():
    assert groups.diet_suffix(["Smetana bez laktózy", "Smetana bezlaktózová"]) == " bez laktózy"
    assert groups.diet_suffix(["Smetana bez laktózy", "Smetana 12 %"]) == ""
    assert groups.diet_suffix(["Smetana bezl. 200 g"] * 3) == ""
    assert groups.diet_suffix(["Chléb bez lepku"] * 3) == " bez lepku"


# --- frequent list --------------------------------------------------------------------------


def test_counts_distinct_days_minimum_three():
    lines = [_line(1, ago, "Těstoviny penne") for ago in (20, 12, 4)]
    [row] = _compute(lines)
    assert row["times"] == 3 and row["name"] == "Těstoviny penne"
    assert _compute(lines[:2]) == []


def test_window_edge_includes_day_90_not_91():
    inside = [_line(1, ago, "Rýže") for ago in (90, 40, 2)]
    assert _compute(inside)[0]["times"] == 3
    outside = [_line(1, ago, "Rýže") for ago in (91, 40, 2)]
    assert _compute(outside) == []


def test_returns_cancel_a_purchase_day():
    lines = [_line(1, ago, "Rýže") for ago in (20, 12, 4)] + [_line(1, 4, "Rýže", qty=-1)]
    assert _compute(lines) == []


def test_two_receipts_of_two_members_on_one_day_count_once():
    lines = [
        _line(1, 20, "Rohlík tukový"),
        _line(2, 20, "Houska"),
        _line(1, 12, "Rohlík tukový"),
        _line(2, 4, "Houska"),
    ]
    [row] = _compute(lines)
    assert row["name"] == "Rohlíky" and row["times"] == 3
    assert row["product_ids"] == [1, 2]


def test_diet_wording_survives_on_the_group_name():
    lines = [_line(1, ago, "Smetana bez laktózy") for ago in (20, 12, 4)]
    assert _compute(lines)[0]["name"] == "Smetana bez laktózy"
    mixed = lines + [_line(1, 2, "Smetana 12 %")]
    # four days, mixed wording → plain group name
    assert _compute(mixed)[0]["name"] == "Smetana"


def test_own_name_and_merge_win_over_the_table():
    lines = [_line(1, ago, "Rohlík tukový") for ago in (20, 12, 4)]
    [named] = _compute(lines, own={1: "Snídaňové pečivo"})
    assert named["name"] == "Snídaňové pečivo" and named["key"] == "p:1"
    [merged] = _compute(lines, merged=(1,))
    assert merged["key"] == "p:1" and merged["name"] == "Rohlík tukový"


def test_on_list_hides_group_or_member():
    lines = [
        *[_line(1, ago, "Rohlík tukový") for ago in (20, 12, 4)],
        *[_line(2, ago, "Houska") for ago in (20, 12, 4)],
    ]
    assert _compute(lines, items=[{"uid": "u1", "summary": "Rohlíky"}]) == []
    assert _compute(lines, items=[{"uid": "u1", "summary": "2x houska"}]) == []
    assert _compute(lines, items=[{"uid": "u1", "summary": "rohlíky 5 ks"}]) == []
    assert _compute(lines, items=[{"uid": "u1", "summary": "Rohlík tukový"}]) == []
    assert _compute(lines, items=[{"uid": "u1", "summary": "Mléko"}])[0]["name"] == "Rohlíky"


@pytest.mark.parametrize(
    ("product", "listed", "shown"),
    [
        ("Máslo 250 g", "Máslo", None),
        ("Ledový čaj citron", "Čaj", "Ledový čaj"),
        ("Ledový čaj citron", "Led", "Ledový čaj"),
        ("Olej řepkový", "Olejová svíčka", "Olej"),
        ("Cukr krystal", "Cukrovinky", "Cukr"),
        ("Máslo 250 g", "Arašídové máslo", "Máslo"),
        ("Paprika červená", "paprika mletá", "Paprika"),
    ],
)
def test_on_list_matches_whole_names_only(product, listed, shown):
    lines = [_line(1, ago, product) for ago in (20, 12, 4)]
    rows = _compute(lines, items=[{"uid": "u1", "summary": listed}])
    if shown is None:
        assert rows == []
    else:
        assert rows[0]["name"] == shown


def test_limit_and_order():
    lines = []
    for pid in range(1, 15):
        days = (30, 20, 10, 2) if pid == 1 else (30, 20, 10)
        for ago in days:
            lines.append(_line(pid, ago, f"Zboží {pid:02d}"))
    rows = _compute(lines)
    assert len(rows) == 12
    assert rows[0]["name"] == "Zboží 01" and rows[0]["times"] == 4
    times = [row["times"] for row in rows]
    assert times == sorted(times, reverse=True)


def test_ungrouped_goods_keep_their_product_name():
    lines = [_line(7, ago, "Těstoviny penne 500 g") for ago in (18, 11, 3)]
    [row] = _compute(lines)
    assert row == {
        "key": "p:7",
        "name": "Těstoviny penne 500 g",
        "times": 3,
        "product_ids": [7],
    }


def test_deposits_never_appear():
    lines = [_line(1, ago, "Záloha PET") for ago in (18, 11, 3)]
    assert _compute(lines) == []
