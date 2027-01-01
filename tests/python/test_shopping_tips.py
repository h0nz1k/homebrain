"""Nákupy page (#291): diet labels, schema v2, offer listing, „Co kupujete“, list add / undo.

Synthetic data only (invented products, brands and towns; chain ids as shops). The todo list
is a local mock, no network and no real Home Assistant.
"""

import sqlite3
import zlib
from datetime import date, timedelta
from unittest.mock import patch

import pytest
from homeassistant.components.todo.const import TodoListEntityFeature
from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity_platform import DATA_ENTITY_PLATFORM
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry

import custom_components.homebrain.recipes.websocket as rws
import custom_components.homebrain.shopping.ws as sws
from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.roles import role_ws_commands, visible_modules
from custom_components.homebrain.shopping import diet, sizes, validate
from custom_components.homebrain.shopping import store as store_mod
from custom_components.homebrain.shopping.store import ShoppingStore
from custom_components.homebrain.shopping.validate import ShoppingError

TODAY = date(2026, 3, 10)
TODO = "todo.test_list"


# --- diet labels ----------------------------------------------------------------------------

GF, LF = diet.GLUTEN_FREE, diet.LACTOSE_FREE


@pytest.mark.parametrize(
    ("name", "detail", "expected"),
    [
        ("Těstoviny penne bez lepku", None, [GF]),
        ("Bezlepkový chléb", None, [GF]),
        ("Mouka", "bezlepková · 1 kg", [GF]),
        ("Ovesné vločky Gluten free", None, [GF]),
        ("Mléko bez laktózy 1,5 %", None, [LF]),
        ("Bezlaktózový jogurt", None, [LF]),
        ("Eidam plátky", "lactose free · 100 g", [LF]),
        ("Dezert bez lepku a laktózy", None, [GF, LF]),
        ("Dezert bez laktózy a lepku", None, [GF, LF]),
        ("Sušenky BEZ LEPKU", "bez laktózy", [GF, LF]),
        ("Dezert bez lepku i laktózy", None, [GF, LF]),
        ("Dezert bez lepku i bez laktózy", None, [GF, LF]),
        ("Sušenky bezlepkové i bezlaktózové", None, [GF, LF]),
        ("Dezert", "bezlepkový i bezlaktózový · 100 g", [GF, LF]),
        ("Dezert bez laktózy i lepku", None, [GF, LF]),
        # Never a label: reduced lactose, sugar-free, pet food, a brand line, plain products.
        ("Mléko se sníženým obsahem laktózy", None, []),
        ("Sušenky bez cukru", None, []),
        ("Granule pro psy bez lepku", None, []),
        ("Kapsička pro kočky bez laktózy", None, []),
        ("K-Free mléko 1,5 %", None, []),
        ("Rýžové chlebíčky", None, []),
        ("Máslo", "250 g", []),
    ],
)
def test_diet_labels_only_from_explicit_wording(name, detail, expected):
    assert diet.labels(None, name, detail) == expected


def test_imported_diet_is_united_with_the_wording():
    assert diet.labels([LF], "Těstoviny bez lepku", None) == [GF, LF]
    assert diet.labels([GF], "Rýžové chlebíčky", None) == [GF]
    assert diet.labels([GF, LF], "Krmivo pro psy", None) == []  # never on pet food
    assert diet.labels([GF, LF], "Chléb pšeničný", None) == [LF]  # the grain overrules it


MIXED_WORDING = [
    ("Těstoviny", "klasické i bezlepkové · 500 g"),
    ("Chléb běžný nebo bezlepkový", None),
    ("Jogurt bílý", "i bez laktózy"),
    ("Mléko", "s laktózou i bez laktózy · 1 l"),
    ("Sušenky", "v nabídce také bez lepku"),
    ("Těstoviny", "bezlepkové i klasické · 500 g"),
    ("Chléb bezlepkový nebo běžný", None),
    ("Jogurt", "bez laktózy i klasický"),
    ("Chléb klasický/bezlepkový", None),
    ("Sušenky", "klasické, bezlepkové · 200 g"),
    ("Sušenky", "různé druhy, některé bez lepku"),
    ("Těstoviny", "vybrané druhy bez lepku"),
    ("Pizza", "také v bezlepkové variantě"),
    ("Dezert", "klasický i bez lepku a laktózy"),
    ("Sušenky", "některé druhy jsou bez lepku"),
    ("Těstoviny", "bez lepku jen vybrané druhy"),
    ("Těstoviny", "bezlepkové jen některé druhy"),
    ("Chléb", "klasické + bezlepkové"),
    ("Jogurt", "některé příchutě jsou bez laktózy"),
    ("Těstoviny", "bez lepku, jen vybrané druhy"),
    ("Těstoviny", "bez lepku (vybrané druhy)"),
    ("Jogurt", "bez laktózy, jen vybrané druhy"),
    ("Jogurt", "bez laktózy (vybrané druhy)"),
    # The doubt word counts wherever it stands and whatever separates it.
    ("Těstoviny bez lepku", "jen vybrané druhy"),
    ("Těstoviny bez lepku", "vybrané druhy · 500 g"),
    ("Sýr bez laktózy", "vybrané druhy"),
    ("Sýr bez laktózy", "cena od, vybrané druhy"),
    ("Jogurt bez laktózy", "jen některé druhy"),
    ("Těstoviny bezlepkové", "i klasické"),
    ("Chléb bezlepkový", "nebo běžný"),
    ("Těstoviny vybrané druhy", "bez lepku"),
    ("Těstoviny", "bez lepku — vybrané druhy"),
    ("Těstoviny", "bez lepku / vybrané druhy"),
    ("Těstoviny", "vybrané druhy · bez lepku"),
    ("Těstoviny", "bez lepku. Vybrané druhy"),
    ("Těstoviny", "bez lepku jen u vybraných druhů"),
    ("Těstoviny", "500 g; bez lepku; vybrané druhy"),
    ("Těstoviny", "bez lepku + s lepkem"),
    ("Těstoviny bez lepku", "kromě špaget"),
    ("Těstoviny bez lepku", "mimo penne"),
    ("Těstoviny bez lepku", "část sortimentu"),
    ("Těstoviny", "téměř bez lepku"),
    # A list: the diet may be one of the variants (closed rule, no unknown word beside it).
    ("Piškoty", "lepkové, bezlepkové"),
    ("Sušenky", "pšeničné, bezlepkové"),
    ("Chléb", "žitný, toustový, bezlepkový, 250–500 g"),
    ("Těstoviny", "různé druhy: vaječné, bezlepkové, 500 g"),
    ("Pizza", "šunková 425 g, sýrová 400 g, bezlepková 350 g"),
    ("Mléko", "polotučné, plnotučné, bez laktózy, 1 l"),
    ("Dezert", "jahoda (bez lepku) 150 g"),
    ("Dezert", "250 g, bez lepku 300 g"),
    ("Sušenky", "různé druhy, např. bezlepkové"),
    ("Sušenky", "různé druhy, vč. bezlepkových"),
    ("Sušenky", "různé druhy, bezlepkových 100 g"),
    ("Sušenky", "vybr. druhy, bezlepkové"),
    ("Sušenky", "klas., bezlepkový"),
    ("Sušenky", "popř. bezlepkové"),
    ("Sušenky", "příp. bezlepkové"),
    ("Sušenky", "navíc, bezlepkové"),
    ("Chléb pšeničný a bezlepkový", None),
    ("Těstoviny pšeničné a bezlepkové Barilla", None),
    ("Chléb tradiční a bezlepkový", None),
    ("Rohlíky lepkové a bezlepkové", None),
    ("Těstoviny semolinové bezlepkové", None),
    ("Sušenky máslové, bezlepkové", None),
    ("Sušenky včetně bezlepkových", None),
    ("Sušenky vč. bezlepkových", None),
    ("Sušenky např. bezlepkové", None),
    ("Mléko plnotučné a bez laktózy", None),
    ("Jogurty bílé, bez laktózy a ochucené", None),
    ("Těstoviny bez lepku", "pšeničné"),
    ("Sušenky máslové, bezlepkové", "bezlepkové"),  # a certain detail does not outvote the name
]

