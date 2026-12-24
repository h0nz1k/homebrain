"""Coffee catalogue persistence, rules and integration boundaries."""

import json
import sqlite3
from datetime import UTC, date, datetime
from io import BytesIO
from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.setup import async_setup_component
from PIL import Image
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.coffee.domain import (
    TASTE_DEFAULTS,
    TASTE_VALUES,
    CoffeeError,
    coffee_fields,
    expiry_status,
    prague_today,
)
from custom_components.homebrain.coffee.lookup import _label_fields, _page_fields, run_lookup
from custom_components.homebrain.coffee.store import CoffeeStore
from custom_components.homebrain.coffee.websocket import async_get_store
from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.product_image import to_webp, to_webp_full
from custom_components.homebrain.product_lookup import LookupError
from custom_components.homebrain.safe_fetch import SafeFetcher

NOW = datetime(2026, 4, 30, 22, 5, tzinfo=UTC)


@pytest.fixture
def store(tmp_path):
    db = CoffeeStore(tmp_path / "coffee.db", lambda: NOW).open()
    yield db
    db.close()


def test_migration_reopen_and_too_new(store):
    path = store.path
    store.close()
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT version FROM schema_version").fetchone() == (1,)
    assert store.open().list() == []
    store.close()
    with sqlite3.connect(path) as db:
        db.execute("UPDATE schema_version SET version=999")
    with pytest.raises(CoffeeError, match="SCHEMA_UNSUPPORTED"):
        store.open()


def test_packages_and_replay_are_transactional(store):
    with pytest.raises(CoffeeError, match="INVALID_FIELD"):
        store.write(
            "create", "create-invalid", coffee={"name": "Ukázková směs"}, packages={"count": 101}
        )
    assert store.list() == store.events() == []
    payload = {
        "coffee": {"name": "Ukázková směs", "defaultWeightG": 250},
        "packages": {"count": 3, "bestBefore": "2026-05"},
    }
    created = store.write("create", "create-demo", **payload)
    assert len({p["id"] for p in created["coffee"]["packages"]}) == 3
    assert {p["bestBeforePrecision"] for p in created["coffee"]["packages"]} == {"month"}
    assert store.write("create", "create-demo", **payload) == {**created, "replayed": True}
    assert len(store.events()) == 1
    for sql in ("UPDATE event SET action='undo'", "DELETE FROM event"):
        with pytest.raises(sqlite3.IntegrityError, match="append-only"):
            store.connection.execute(sql)
        store.connection.rollback()


def _bag(store):
    coffee = store.write("create", "create-bag", coffee={"name": "Ukázková směs"}, packages={})[
        "coffee"
    ]
    return {"coffee_id": coffee["id"], "package_id": coffee["packages"][0]["id"]}


@pytest.mark.parametrize(
    ("opened", "action", "state"),
    [
        (False, "open_package", "opened"),
        (False, "finish_package", "finished"),
        (True, "finish_package", "finished"),
    ],
)
def test_legal_transitions_and_undo(store, opened, action, state):
    bag = _bag(store)
    if opened:
        store.write("open_package", "open-before", **bag)
    result = store.write(action, "transition", **bag)
    package = result["coffee"]["packages"][0]
    assert package["state"] == state
    assert package["openedOn" if state == "opened" else "finishedOn"] == "2026-05-01"
    updated = store.write("update_package", "edit-price", changes={"priceCzk": 200}, **bag)
    assert updated["coffee"]["packages"][0]["priceCzk"] == 200
    undone = store.write("undo", "undo-demo", event_id=result["eventId"], **bag)
    assert undone["coffee"]["packages"][0]["state"] == ("opened" if opened else "sealed")
    assert undone["coffee"]["packages"][0]["priceCzk"] == 200
    with pytest.raises(CoffeeError, match="NOTHING_TO_UNDO"):
        store.write("undo", "undo-stale", event_id=result["eventId"], **bag)
    deleted = store.write("delete_package", "delete-demo", **bag)
    assert deleted["coffee"]["packages"] == []
    assert store.events()[0]["action"] == "delete_package"


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("open_package", "open_package"),
        ("finish_package", "open_package"),
        ("finish_package", "finish_package"),
    ],
)
def test_illegal_transitions(store, first, second):
    bag = _bag(store)
    store.write(first, "first-transition", **bag)
    with pytest.raises(CoffeeError, match="ILLEGAL_TRANSITION"):
        store.write(second, "second-transition", **bag)


