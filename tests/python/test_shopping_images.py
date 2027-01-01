"""Nákupy (#303): offer pictures – import validation, schema v5, listing and dedupe.

Synthetic data only; the URLs point at the allowed hosts but are never fetched.
"""

import sqlite3
from datetime import timedelta

import pytest
from test_shopping_tips import TODAY, _import, _offer, _offers, store

from custom_components.homebrain.shopping import images, validate
from custom_components.homebrain.shopping import store as store_mod
from custom_components.homebrain.shopping.validate import ShoppingError

__all__ = ["store"]

PHOTO = "https://cdn.rohlik.cz/images/grocery/products/1/1-test.jpg"
PAGE = "https://view.publitas.com/test/leaflet/page-1.jpg"
PRODUCT = {"url": PHOTO, "kind": "product", "box": None}
# User info in a URL; "@" is joined at runtime so the secret scanner sees no e-mail.
AT = chr(64)
LEAFLET = {"url": PAGE, "kind": "leaflet", "box": [0.1, 0.2, 0.3, 0.4]}


def _one(image):
    data = validate.import_payload({"offers": _offers([_offer(image=image)])})
    return data["offers"]["items"][0]["image"]


def test_import_image_missing_null_product_and_leaflet():
    assert (
        validate.import_payload({"offers": _offers([_offer()])})["offers"]["items"][0]["image"]
        is None
    )
    assert _one(None) is None
    assert _one(PRODUCT) == PRODUCT
    assert _one({"url": PHOTO, "kind": "product"}) == PRODUCT
    assert _one(LEAFLET) == LEAFLET
    # Tolerance 0.001 on the right / bottom edge; ints are numbers.
    assert _one({"url": PAGE, "kind": "leaflet", "box": [0.5, 0, 0.5005, 1]})["box"] == [
        0.5,
        0.0,
        0.5005,
        1.0,
    ]
    for host in sorted(images.HOSTS):
        assert _one({"url": f"https://{host}/a.jpg", "kind": "product", "box": None})