NEGATED_WORDING = [
    ("Chléb", "není bez lepku"),
    ("Chléb není bezlepkový", None),
    ("Sušenky", "nevhodné pro bezlepkovou dietu"),
    ("Chléb", "není zcela bez lepku"),
    ("Sušenky", "není vhodné pro bezlepkovou dietu"),
    ("Sušenky", "není vhodný pro osoby s bezlepkovou dietou"),
    ("Sušenky", "nejsou vhodné při bezlepkové dietě"),
    ("Sušenky", "nevhodný pro osoby s bezlepkovou dietou"),
    ("Sušenky", "nevhodné při bezlepkové dietě"),
    ("Sušenky", "nevhodné pro osoby na bezlepkové dietě"),
    ("Sušenky", "nevhodné v rámci bezlepkové diety"),
    ("Jogurt", "není vhodný pro bezlaktózovou dietu"),
    ("Jogurt", "nevhodné pro osoby s bezlaktózovou dietou"),
    ("Jogurt", "nejsou zcela bez laktózy"),
    ("Sušenky", "není určeno pro bezlepkovou dietu"),
    ("Chléb", "není garantováno bez lepku"),
    ("Chléb", "nelze označit jako bez lepku"),
    ("Jogurt", "není garantováno bez laktózy"),
    ("Sušenky", "neurčeno pro bezlepkovou dietu"),
    ("Chléb", "není deklarován jako bezlepkový"),
    ("Chléb", "není certifikován jako bezlepkový"),
    ("Chléb", "nelze zaručit, že je bez lepku"),
    ("Chléb", "bez záruky bez lepku"),
    ("Chléb", "není to bezlepkový výrobek"),
    ("Chléb bez lepku", "může obsahovat stopy lepku"),
]


@pytest.mark.parametrize(("name", "detail"), MIXED_WORDING)
def test_mixed_offer_gets_no_symbol_only_a_note(name, detail):
    assert diet.labels(None, name, detail) == []
    assert diet.labels([GF, LF], name, detail) == []  # also when the import sends diet
    assert diet.note([], name, detail) == diet.MIXED


@pytest.mark.parametrize(("name", "detail"), NEGATED_WORDING)
def test_negated_wording_gets_no_symbol_and_no_note(name, detail):
    assert diet.labels(None, name, detail) == []
    assert diet.labels([GF, LF], name, detail) == []
    assert diet.note([], name, detail) is None
    assert not diet.is_mixed(name, detail)
    said = f"{name} {detail or ''}".strip()
    assert diet.item_text(said, [GF, LF]) == said


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("Pizza Dr. Oetker bez lepku", [GF]),
        ("Mléko bez laktózy Vrch - 1,5% polotučné 1 l", [LF]),
        ("Bezlepkový chléb", [GF]),
        ("Vhodné pro bezlepkovou dietu", [GF]),
    ],
)
def test_one_free_product_keeps_its_symbol(name, expected):
    assert diet.labels(None, name, None) == expected
    assert diet.note(expected, name, None) is None


@pytest.mark.parametrize("imported", [[], [GF, LF]])
@pytest.mark.parametrize(
    "name",
    [
        # Only a part, a side or the purpose is free, not the product.
        "Těstoviny s bezlepkovou omáčkou",
        "Rohlík plněný bezlepkovou šunkou",
        "Párek s hořčicí bez lepku",
        "Smažený sýr v bezlepkové strouhance",
        "Zmrzlina v kornoutu bez lepku",
        "Koření na bezlepkový chléb",
        "Káva s bezlaktózovou smetanou",
        "Salát s dresinkem bez laktózy",
        "Těstoviny nejen bezlepkové",
        "Perníčky bez lepku s výjimkou medových",
        # A list written with other signs than a comma.
        "Těstoviny vaječné - bezlepkové",
        "Těstoviny vaječné – bezlepkové",
        "Pizza šunková - sýrová - bezlepková",
        "Sušenky máslové • bezlepkové",
        "Sušenky máslové · bez lepku",
        "Sušenky máslové (bezlepkové)",
        "Sušenky máslové [bezlepkové]",
        "Sušenky máslové\nbezlepkové",
    ],
)
def test_diet_of_a_part_or_a_listed_variant_is_no_symbol(imported, name):
    assert diet.labels(imported, name, None) == []
    assert diet.note([], name, None) == diet.MIXED


@pytest.mark.parametrize("detail", ["nejen bezlepkové", "bezlepkové, s výjimkou medových"])
def test_exception_in_the_detail_overrules_a_certain_name(detail):
    assert diet.labels([GF], "Perníčky bez lepku", detail) == []


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("Směs bez lepku na chléb", [GF]),
        ("Směs na chléb bez lepku", [GF]),
        ("Smetana na vaření bez laktózy", [LF]),
        ("Smetana ke šlehání 30% bez laktózy", [LF]),
        ("Šlehačka ve spreji bez laktózy", [LF]),
        ("Bezlepkový chléb se semínky", [GF]),
        ("Chléb vhodný pro bezlepkovou dietu", [GF]),
    ],
)
def test_use_of_the_product_keeps_the_symbol(name, expected):
    assert diet.labels(None, name, None) == expected


@pytest.mark.parametrize(
    ("name", "detail", "expected"),
    [
        # Wording seen in real leaflets and the Kupi search (invented products).
        ("Kečup bez lepku", "2 druhy, pouze ve vybraných prodejnách", [GF]),
        ("Chipsy", "bezlepkové, různé druhy; 65 g", [GF]),
        # A certain name stays certain when the detail repeats the diet beside flavours.
        ("Jogurt bez laktózy Vrch 150 g", "Vrch bez laktózy (višeň, jahoda) 150g", [LF]),
        ("Listové těsto bez lepku 300 g", "Vrch Bezlepkové babické těsto 300g", [GF]),
        ("Křupky bez lepku", "50 g; jen hypermarket", [GF]),
        ("Tradiční pomazánka bez laktózy", "150 g; bez karty 29,90 Kč", [LF]),
    ],
)
def test_wording_that_is_not_about_the_diet_keeps_the_symbol(name, detail, expected):
    # „vybrané druhy“ alone names the flavours on offer; it is not „vybrané druhy bez lepku“.
    assert diet.labels(None, name, detail) == expected
    assert diet.note(expected, name, detail) is None
    assert diet.note([], "Sýr", "vybrané druhy bez laktózy") == diet.MIXED