def test_transition_dates_can_be_corrected_in_order(store):
    bag = _bag(store)
    store.write("open_package", "open-dated", date="2026-04-20", **bag)
    with pytest.raises(CoffeeError, match="INVALID_DATE_ORDER"):
        store.write("finish_package", "finish-dated", date="2026-04-19", **bag)
    result = store.write("finish_package", "finish-dated", date="2026-04-20", **bag)
    assert result["coffee"]["packages"][0]["finishedOn"] == "2026-04-20"


@pytest.mark.parametrize(
    ("best", "today", "status"),
    [
        (None, "2026-05-01", "unknown"),
        ("2026-04", "2026-04-30", "soon"),
        ("2026-04", "2026-05-01", "expired"),
        ("2026-06-30", "2026-05-01", "soon"),
        ("2026-07-01", "2026-05-01", "ok"),
        ("2026-02-28", "2026-03-01", "expired"),
    ],
)
def test_expiry_boundaries(best, today, status):
    assert expiry_status(best, date.fromisoformat(today)) == status


def test_prague_civil_date():
    assert prague_today(NOW).isoformat() == "2026-05-01"
    assert prague_today(NOW.replace(hour=21, minute=59)).isoformat() == "2026-04-30"


async def _send(client, action, **payload):
    await client.send_json_auto_id({"type": f"homebrain/{action}", **payload})
    return await client.receive_json()


async def test_lookup_and_unload(hass, hass_ws_client):
    entry = MockConfigEntry(domain=DOMAIN, data={})
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_ws_client(hass)
    store = await async_get_store(hass)
    product = {"product_name": "Ukázková směs", "brands": "Pražírna Vzor"}
    with patch("custom_components.homebrain.coffee.lookup.off_product", return_value=product):
        reply = await _send(client, "coffee/lookup", ean="2000000000008")
    assert reply["result"]["proposals"][0]["fields"]["name"] == "Ukázková směs"
    assert await hass.async_add_executor_job(store.list) == []
    assert await hass.async_add_executor_job(store.events) == []
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert store.db is None


async def test_setup_failure_isolated(hass, hass_ws_client):
    MockConfigEntry(domain=DOMAIN, data={}).add_to_hass(hass)
    with patch(
        "custom_components.homebrain.coffee_ws.async_get_store",
        side_effect=CoffeeError("SCHEMA_UNSUPPORTED"),
    ):
        assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_ws_client(hass)
    assert (await _send(client, "coffee/list"))["error"]["code"] == "module_unavailable"
    assert (await _send(client, "wine/list"))["success"]