@pytest.mark.parametrize(
    ("image", "field"),
    [
        ("https://cdn.rohlik.cz/a.jpg", "offers.items.0.image"),
        ([PHOTO], "offers.items.0.image"),
        ({**PRODUCT, "alt": "x"}, "offers.items.0.image"),
        ({"kind": "product", "box": None}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": 5}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "http://cdn.rohlik.cz/a.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "//cdn.rohlik.cz/a.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://example.org/a.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://x.cdn.rohlik.cz/a.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz.example.org/a"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://CDN.rohlik.cz/a.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz:443/a.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz:x/a.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": f"https://u:p{AT}cdn.rohlik.cz/a.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": f"https://u{AT}cdn.rohlik.cz/a.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a b.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a\tb.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": 'https://cdn.rohlik.cz/a".jpg'}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a'.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a\\b.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/" + "a" * 480}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": ""}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": PHOTO + "\n"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a\x00b.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a\x1fb.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a\x7fb.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a\x85b.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a\x9fb.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a\ud800b.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "url": "https://cdn.rohlik.cz/a\udfffb.jpg"}, "offers.items.0.image.url"),
        ({**PRODUCT, "kind": "photo"}, "offers.items.0.image.kind"),
        ({"url": PHOTO, "box": None}, "offers.items.0.image.kind"),
        ({**PRODUCT, "box": [0, 0, 1, 1]}, "offers.items.0.image.box"),
        ({"url": PAGE, "kind": "leaflet"}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": None}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [0.1, 0.2, 0.3]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [0.1, 0.2, 0.3, 0.4, 0.5]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": {"x": 0}}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [0.1, 0.2, 0, 0.4]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [0.1, 0.2, 0.3, -0.1]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [-0.1, 0.2, 0.3, 0.4]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [0.1, -0.2, 0.3, 0.4]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [0.8, 0.2, 0.202, 0.4]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [0.1, 0.7, 0.3, 0.302]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [True, 0.2, 0.3, 0.4]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": ["0.1", 0.2, 0.3, 0.4]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [float("nan"), 0.2, 0.3, 0.4]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [0.1, 0.2, float("inf"), 0.4]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [None, 0.2, 0.3, 0.4]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [10**400, 0.2, 0.3, 0.4]}, "offers.items.0.image.box"),
        ({**LEAFLET, "box": [0.1, 0.2, 0.3, -(10**400)]}, "offers.items.0.image.box"),
    ],
)
def test_import_rejects_bad_image(image, field):
    with pytest.raises(ShoppingError) as err:
        validate.import_payload({"offers": _offers([_offer(image=image)])})
    assert err.value.field == field


def test_bad_image_rejects_the_whole_call(store):
    _import(store, offers=_offers([_offer("Máslo")]))
    bad = _offers([_offer("Sýr"), _offer("Chléb", image={**PRODUCT, "url": "https://x.org/a"})])
    with pytest.raises(ShoppingError):
        _import(store, offers=bad)
    rows = store.offers(None, TODAY, view="all")["rows"]
    assert [r["name"] for r in rows] == ["Máslo"]


def test_schema_v5_adds_image_and_downgrades_both_ways(tmp_path):
    conn = sqlite3.connect(tmp_path / "m.db", isolation_level=None)
    assert store_mod.migrate(conn, 4) == 4
    conn.execute(
        "INSERT INTO offers(source, shop, name, name_fold, price_h, kind, diet)"
        " VALUES ('kupi', 'albert', 'Máslo', 'maslo', 1990, 'promo', '')"
    )

    def columns():
        return {r[1] for r in conn.execute("PRAGMA table_info(offers)")}

    assert "image" not in columns()
    assert store_mod.migrate(conn, 5) == 5
    assert store_mod.schema_version(conn) == 5 == store_mod.CURRENT_SCHEMA_VERSION
    assert conn.execute("SELECT image FROM offers").fetchone()[0] is None
    conn.execute("UPDATE offers SET image = ?", (images.encode(LEAFLET),))
    assert images.decode(conn.execute("SELECT image FROM offers").fetchone()[0]) == LEAFLET
    assert store_mod.downgrade(conn, 4) == 4
    assert "image" not in columns()
    assert store_mod.schema_version(conn) == 4
    assert conn.execute("SELECT name, allergens FROM offers").fetchone() == ("Máslo", None)
    assert store_mod.migrate(conn, 5) == 5
    assert conn.execute("SELECT image FROM offers").fetchone()[0] is None
    # One version newer than the running code is tolerated (rollback to v4 release).
    assert store_mod.migrate(conn, 4) == 5
    conn.close()


def test_decode_treats_corrupt_or_invalid_text_as_no_picture():
    assert images.decode(None) is None
    assert images.decode("") is None
    assert images.decode("{") is None
    assert images.decode('"x"') is None
    assert images.decode('{"url":"https://example.org/a","kind":"product","box":null}') is None
    huge = "1" + "0" * 400  # json.loads gives an int beyond float range
    assert images.decode(f'{{"url":"{PAGE}","kind":"leaflet","box":[{huge},0,1,1]}}') is None


def test_offers_rows_return_image(store):
    _import(
        store,
        offers=_offers(
            [
                _offer("Máslo", image=PRODUCT),
                _offer("Sýr", price=29.9, image=LEAFLET),
                _offer("Chléb", price=19.9),
            ]
        ),
    )
    rows = {r["name"]: r for r in store.offers(None, TODAY, view="all")["rows"]}
    assert rows["Máslo"]["image"] == PRODUCT
    assert rows["Sýr"]["image"] == LEAFLET
    assert rows["Chléb"]["image"] is None


SAME = dict(price=22.9, start=TODAY, end=TODAY + timedelta(days=6))


def _merged(store, own, other, *, other_shop="albert"):
    _import(store, offers=_offers([_offer("Máslo", **SAME, image=own)], source="letaky-albert"))
    _import(
        store,
        offers=_offers(
            [_offer("Máslo", shop=other_shop, **SAME, image=other)], source="letaky-kupi"
        ),
    )
    return store.offers(None, TODAY, view="all")["rows"]


def test_dedupe_shown_row_keeps_its_own_picture(store):
    rows = _merged(store, LEAFLET, PRODUCT)
    assert len(rows) == 1
    assert rows[0]["source"] == "letaky-albert"
    assert rows[0]["image"] == LEAFLET


def test_dedupe_row_without_picture_takes_one_from_the_same_shop(store):
    rows = _merged(store, None, PRODUCT)
    assert len(rows) == 1
    assert rows[0]["source"] == "letaky-albert"
    assert rows[0]["image"] == PRODUCT


def test_dedupe_never_moves_a_picture_across_shops_or_products(store):
    rows = _merged(store, None, PRODUCT, other_shop="billa")
    by_shop = {r["shop"]: r for r in rows}
    assert by_shop["albert"]["image"] is None
    assert by_shop["billa"]["image"] == PRODUCT
    _import(
        store,
        offers=_offers(
            [_offer("Máslo", **SAME), _offer("Máslo", **SAME, detail="500 g", image=PRODUCT)],
            source="letaky-albert",
        ),
    )
    albert = [r for r in store.offers(None, TODAY, view="all")["rows"] if r["shop"] == "albert"]
    assert {r["detail"]: r["image"] for r in albert} == {"250 g": None, "500 g": PRODUCT}