@pytest.mark.parametrize("imported", [[], [GF], [GF, LF]])
@pytest.mark.parametrize(
    "detail",
    ["vhodné k receptům bez lepku", "ochucené bez lepku na objednávku", "mouka na bezlepkové"],
)
def test_diet_inside_a_longer_phrase_of_the_detail_is_no_label(imported, detail):
    assert GF not in diet.labels(imported, "Směs", detail)
    assert diet.labels([GF], "Směs", "500 g") == [GF]  # the import alone still counts


@pytest.mark.parametrize(
    ("detail", "expected"),
    [
        ("bez lepku", [GF]),
        ("bezlepkové 65 g", [GF]),
        ("2 druhy, bez laktózy 130g", [LF]),
        ("bezlepkové, různé druhy | 65 g 100 g 30,62 Kč", [GF]),
        ("bez lepku; bez karty 29,90 Kč; jen hypermarket", [GF]),
        ("500 g · bez lepku, laktózy", [GF, LF]),
        ("Bez lepku a laktózy.", [GF, LF]),
    ],
)
def test_diet_as_its_own_item_of_the_detail_is_a_label(detail, expected):
    assert diet.labels([], "Dezert", detail) == expected


@pytest.mark.parametrize(
    "name",
    [
        "Dezert bez lepku a laktózy",
        "Dezert bez lepku i laktózy",
        "Sušenky bezlepkové i bezlaktózové",
    ],
)
def test_both_free_is_not_mixed(name):
    assert not diet.is_mixed(name, None)
    assert diet.note(diet.labels(None, name, None), name, None) is None


def test_imported_mixed_offer_is_not_in_the_diet_views(store):
    _import(
        store,
        offers=_offers(
            [
                _offer("Těstoviny", detail="klasické i bezlepkové", diet=["gluten_free"]),
                _offer("Chléb bez lepku", price=49.9),
            ]
        ),
    )
    result = store.offers(None, TODAY, view="all", sort="name")
    pasta = next(r for r in result["rows"] if r["name"] == "Těstoviny")
    assert pasta["diet"] == [] and pasta["diet_note"] == diet.MIXED
    assert result["counts"]["views"]["gluten_free"] == 1


def test_stored_label_is_dropped_when_the_wording_negates_it(store):
    _import(store, offers=_offers([_offer("Chléb", detail="není bez lepku")]))
    with store._lock:
        store.conn.execute("UPDATE offers SET diet = 'gluten_free'")
    row = store.offers(None, TODAY, view="all")["rows"][0]
    assert row["diet"] == [] and row["diet_note"] is None


def test_same_offer_from_two_sources_is_shown_once(store):
    _import(
        store,
        offers=_offers(
            [
                _offer("Těstoviny penne", price=34.9),
                _offer("Chléb", price=39.9),
                _offer("Sušenky", price=29.9, detail="klasické i bezlepkové"),
            ],
            source="letaky-albert",
        ),
    )
    _import(
        store,
        offers=_offers(
            [
                _offer("TĚSTOVINY  penne", price=34.9, diet=["gluten_free"]),
                _offer("Chléb", price=39.9, diet=["gluten_free"]),
                _offer("Chléb", price=37.9),  # another price: another offer
                _offer("Sušenky", price=29.9, diet=["gluten_free"]),
                _offer("Jogurt", price=12.9),  # only Kupi found it
            ],
            source="letaky-kupi",
        ),
    )
    result = store.offers(None, TODAY, view="all", sort="name")
    rows = [
        (r["name"], r["price_h"], r["source"], r["diet"], r["diet_note"]) for r in result["rows"]
    ]
    assert rows == [
        ("Chléb", 3990, "letaky-albert", [GF], None),
        ("Chléb", 3790, "letaky-kupi", [], None),
        ("Jogurt", 1290, "letaky-kupi", [], None),
        ("Sušenky", 2990, "letaky-kupi", [], None),  # the import's label is doubted
        ("Sušenky", 2990, "letaky-albert", [], diet.MIXED),
        ("Těstoviny penne", 3490, "letaky-albert", [GF], None),
    ]
    assert result["total"] == result["offers_total"] == 6
    assert result["counts"]["views"]["gluten_free"] == 2
    assert result["counts"]["shops"] == {"albert": 6}


@pytest.mark.parametrize("negated_in", ["letaky-albert", "letaky-kupi"])
def test_negated_wording_in_either_source_blocks_the_merged_labels(store, negated_in):
    for source in ("letaky-albert", "letaky-kupi"):
        if source == negated_in:
            item = _offer("Chléb", price=39.9, detail="není bez lepku")
        else:
            item = _offer("Chléb", price=39.9, diet=["gluten_free"])
        _import(store, offers=_offers([item], source=source))
    rows = store.offers(None, TODAY, view="all")["rows"]
    assert [(r["diet"], r["diet_note"]) for r in rows] == [([], None), ([], None)]


@pytest.mark.parametrize("labelled_in", ["letaky-albert", "letaky-kupi"])
@pytest.mark.parametrize("other", ["bez laktózy, 400 g", "bez laktózy · 150 g", "400 g"])
def test_other_size_or_wording_is_another_offer(store, labelled_in, other):
    for source in ("letaky-albert", "letaky-kupi"):
        detail = other if source == labelled_in else "150 g"
        _import(store, offers=_offers([_offer("Jogurt", price=12.9, detail=detail)], source=source))
    rows = store.offers(None, TODAY, view="all")["rows"]
    labelled = [LF] if "laktózy" in other else []
    assert sorted((r["detail"], r["diet"]) for r in rows) == sorted(
        [("150 g", []), (other, labelled)]
    )


def test_other_detail_wording_is_another_offer(store):
    leaflet = [
        _offer("Jogurt", price=12.9, detail="jahoda 150 g"),
        _offer("Jogurt", price=12.9, detail="bílý 150 g"),
    ]
    _import(store, offers=_offers(leaflet, source="letaky-albert"))
    kupi = [_offer("Jogurt", price=12.9, detail="Bílý · 150 g", diet=["lactose_free"])]
    _import(store, offers=_offers(kupi, source="letaky-kupi"))
    rows = store.offers(None, TODAY, view="all")["rows"]
    assert sorted((r["detail"], r["source"], r["diet"]) for r in rows) == [
        ("bílý 150 g", "letaky-albert", [LF]),  # the same product from Kupi merges
        ("jahoda 150 g", "letaky-albert", []),
    ]


@pytest.mark.parametrize("unsized_in", ["letaky-albert", "letaky-kupi"])
@pytest.mark.parametrize("details", [["150 g"], ["150 g", "400 g"], ["jahoda 150 g", "bílý 150 g"]])
def test_row_without_size_or_variant_keeps_its_label_to_itself(store, unsized_in, details):
    sized = [_offer("Jogurt", price=12.9, detail=d) for d in details]
    unsized = [_offer("Jogurt", price=12.9, detail=None, diet=["lactose_free"])]
    for source in ("letaky-albert", "letaky-kupi"):
        _import(store, offers=_offers(unsized if source == unsized_in else sized, source=source))
    rows = store.offers(None, TODAY, view="all")["rows"]
    assert sorted((r["detail"] or "", r["diet"]) for r in rows) == sorted(
        [("", [LF]), *((d, []) for d in details)]
    )