async def test_photo_proposal_calls_ai_task_directly_and_removes_attachment(hass):
    """The confirmed HA task can inspect a temporary image without modifying stock."""
    from base64 import b64encode  # noqa: PLC0415
    from types import SimpleNamespace  # noqa: PLC0415

    # patch() resolves its target by importing it and reports any ImportError as a misleading
    # AttributeError; import explicitly so a missing ai_task requirement names itself.
    import homeassistant.components.ai_task  # noqa: PLC0415,F401

    from custom_components.homebrain.label_photo import label_photos  # noqa: PLC0415

    async def generate(_hass, **options):
        [attachment] = options["attachments"]
        token = attachment["media_content_id"].rsplit("/", 1)[1]
        assert "bestBefore" in options["instructions"]
        path, mime, _ = label_photos(hass)[token]
        assert mime == "image/png"
        assert await hass.async_add_executor_job(path.is_file)
        files.append(path)
        return SimpleNamespace(
            as_dict=lambda: {
                "data": {"name": "Ukázková směs", "bestBefore": "2026-06", "roastedOn": "nečitelné"}
            }
        )

    files = []
    hass.config.components.add("ai_task")
    with (
        patch("custom_components.homebrain.coffee.lookup.ai_entity", return_value="demo"),
        patch("homeassistant.components.ai_task.async_generate_data", side_effect=generate),
        patch.object(type(hass.services), "async_call") as service,
    ):
        result = await run_lookup(hass, None, {"photo": b64encode(b"\x89PNGdemo").decode()})
    assert result["proposals"][0]["fields"]["bestBefore"] == "2026-06"
    assert result["proposals"][0]["fields"]["roastedOn"] is None
    assert not label_photos(hass)
    assert not await hass.async_add_executor_job(files[0].is_file)
    service.assert_not_called()


def test_duplicate_checks_are_in_the_write_transaction(store):
    original = {"name": "Ukázková směs", "brand": "Pražírna Vzor", "ean": "2000000000008"}
    store.write("create", "create-original", coffee=original)
    for coffee in (
        {"name": "Jiný název", "ean": original["ean"]},
        {"name": "Ukazkova smes", "brand": "Prazirna Vzor"},
    ):
        with pytest.raises(CoffeeError, match="DUPLICATE_COFFEE"):
            store.write("create", "create-duplicate", coffee=coffee, packages={"count": 2})
    assert len(store.list()) == len(store.events()) == 1


async def test_photo_create_is_idempotent_and_signs_both_paths(hass, hass_ws_client, hass_client):
    from base64 import b64encode  # noqa: PLC0415

    def label():
        raw = BytesIO()
        Image.new("RGB", (900, 1100), "#e8d9c1").save(raw, "PNG")
        return b64encode(raw.getvalue()).decode()

    assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_ws_client(hass)
    payload = {
        "coffee": {"name": "Ukázková směs"},
        "packages": {"count": 2},
        "source_operation_id": "create-with-photo",
        "photo": await hass.async_add_executor_job(label),
    }
    result = (await _send(client, "coffee/create", **payload))["result"]
    replay = (await _send(client, "coffee/create", **payload))["result"]
    assert replay["replayed"] and replay["coffee"]["id"] == result["coffee"]["id"]
    image = result["coffee"]["image"]
    assert image["id"] == replay["coffee"]["image"]["id"]
    assert image["sourceUrl"] is None
    thumb, full = image["url"], image["fullUrl"]
    assert "/thumb?authSig=" in thumb and "/full?authSig=" in full
    http = await hass_client()
    for url in (thumb, full):
        response = await http.get(url, headers={"Authorization": ""})
        assert response.status == 200 and response.content_type == "image/webp"
    assert len(result["coffee"]["packages"]) == 2


@pytest.mark.parametrize("field", TASTE_VALUES)
def test_taste_values(store, field):
    for value in (0.5, 5.5, 2.25, True, "2"):
        with pytest.raises(CoffeeError, match="INVALID_FIELD") as error:
            coffee_fields({"name": "Vzorek", field: value})
        assert error.value.field == field
    assert coffee_fields({"name": "Vzorek", field: None})[field] is None
    coffee = store.write("create", "taste-create", coffee={"name": "Vzorek", field: 1.5})["coffee"]
    assert store.get(coffee["id"])[field] == 1.5
    updated = store.write("update", "taste-clear", coffee_id=coffee["id"], changes={field: None})
    assert updated["coffee"][field] is None
    assert store.events(coffee["id"])[0]["before"][field] == 1.5


def test_rating_and_note_update_independently(store):
    """The panel saves stars and the note separately (#273): each partial update keeps the other."""
    coffee = store.write(
        "create", "rate-create", coffee={"name": "Vzorek", "rating": 0, "note": "Jemná"}
    )["coffee"]
    rated = store.write("update", "rate-stars", coffee_id=coffee["id"], changes={"rating": 3.5})
    assert rated["coffee"]["rating"] == 3.5 and rated["coffee"]["note"] == "Jemná"
    noted = store.write("update", "rate-note", coffee_id=coffee["id"], changes={"note": "Hořká"})
    assert noted["coffee"]["rating"] == 3.5 and noted["coffee"]["note"] == "Hořká"
    cleared = store.write("update", "rate-clear", coffee_id=coffee["id"], changes={"rating": None})
    assert store.get(coffee["id"])["rating"] is None
    assert cleared["coffee"]["note"] == "Hořká"


@pytest.mark.parametrize("source", ["producer", "retailer", "own", None])
def test_taste_source(source):
    assert coffee_fields({"name": "Vzorek", "tasteSource": source})["tasteSource"] == source
    with pytest.raises(CoffeeError, match="INVALID_FIELD"):
        coffee_fields({"name": "Vzorek", "tasteSource": "unknown"})


async def test_taste_profile_websocket_round_trip(hass, hass_ws_client):
    assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_ws_client(hass)
    created = await _send(
        client,
        "coffee/create",
        coffee={"name": "Vzorek", "intensity": 4.5, "tasteSource": "own"},
        source_operation_id="create-profile",
    )
    coffee = created["result"]["coffee"]
    assert coffee["intensity"] == 4.5 and coffee["tasteSource"] == "own"
    updated = await _send(
        client,
        "coffee/update",
        coffee_id=coffee["id"],
        changes={"intensity": None, "tasteSource": None},
        source_operation_id="clear-profile",
    )
    assert updated["result"]["coffee"]["intensity"] is None
    assert updated["result"]["coffee"]["tasteSource"] is None
    detail = await _send(client, "coffee/get", coffee_id=coffee["id"])
    assert detail["result"]["events"][0]["before"]["intensity"] == 4.5


def test_old_coffee_has_nullable_profile(store):
    result = store.write("create", "old-coffee", coffee={"name": "Vzorek"})
    old = {
        key: value
        for key, value in result["coffee"].items()
        if key not in TASTE_DEFAULTS and key != "packages"
    }
    with store.connection:
        store.connection.execute("UPDATE coffee SET data=?", (json.dumps(old),))
    for coffee in (store.get(old["id"]), store.list()[0]):
        assert {field: coffee[field] for field in TASTE_DEFAULTS} == TASTE_DEFAULTS
    updated = store.write("update", "old-update", coffee_id=old["id"], changes={"acidity": 2})
    assert updated["coffee"]["acidity"] == 2


@pytest.mark.parametrize(("printed", "value"), [("2,5/5", 2.5), ("mild", None), ("4/10", None)])
def test_lookup_requires_explicit_five_point_scale(printed, value):
    assert _label_fields({"acidity": printed})["acidity"] == value
    fields, _ = _page_fields(f"<p><strong>Acidity</strong>: {printed}</p>")
    assert fields["acidity"] == value


def _image(size, *, transparent=False):
    buffer = BytesIO()
    if transparent:
        img = Image.new("RGBA", size, (0, 0, 0, 0))
        img.paste((175, 35, 40, 255), (8, 8, size[0] - 8, size[1] - 8))
        img.save(buffer, "PNG")
    else:
        Image.new("RGB", size, (32, 99, 153)).save(buffer, "JPEG")
    return buffer.getvalue()