def test_k_free_gets_a_note_and_no_symbol():
    assert diet.labels(None, "K-Free mléko", None) == []
    assert diet.note([], "K-Free mléko", None) == diet.K_FREE
    assert diet.note([LF], "K-Free mléko bez laktózy", None) is None
    assert diet.note([], "Mléko", None) is None


def _offer(name="Máslo test", shop="albert", price=22.9, start=TODAY, end=None, **extra):
    return {
        "shop": shop,
        "name": name,
        "detail": "250 g",
        "price": price,
        "valid_from": start.isoformat() if start else None,
        "valid_to": (end or TODAY + timedelta(days=6)).isoformat(),
        **extra,
    }


def _offers(items, source="kupi", fetched="2026-03-10T07:00:00+01:00"):
    return {"source": source, "fetched_at": fetched, "items": items}


def test_import_accepts_diet_and_price_without_card_and_old_payloads():
    data = validate.import_payload(
        {
            "offers": _offers(
                [
                    _offer(),  # old payload: no diet, no price without card
                    _offer("Chléb", diet=["gluten_free"], price_without_card=29.9),
                ]
            )
        }
    )
    old, new = data["offers"]["items"]
    assert old["diet"] == [] and old["price_without_card_h"] is None
    assert new["diet"] == [GF] and new["price_without_card_h"] == 2990


@pytest.mark.parametrize(
    ("extra", "field"),
    [
        ({"diet": ["vegan"]}, "offers.items.0.diet"),
        ({"diet": "gluten_free"}, "offers.items.0.diet"),
        ({"price_without_card": 0}, "offers.items.0.price_without_card"),
        ({"price_without_card": "x"}, "offers.items.0.price_without_card"),
    ],
)
def test_import_rejects_bad_diet_fields(extra, field):
    with pytest.raises(ShoppingError) as err:
        validate.import_payload({"offers": _offers([_offer(**extra)])})
    assert err.value.field == field


# --- schema v2 ------------------------------------------------------------------------------


def _columns(conn):
    return {r[1] for r in conn.execute("PRAGMA table_info(offers)")}


def test_migration_v2_backfills_and_downgrades(tmp_path):
    conn = sqlite3.connect(tmp_path / "m.db", isolation_level=None)
    assert store_mod.migrate(conn, 1) == 1
    insert = (
        "INSERT INTO offers(source, shop, name, name_fold, detail, price_h, kind)"
        " VALUES ('kupi', 'albert', ?, ?, ?, 1990, 'promo')"
    )
    conn.execute(insert, ("Chléb bez lepku", "chleb bez lepku", None))
    conn.execute(insert, ("Jogurt", "jogurt", "bez laktózy"))
    conn.execute(insert, ("Mléko se sníženým obsahem laktózy", "mleko", None))
    assert "diet" not in _columns(conn)

    assert store_mod.migrate(conn, 2) == 2
    assert {"diet", "price_without_card_h"} <= _columns(conn)
    rows = conn.execute("SELECT name, diet, price_without_card_h FROM offers ORDER BY id")
    assert list(rows) == [
        ("Chléb bez lepku", "gluten_free", None),
        ("Jogurt", "lactose_free", None),
        ("Mléko se sníženým obsahem laktózy", "", None),
    ]

    assert store_mod.downgrade(conn, 1) == 1
    assert "diet" not in _columns(conn) and "price_without_card_h" not in _columns(conn)
    assert conn.execute("SELECT COUNT(*) FROM offers").fetchone()[0] == 3  # rows survive
    assert store_mod.schema_version(conn) == 1
    assert store_mod.migrate(conn, 2) == 2  # and up again, backfilled again
    assert conn.execute("SELECT diet FROM offers WHERE id = 1").fetchone()[0] == "gluten_free"
    conn.close()


def test_failed_backfill_rolls_the_step_back(tmp_path):
    conn = sqlite3.connect(tmp_path / "m.db", isolation_level=None)
    store_mod.migrate(conn, 1)

    def broken(_conn):
        raise sqlite3.OperationalError("boom")

    with patch.dict(store_mod.BACKFILLS, {2: broken}), pytest.raises(sqlite3.OperationalError):
        store_mod.migrate(conn)
    assert store_mod.schema_version(conn) == 1
    assert "diet" not in _columns(conn)
    conn.close()


# --- listing --------------------------------------------------------------------------------


@pytest.fixture
def store(tmp_path):
    db = ShoppingStore(tmp_path / "homebrain" / "shopping.db").open()
    yield db
    db.close()


def _import(store, **payload):
    return store.import_data(validate.import_payload(payload))


def _receipt(rid, day, name, total, shop="albert", unit="ks", qty=1):
    return {
        "id": rid,
        "shop": shop,
        "store": "Testov, Dlouhá 1",
        "at": f"{day.isoformat()}T08:00:00",
        "total": total,
        "items": [{"name": name, "qty": qty, "unit": unit, "total": total}],
    }


def _bought(store, name, totals, start=1):
    """One receipt per day (``start``, ``start + 7`` … days ago) with ``name`` at ``totals``."""
    _import(
        store,
        receipts=[
            _receipt(
                f"t:{zlib.crc32(name.encode())}:{n}",
                TODAY - timedelta(days=start + 7 * n),
                name,
                total,
            )
            for n, total in enumerate(totals)
        ],
    )


def _count_prepare(monkeypatch):
    calls = []
    real = store_mod.tips.prepare

    def counted(data, today):
        calls.append(today)
        return real(data, today)

    monkeypatch.setattr(store_mod.tips, "prepare", counted)
    return calls


def test_listing_is_prepared_once_until_data_or_day_change(store, monkeypatch):
    """#300: paging, filters and the list reuse the prepared offers; a write or a new day do not."""
    calls = _count_prepare(monkeypatch)
    _import(store, offers=_offers([_offer("Rohlík"), _offer("Máslo")]))
    store.warm_offers(TODAY)
    assert store.offers(None, TODAY, view="all")["total"] == 2
    assert store.offers(None, TODAY, view="all", sort="name", text="maslo")["total"] == 1
    assert len(calls) == 1

    _import(store, offers=_offers([_offer("Rohlík"), _offer("Máslo"), _offer("Sýr")]))
    assert store.offers(None, TODAY, view="all")["total"] == 3
    assert len(calls) == 2

    # Another connection (a restored or repaired database) counts as a change too.
    other = sqlite3.connect(store._path)
    with other:
        other.execute("DELETE FROM offers WHERE name = 'Sýr'")
    other.close()
    assert store.offers(None, TODAY, view="all")["total"] == 2

    assert store.offers(None, TODAY + timedelta(days=400), view="all")["total"] == 0
    assert len(calls) == 4


def test_kept_offers_do_not_remember_the_list(store):
    """``on_list`` belongs to one query: it must not leak into the next one."""
    _import(store, offers=_offers([_offer("Rohlík")]))
    items = [{"uid": "u1", "summary": "Rohlík"}]
    flags = [store.offers(i, TODAY, view="all")["rows"][0]["on_list"] for i in (None, items, None)]
    assert flags == [False, True, False]


def test_paging_counts_and_no_expired(store):
    items = [_offer(f"Zboží {n:02d}", price=10 + n) for n in range(25)]
    items.append(_offer("Staré zboží", end=TODAY - timedelta(days=1), start=None))
    _import(store, offers=_offers(items))
    first = store.offers(None, TODAY, view="all", sort="name")
    assert first["total"] == 25 and first["offers_total"] == 25
    assert len(first["rows"]) == 20
    second = store.offers(None, TODAY, view="all", sort="name", page=1)
    assert [r["name"] for r in second["rows"]] == [f"Zboží {n}" for n in range(20, 25)]
    assert all("Staré" not in r["name"] for r in first["rows"] + second["rows"])
    big = store.offers(None, TODAY, view="all", page_size=100)
    assert len(big["rows"]) == 25
    # No discount is ever invented: the data has no regular price.
    assert not {"discount", "regular_price_h", "percent"} & set(first["rows"][0])


def test_text_is_accent_insensitive_and_shops_filter(store):
    _import(
        store,
        offers=_offers(
            [
                _offer("Máslo test", shop="albert"),
                _offer("Máslo test", shop="penny", price=24.9),
                _offer("Žervé", shop="albert"),
            ]
        ),
    )
    found = store.offers(None, TODAY, view="all", text="MASLO")
    assert [r["shop"] for r in found["rows"]] == ["albert", "penny"]
    assert found["counts"]["shops"] == {"albert": 1, "penny": 1}
    assert store.offers(None, TODAY, view="all", text="zerve")["total"] == 1
    penny = store.offers(None, TODAY, view="all", text="máslo", shops=["penny"])
    assert [r["price_h"] for r in penny["rows"]] == [2490]
    assert penny["counts"]["views"]["all"] == 1
    assert penny["counts"]["shops"] == {"albert": 1, "penny": 1}  # shop counts ignore shops


def test_views_sorting_and_flags(store):
    later = TODAY + timedelta(days=2)
    _import(
        store,
        offers=_offers(
            [
                _offer("Chléb bez lepku", price=49.9, end=TODAY + timedelta(days=1)),
                _offer(
                    "Mléko",
                    diet=["lactose_free"],
                    price=19.9,
                    needs_card=True,
                    price_without_card=25.9,
                ),
                _offer("Dezert bez lepku a laktózy", price=29.9, start=later),
                _offer("Rohlík", price=2.9),
            ]
        ),
    )
    result = store.offers(None, TODAY, view="all", sort="ending")
    assert result["rows"][0]["name"] == "Chléb bez lepku"
    assert result["counts"]["views"] == {
        "for_you": 3,
        "usual": 0,
        "gluten_free": 2,
        "lactose_free": 2,
        "soy_free": 0,
        "all": 4,
    }
    by_price = store.offers(None, TODAY, view="all", sort="price")
    assert [r["name"] for r in by_price["rows"]] == [
        "Rohlík",
        "Mléko",
        "Dezert bez lepku a laktózy",
        "Chléb bez lepku",
    ]
    milk = by_price["rows"][1]
    assert milk["needs_card"] and milk["price_without_card_h"] == 2590 and milk["diet"] == [LF]
    dessert = by_price["rows"][2]
    assert dessert["starts_later"] and dessert["diet"] == [GF, LF]
    gluten = store.offers(None, TODAY, view="gluten_free", sort="name")
    assert [r["name"] for r in gluten["rows"]] == ["Chléb bez lepku", "Dezert bez lepku a laktózy"]
    assert gluten["counts"]["shops"] == {"albert": 2}


def test_leaflet_status_reports_facts_only(store):
    _import(store, offers=_offers([_offer("A"), _offer("B", start=TODAY + timedelta(days=3))]))
    _import(
        store,
        offers=_offers(
            [_offer("C", shop="lidl", start=None, end=TODAY - timedelta(days=2))],
            source="lidl",
            fetched="2026-03-01T07:00:00+01:00",
        ),
    )
    leaflets = {s["source"]: s for s in store.offers(None, TODAY)["leaflets"]}
    assert leaflets["kupi"] == {
        "source": "kupi",
        "fetched_at": "2026-03-10T06:00:00Z",
        "valid_to": (TODAY + timedelta(days=6)).isoformat(),
        "valid": 1,
        "upcoming": 1,
        "shops": ["albert"],
        "stale": False,
    }
    assert leaflets["lidl"]["valid"] == 0 and leaflets["lidl"]["stale"] is True
    assert "reason" not in leaflets["lidl"]


# --- „Co kupujete“ ----------------------------------------------------------------------------


def test_usual_needs_three_days_a_sure_match_and_a_lower_unit_price(store):
    _bought(store, "Polotučné mléko 1 l", (24.9, 22.9, 26.9))  # median 24,90 Kč / l
    _import(
        store,
        offers=_offers(
            [
                _offer("Polotučné mléko", detail="1 l", price=17.9),
                _offer("Polotučné mléko", detail="1 l", shop="penny", price=27.9),  # dearer
            ]
        ),
    )
    result = store.offers(None, TODAY, view="usual")
    assert [r["shop"] for r in result["rows"]] == ["albert"]
    usual = result["rows"][0]["usual"]
    assert usual["price_h"] == 2490 and usual["saving_h"] == 700 and usual["days"] == 3
    assert usual["unit_price"] == {"value_h": 2490, "per": "l", "reason": None}
    assert result["has_receipts"] is True


def test_usual_compares_per_unit_across_package_sizes(store):
    _bought(store, "Jogurt bílý 150 g", (12.0, 12.0, 12.0))  # 80 Kč / kg
    _import(store, offers=_offers([_offer("Jogurt bílý", detail="500 g", price=35.0)]))
    usual = store.offers(None, TODAY, view="usual")["rows"][0]["usual"]
    assert usual["price_h"] == 4000 and usual["saving_h"] == 500


@pytest.mark.parametrize(("ahead", "shown"), [(0, True), (7, True), (8, False)])
def test_usual_takes_offers_starting_within_seven_days(store, ahead, shown):
    _bought(store, "Polotučné mléko 1 l", (24.9, 22.9, 26.9))
    start = TODAY + timedelta(days=ahead)
    offer = _offer("Polotučné mléko", detail="1 l", price=17.9, start=start)
    offer["valid_to"] = (start + timedelta(days=6)).isoformat()
    _import(store, offers=_offers([offer]))
    result = store.offers(None, TODAY, view="usual")
    assert result["total"] == (1 if shown else 0)
    everything = store.offers(None, TODAY, view="all")
    assert everything["total"] == 1  # a later offer stays in the other views
    assert (everything["rows"][0]["usual"] is not None) is shown