@pytest.mark.parametrize("encode", [to_webp, to_webp_full])
def test_product_photo_flattens_alpha_on_white_and_preserves_opaque_colour(encode):
    with Image.open(BytesIO(encode(_image((48, 48), transparent=True)))) as result:
        assert min(result.getpixel((0, 0))) >= 250
    opaque = _image((48, 48))
    with Image.open(BytesIO(opaque)) as original, Image.open(BytesIO(encode(opaque))) as result:
        assert result.size == original.size
        assert all(
            abs(a - b) <= 3
            for a, b in zip(original.getpixel((0, 0)), result.getpixel((0, 0)), strict=True)
        )


async def test_lookup_downloads_largest_acceptable_declared_variant(hass):
    base = "https://example.org"
    page = """
        <meta property='og:image' content='/cached.jpg'>
        <script type="application/ld+json">
          {"@type":"Product","name":"Ukázka","image":["/cached.jpg",{"contentUrl":"/detail.jpg"}]}
        </script>
        <a href="/original.jpg"><picture><source srcset="/large.jpg 1000w">
          <img src="/cached.jpg" srcset="/small.jpg 300w, /oversized.jpg 3000w">
        </picture></a>
        <img src="/banner.jpg">
    """
    sizes = {
        "/cached.jpg": (100, 100),
        "/detail.jpg": (450, 450),
        "/small.jpg": (300, 300),
        "/large.jpg": (750, 1000),
        "/original.jpg": (1200, 1600),
    }
    bodies = {base + path: _image(size) for path, size in sizes.items()}

    async def get(url, kind):
        if kind == "page":
            return page.encode(), base + "/product", "text/html"
        if url == base + "/oversized.jpg":
            raise LookupError("LOOKUP_RESPONSE_TOO_LARGE")
        assert url in bodies
        return bodies[url], url, "image/jpeg"

    fetch = AsyncMock(spec=SafeFetcher)
    fetch.get.side_effect = get
    proposal = (await run_lookup(hass, fetch, {"url": base + "/product"}))["proposals"][0]
    assert proposal["image"] == {
        "sourceUrl": base + "/original.jpg",
        "width": 1200,
        "height": 1600,
        "previewUrl": proposal["image"]["previewUrl"],
    }
    assert proposal["image"]["previewUrl"].startswith("data:image/webp;base64,")
    assert fetch.get.await_count == 7


async def test_set_image_url_validation_and_replay(hass, hass_ws_client, hass_client):
    assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_ws_client(hass)
    created = await _send(
        client, "coffee/create", coffee={"name": "Vzorek"}, source_operation_id="create-image-test"
    )
    coffee_id = created["result"]["coffee"]["id"]
    payload = {"coffee_id": coffee_id, "source_operation_id": "replace-image-test"}
    url = "https://example.org/original.jpg"
    neither = await _send(client, "coffee/set_image", **payload)
    assert neither["error"]["code"] == "IMAGE_MISSING"
    both = await _send(client, "coffee/set_image", **payload, photo="test", image_url=url)
    assert both["error"]["code"] == "invalid_format"
    denied = await _send(
        client, "coffee/set_image", **payload, image_url="https://localhost/image.jpg"
    )
    assert denied["error"]["code"] == "LOOKUP_URL_NOT_ALLOWED"

    raw = await hass.async_add_executor_job(_image, (1000, 2100))
    with patch.object(SafeFetcher, "get", return_value=(raw, url, "image/jpeg")) as download:
        reply = await _send(client, "coffee/set_image", **payload, image_url=url)
        replay = await _send(client, "coffee/set_image", **payload, image_url=url)
        download.assert_awaited_once_with(url, "image")
    assert replay["result"]["replayed"]
    image = reply["result"]["coffee"]["image"]
    assert image["id"] == replay["result"]["coffee"]["image"]["id"]
    assert image["sourceUrl"] == url

    http = await hass_client()
    for key, height in (("url", 800), ("fullUrl", 2000)):
        response = await http.get(image[key], headers={"Authorization": ""})
        assert response.status == 200
        data = await response.read()
        assert Image.open(BytesIO(data)).height == height