@pytest.mark.parametrize(
    ("detail", "size"),
    [
        ("90–150 g", None),
        ("90 až 150 g", None),
        ("90/150 g", None),
        ("od 100 g", None),
        ("150 g, 90 g", None),
        ("90 g, 150 g", None),
        ("0,5-1 l", None),
        ("90 a 150 g", None),
        ("90, 150 g", None),
        ("90,150 g", None),
        ("90 nebo 150 g", None),
        ("od 90 do 150 g", None),
        ("až 150 g", None),
        ("90+150 g", None),
        ("90\u2011150 g", None),
        ("90\u2212150 g", None),
        ("max 12 ks/osoba/den", ("kg", 0.12)),  # a limit; the name prints the size
        ("4× 80 ks", ("ks", 320.0)),
        ("F1 • 100 ks", ("ks", 100.0)),
        ("150 g", ("kg", 0.15)),
        ("4 × 150 g, 600 g", ("kg", 0.6)),
        ("65 g 100 g 30,62 Kč", ("kg", 0.065)),
        ("250 g • 100 g = 17,96 Kč", ("kg", 0.25)),
        ("1,5% - 1 l", ("l", 1.0)),
    ],
)
def test_range_or_several_sizes_have_no_unit_price(detail, size):
    parsed = sizes.parse_size("Jogurt test 120 g", detail)
    assert (parsed and (parsed["dim"], parsed["amount"])) == size


@pytest.mark.parametrize("detail", ["90–150 g", "150 g, 90 g", "90 g, 150 g", "90 a 150 g"])
def test_usual_excludes_a_range_whose_small_pack_is_dearer(store, detail):
    """25 Kč is 167 Kč/kg for 150 g but 278 Kč/kg for 90 g; usual is 200 Kč/kg."""
    _bought(store, "Jogurt test 150 g", [30.0, 30.0, 30.0])
    _import(store, offers=_offers([_offer("Jogurt test", price=25.0, detail=detail)]))
    assert store.offers([], TODAY, view="usual")["rows"] == []
    row = store.offers([], TODAY, view="all")["rows"][0]
    assert row["unit_price"]["reason"] == sizes.SIZE_UNKNOWN
    _import(store, offers=_offers([_offer("Jogurt test", price=25.0, detail="150 g")]))
    assert len(store.offers([], TODAY, view="usual")["rows"]) == 1  # one size is compared


def test_offers_without_one_certain_size_do_not_merge(store):
    _import(
        store,
        offers=_offers([_offer("Jogurt", detail="150 g, 90 g")], source="letaky-albert"),
    )
    _import(
        store,
        offers=_offers([_offer("Jogurt", detail="150 g, 400 g", diet=[LF])], source="letaky-kupi"),
    )
    rows = store.offers([], TODAY, view="all")["rows"]
    assert sorted((r["detail"], r["diet"]) for r in rows) == [
        ("150 g, 400 g", [LF]),
        ("150 g, 90 g", []),
    ]


def test_same_piece_count_with_another_weight_does_not_merge(store):
    small, big = _offer("Jogurt", detail="3 ks, 100 g"), _offer("Jogurt", detail="3 ks, 200 g")
    _import(store, offers=_offers([small], source="letaky-albert"))
    _import(store, offers=_offers([{**big, "diet": [LF]}], source="letaky-kupi"))
    rows = store.offers([], TODAY, view="all")["rows"]
    assert sorted((r["detail"], r["diet"]) for r in rows) == [
        ("3 ks, 100 g", []),
        ("3 ks, 200 g", [LF]),
    ]


def test_usual_excludes_fewer_than_three_days(store):
    _bought(store, "Polotučné mléko 1 l", (24.9, 24.9))
    _import(store, offers=_offers([_offer("Polotučné mléko", detail="1 l", price=17.9)]))
    assert store.offers(None, TODAY, view="usual")["total"] == 0


def test_usual_excludes_old_purchases(store):
    _bought(store, "Polotučné mléko 1 l", (24.9, 24.9, 24.9), start=170)  # two out of window
    _import(store, offers=_offers([_offer("Polotučné mléko", detail="1 l", price=17.9)]))
    assert store.offers(None, TODAY, view="usual")["total"] == 0


def test_usual_excludes_unknown_or_other_sizes(store):
    _bought(store, "Rohlík tukový", (3.9, 3.9, 3.9))  # no printed size
    _bought(store, "Čaj zelený 20 ks", (40.0, 40.0, 40.0))
    _import(
        store,
        offers=_offers(
            [
                _offer("Rohlík tukový", detail=None, price=1.9),
                _offer("Čaj zelený", detail="30 g", price=20.0),  # g vs ks: not comparable
            ]
        ),
    )
    assert store.offers(None, TODAY, view="usual")["total"] == 0


def test_usual_excludes_maybe_and_rejected_and_takes_confirmed(store):
    _bought(store, "Polotučné mléko 1 l", (24.9, 24.9, 24.9))
    _import(
        store,
        offers=_offers(
            [
                _offer("Polotučné mléko Modrý vrch", detail="1 l", price=17.9),  # maybe only
                _offer("Polotučné mléko", detail="1 l", shop="penny", price=18.9),  # sure
            ]
        ),
    )
    assert [r["shop"] for r in store.offers(None, TODAY, view="usual")["rows"]] == ["penny"]
    subject = "polotucne mleko"
    store.decide(subject, "o:albert:polotucne mleko modry vrch", "confirmed")
    store.decide(subject, "o:penny:polotucne mleko", "rejected")
    assert [r["shop"] for r in store.offers(None, TODAY, view="usual")["rows"]] == ["albert"]


def test_for_you_merges_groups_without_duplicates(store):
    _bought(store, "Mléko bez laktózy 1 l", (29.9, 29.9, 29.9))
    _import(
        store,
        offers=_offers(
            [
                _offer("Mléko bez laktózy", detail="1 l", price=21.9),  # usual + diet
                _offer("Těstoviny bez lepku", price=44.9),  # diet
                _offer("Rohlík", price=2.9),  # neither
            ]
        ),
    )
    result = store.offers(None, TODAY, view="for_you")
    assert [(r["name"], r["group"]) for r in result["rows"]] == [
        ("Mléko bez laktózy", "usual"),
        ("Těstoviny bez lepku", "diet"),
    ]
    assert result["counts"]["views"]["for_you"] == 2
    assert result["counts"]["views"]["usual"] == 1


def test_without_receipts_usual_is_empty_and_flagged(store):
    _import(store, offers=_offers([_offer("Mléko", price=19.9)]))
    result = store.offers(None, TODAY, view="usual")
    assert result["total"] == 0 and result["has_receipts"] is False


@pytest.mark.parametrize(
    ("summary", "labels", "expected"),
    [
        ("Těstoviny", [GF], "Těstoviny (bez lepku)"),
        ("Dezert", [GF, LF], "Dezert (bez lepku, bez laktózy)"),
        ("Mléko bez laktózy", [GF, LF], "Mléko bez laktózy (bez lepku)"),
        ("Chléb bez lepku", [GF], "Chléb bez lepku"),  # the name says it already
        ("Máslo", [], "Máslo"),
    ],
)
def test_item_text_keeps_the_label(summary, labels, expected):
    assert diet.item_text(summary, labels) == expected
    assert diet.item_labels(expected) == sorted(
        set(labels) | set(diet.from_wording(summary)), key=diet.DIETS.index
    )


@pytest.mark.parametrize(
    "name",
    [
        "Sušenky máslové, 150 g",
        "Jogurt jahoda a vanilka",
        "Smetana 30 % tuk.",
        "Kaše č. 3",
        "Těstoviny s omáčkou",
        "Sušenky máslové (bez lepku)",
    ],
)
def test_list_item_keeps_the_symbol_of_any_offer_name(name):
    text = diet.item_text(name, [GF])
    assert text.count("(bez lepku)") == 1
    assert diet.item_labels(text) == [GF]


def test_uncertain_name_with_a_bracket_gets_no_symbol_on_the_list():
    text = diet.item_text("Sušenky máslové (bez lepku)", [])
    assert text == "Sušenky máslové, bez lepku"
    assert diet.item_labels(text) == []


def test_labelled_list_item_is_still_on_list(store):
    _import(store, offers=_offers([_offer("Těstoviny", diet=["gluten_free"])]))
    items = [{"uid": "u1", "summary": diet.item_text("Těstoviny", [GF])}]
    result = store.offers(items, TODAY, view="all")
    assert result["rows"][0]["on_list"] is True
    assert result["list"]["items"][0]["diet"] == [GF]


def test_on_list_and_list_diet_from_text(store):
    _import(store, offers=_offers([_offer("Máslo test"), _offer("Mléko polotučné")]))
    items = [
        {"uid": "u1", "summary": "2x máslo test"},
        {"uid": "u2", "summary": "Chléb bez lepku"},
        {"uid": "u3", "summary": "Mléko"},
    ]
    result = store.offers(items, TODAY, view="all", sort="name")
    assert {r["name"]: r["on_list"] for r in result["rows"]} == {
        "Máslo test": True,
        "Mléko polotučné": False,  # a maybe match is not „already on the list“
    }
    assert result["list"]["available"] is True
    assert [i["diet"] for i in result["list"]["items"]] == [[], [GF], []]
    assert store.offers(None, TODAY)["list"] == {"available": False, "items": []}


# --- WS: offers, list add / undo, roles ----------------------------------------------------


@pytest.fixture
def todo(hass: HomeAssistant):
    """A synthetic todo list with add / remove; ``state["fail"]`` makes every call fail."""
    state = {
        "fail": False,
        "items": [{"uid": "u1", "summary": "Rohlík", "status": "needs_action"}],
        "next": 10,
    }

    def _check():
        if state["fail"]:
            raise HomeAssistantError("todo unavailable")

    async def get_items(call: ServiceCall):
        _check()
        items = [{**i, "status": i.get("status") or "needs_action"} for i in state["items"]]
        return {TODO: {"items": items}}

    async def add_item(call: ServiceCall):
        _check()
        state["next"] += 1
        state["items"].append(
            {"uid": f"u{state['next']}", "summary": call.data["item"], "status": "needs_action"}
        )

    async def remove_item(call: ServiceCall):
        _check()
        gone = set(call.data["item"])
        state["items"] = [i for i in state["items"] if i["uid"] not in gone]

    async def update_item(call: ServiceCall):
        _check()
        uid = call.data["item"]
        for item in state["items"]:
            if item["uid"] != uid:
                continue
            if "rename" in call.data:
                item["summary"] = call.data["rename"]
            if "status" in call.data:
                item["status"] = call.data["status"]
            return
        raise HomeAssistantError("not found")

    hass.services.async_register(
        "todo", "get_items", get_items, supports_response=SupportsResponse.ONLY
    )
    hass.services.async_register("todo", "add_item", add_item)
    hass.services.async_register("todo", "remove_item", remove_item)
    hass.services.async_register("todo", "update_item", update_item)
    registry = er.async_get(hass)
    if registry.async_get(TODO) is None:
        registry.async_get_or_create(
            "todo", "shopping_list", "test_list", suggested_object_id="test_list"
        )
    hass.states.async_set(TODO, "1", {"friendly_name": "Seznam test"})

    # shopping_list move: insert immediately after previous_uid (or at 0). Completed items
    # stay in the stored order; two overlapping moves still keep every uid once.
    class _ListEntity:
        supported_features = (
            TodoListEntityFeature.CREATE_TODO_ITEM
            | TodoListEntityFeature.DELETE_TODO_ITEM
            | TodoListEntityFeature.UPDATE_TODO_ITEM
            | TodoListEntityFeature.MOVE_TODO_ITEM
        )

        async def async_move_todo_item(self, uid: str, previous_uid: str | None = None) -> None:
            _check()
            if uid == previous_uid:
                return
            items = state["items"]
            index = {item["uid"]: i for i, item in enumerate(items)}
            if uid not in index:
                raise HomeAssistantError("not found")
            if previous_uid and previous_uid not in index:
                raise HomeAssistantError("not found")
            dst = index[previous_uid] + 1 if previous_uid else 0
            src = index[uid]
            moved = items.pop(src)
            if dst > src:
                dst -= 1
            items.insert(dst, moved)

    class _Platform:
        """Stand-in entity platform so the public registry lookup finds the mock list."""

        def __init__(self, entity: _ListEntity) -> None:
            self.entities = {TODO: entity}

    entity = _ListEntity()
    state["entity"] = entity
    hass.data.setdefault(DATA_ENTITY_PLATFORM, {})["shopping_list"] = [_Platform(entity)]
    return state


@pytest.fixture
async def setup(hass: HomeAssistant, tmp_path):
    entry = MockConfigEntry(
        domain=DOMAIN, data={}, options={"bindings": {"family": {"family_todo_shared": TODO}}}
    )
    entry.add_to_hass(hass)
    with (
        patch.object(sws, "shopping_db_path", return_value=tmp_path / "hb" / "shopping.db"),
        patch.object(rws, "recipes_db_path", return_value=tmp_path / "hb" / "recipes.db"),
    ):
        assert await async_setup_component(hass, DOMAIN, {})
        await hass.async_block_till_done()
        yield entry
        await sws.async_close_store(hass)
        await rws.async_close_store(hass)


async def _call(client, **msg):
    await client.send_json_auto_id(msg)
    reply = await client.receive_json()
    while reply["type"] == "event":
        reply = await client.receive_json()
    return reply


async def test_offers_ws_with_and_without_the_list(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    day = dt_util.now().date()
    offer = {**_offer("Rohlík", start=day, end=day + timedelta(days=3)), "detail": None}
    assert (await _call(client, type="homebrain/shopping/import", offers=_offers([offer])))[
        "success"
    ]
    reply = await _call(client, type="homebrain/shopping/offers", view="all")
    assert reply["success"], reply
    assert reply["result"]["rows"][0]["on_list"] is True
    assert reply["result"]["list"]["available"] is True
    assert reply["result"]["list"]["can_move"] is True
    assert reply["result"]["list"]["items"][0]["done"] is False

    todo["fail"] = True
    reply = await _call(client, type="homebrain/shopping/offers", view="all")
    assert reply["success"] and reply["result"]["total"] == 1
    assert reply["result"]["list"] == {"available": False, "items": [], "can_move": False}

    too_big = await _call(client, type="homebrain/shopping/offers", page_size=101)
    assert not too_big["success"]
    bad_view = await _call(client, type="homebrain/shopping/offers", view="cheap")
    assert not bad_view["success"]


async def test_import_prepares_the_listing_ahead(hass, setup, todo, hass_ws_client, monkeypatch):
    """#300: after an import the first person opening the page does not wait."""
    calls = _count_prepare(monkeypatch)
    client = await hass_ws_client(hass)
    day = dt_util.now().date()
    offer = _offer("Rohlík", start=day, end=day + timedelta(days=3))
    assert (await _call(client, type="homebrain/shopping/import", offers=_offers([offer])))[
        "success"
    ]
    await hass.async_block_till_done(wait_background_tasks=True)
    assert len(calls) == 1
    reply = await _call(client, type="homebrain/shopping/offers", view="all")
    assert reply["result"]["total"] == 1
    assert len(calls) == 1


async def test_failed_warm_up_is_harmless(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    day = dt_util.now().date()
    offer = _offer("Rohlík", start=day, end=day + timedelta(days=3))
    with patch.object(ShoppingStore, "warm_offers", side_effect=RuntimeError):
        reply = await _call(client, type="homebrain/shopping/import", offers=_offers([offer]))
        await hass.async_block_till_done(wait_background_tasks=True)
    assert reply["success"]
    assert (await _call(client, type="homebrain/shopping/offers", view="all"))["success"]


async def test_add_returns_uid_and_undo_removes_only_it(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    added = await _call(client, type="homebrain/shopping/list/add", summary="Máslo bez laktózy")
    assert added["success"], added
    uid = added["result"]["uid"]
    assert added["result"] == {"uid": "u11", "summary": "Máslo bez laktózy", "diet": [LF]}
    assert [i["summary"] for i in todo["items"]] == ["Rohlík", "Máslo bez laktózy"]

    foreign = await _call(client, type="homebrain/shopping/list/undo", uid="u1")
    assert foreign["error"]["code"] == "not_found"
    assert len(todo["items"]) == 2

    undone = await _call(client, type="homebrain/shopping/list/undo", uid=uid)
    assert undone["success"]
    assert [i["uid"] for i in todo["items"]] == ["u1"]
    again = await _call(client, type="homebrain/shopping/list/undo", uid=uid)
    assert again["error"]["code"] == "not_found"


async def test_add_keeps_the_label_and_undo_still_works(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    added = await _call(
        client, type="homebrain/shopping/list/add", summary="Těstoviny", diet=["gluten_free"]
    )
    assert added["success"], added
    assert added["result"]["summary"] == "Těstoviny (bez lepku)"
    assert added["result"]["diet"] == [GF]
    assert todo["items"][-1]["summary"] == "Těstoviny (bez lepku)"
    undone = await _call(client, type="homebrain/shopping/list/undo", uid=added["result"]["uid"])
    assert undone["success"]
    assert [i["summary"] for i in todo["items"]] == ["Rohlík"]
    bad = await _call(client, type="homebrain/shopping/list/add", summary="X", diet=["vegan"])
    assert not bad["success"]


async def test_undo_expires_after_ten_minutes(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    with patch.object(sws.time, "monotonic", return_value=1000.0):
        uid = (await _call(client, type="homebrain/shopping/list/add", summary="Máslo"))["result"][
            "uid"
        ]
    with patch.object(sws.time, "monotonic", return_value=1000.0 + 601):
        late = await _call(client, type="homebrain/shopping/list/undo", uid=uid)
    assert late["error"]["code"] == "not_found"
    assert any(i["uid"] == uid for i in todo["items"])


async def test_undo_by_another_user_is_rejected(
    hass, setup, todo, hass_ws_client, hass_read_only_user, hass_read_only_access_token
):
    options = {**setup.options, "roles": {hass_read_only_user.id: "adult"}}
    hass.config_entries.async_update_entry(setup, options=options)
    owner = await hass_ws_client(hass)
    uid = (await _call(owner, type="homebrain/shopping/list/add", summary="Máslo"))["result"]["uid"]
    other = await hass_ws_client(hass, hass_read_only_access_token)
    reply = await _call(other, type="homebrain/shopping/list/undo", uid=uid)
    assert reply["error"]["code"] == "not_found"
    assert any(i["uid"] == uid for i in todo["items"])


async def test_failing_or_missing_list(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    todo["fail"] = True
    reply = await _call(client, type="homebrain/shopping/list/add", summary="Máslo")
    assert reply["error"]["code"] == "service_failed"
    todo["fail"] = False
    hass.states.async_remove(TODO)
    reply = await _call(client, type="homebrain/shopping/list/add", summary="Máslo")
    assert reply["error"]["code"] == "not_configured"
    reply = await _call(client, type="homebrain/shopping/offers")
    assert reply["success"] and reply["result"]["list"]["available"] is False


async def test_failing_undo_keeps_the_record(hass, setup, todo, hass_ws_client):
    client = await hass_ws_client(hass)
    uid = (await _call(client, type="homebrain/shopping/list/add", summary="Máslo"))["result"][
        "uid"
    ]
    todo["fail"] = True
    reply = await _call(client, type="homebrain/shopping/list/undo", uid=uid)
    assert reply["error"]["code"] == "service_failed"
    todo["fail"] = False
    assert (await _call(client, type="homebrain/shopping/list/undo", uid=uid))["success"]


TIPS = {
    "homebrain/shopping/offers",
    "homebrain/shopping/list/add",
    "homebrain/shopping/list/undo",
    "homebrain/shopping/list/update",
    "homebrain/shopping/list/remove",
    "homebrain/shopping/list/clear_done",
    "homebrain/shopping/list/move",
}


@pytest.mark.parametrize(
    ("role", "overrides", "expected"),
    [
        ("adult", None, TIPS),
        # Child, kiosk and guest see no change (#291): no command of this page, ever.
        ("child", None, set()),
        ("kiosk", None, set()),
        ("custom", None, set()),
        ("guest", None, set()),
        ("child", {"shopping": "full"}, set()),
        ("kiosk", {"shopping": "full", "family": "full"}, set()),
        ("guest", {"shopping": "full"}, set()),
        ("custom", {"shopping": "full"}, set()),
        ("adult", {"shopping": "read"}, {"homebrain/shopping/offers"}),
        ("adult", {"shopping": "none"}, set()),
    ],
)
def test_roles(role, overrides, expected):
    assert {c for c in role_ws_commands(role, overrides) if c in TIPS} == expected


@pytest.mark.parametrize("role", ["child", "kiosk", "guest"])
def test_menu_entry_only_for_adults(role):
    assert "shopping" not in visible_modules(role)
    assert "shopping" in visible_modules("adult")


async def test_child_gets_no_page_over_ws(hass, setup, todo, hass_ws_client, hass_admin_user):
    hass_admin_user.groups = []
    options = {**setup.options, "roles": {hass_admin_user.id: "child"}}
    hass.config_entries.async_update_entry(setup, options=options)
    client = await hass_ws_client(hass)
    reply = await _call(client, type="homebrain/shopping/offers")
    assert reply["error"]["code"] == "unauthorized"
    add = await _call(client, type="homebrain/shopping/list/add", summary="Máslo")
    assert add["error"]["code"] == "unauthorized"
    # Rodina's list stays as it was.
    assert "homebrain/family/shopping/add" in role_ws_commands("child")
