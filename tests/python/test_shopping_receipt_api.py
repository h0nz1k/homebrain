"""Exercise shopping photo HTTP, AI interoperability and confirmation through local HA mocks."""

import asyncio
import io
import stat
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

import probatio
import pytest
from aiohttp import FormData, MultipartWriter
from homeassistant.components.ai_task.services import _validate_structure_fields
from homeassistant.components.http.auth import async_sign_path
from homeassistant.core import SupportsResponse
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.llm import selector_serializer
from homeassistant.setup import async_setup_component
from PIL import Image
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homebrain.const import DOMAIN
from custom_components.homebrain.label_photo import label_photos
from custom_components.homebrain.shopping import photo_http, receipt_ai, ws
from custom_components.homebrain.shopping.store import ShoppingStore
from custom_components.homebrain.shopping.validate import ShoppingError

PREFIX = "homebrain/shopping/"
URL = photo_http.UPLOAD_URL
PAST = "2026-01-02T08:00:00"


def _photo():
    data = io.BytesIO()
    exif = Image.Exif()
    exif[274] = 6
    exif[270] = "Synthetic metadata"
    exif[34853] = {1: "N", 3: "E"}
    Image.new("RGB", (3200, 100), "white").save(data, "JPEG", exif=exif)
    return data.getvalue()


async def _upload(client, data):
    form = FormData()
    form.add_field("file", data, filename="synthetic.jpg")
    return await client.post(URL, data=form)


async def _send(client, command, **data):
    await client.send_json_auto_id({"type": PREFIX + command, **data})
    return await client.receive_json()


@pytest.fixture
async def entry(hass):
    entry = MockConfigEntry(domain=DOMAIN, data={})
    entry.add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    yield entry
    await ws.async_close_store(hass)


async def test_http_and_save_round_trip(hass, entry, hass_client, hass_ws_client):
    http = await hass_client()
    client = await hass_ws_client(hass)
    invalid = await _upload(http, b"not an image")
    assert invalid.status == 415
    response = await _upload(http, await hass.async_add_executor_job(_photo))
    assert response.status == 201
    pid = (await response.json())["photo_id"]
    upload_get = await http.get(f"{URL}/{pid}")
    assert upload_get.status == 200 and upload_get.content_type == "image/webp"
    assert upload_get.headers["Cache-Control"] == "private, no-store"
    assert upload_get.headers["X-Content-Type-Options"] == "nosniff"
    with Image.open(io.BytesIO(await upload_get.read())) as image:
        assert image.height == 3000 and image.width < 100
        assert not image.getexif() and not image.info.keys() & {"exif", "icc_profile", "xmp"}
    store = await ws.async_get_store(hass)

    def modes():
        directory = Path(hass.config.path("homebrain", "receipts"))
        return stat.S_IMODE(directory.stat().st_mode), {
            stat.S_IMODE(file.stat().st_mode) for file in directory.glob("*.webp")
        }

    assert await hass.async_add_executor_job(modes) == (0o700, {0o600})
    payload = {
        "at": PAST,
        "total_h": 3500,
        "number": "00335",
        "barcode": "9" * 28,
        "photo_ids": [pid],
        "client_request_id": "receipt-demo",
    }
    saved = await _send(client, "receipt/save", **payload)
    assert saved["success"], saved
    rid = saved["result"]["receipt_id"]
    assert (await _send(client, "receipt/save", **payload))["result"]["receipt_id"] == rid
    warranty = await _send(
        client,
        "warranty/save",
        name="Zkušební sada",
        until="2040-01-15",
        receipt_id=rid,
        line_name="Test",
    )
    assert warranty["success"], warranty
    result = (await _send(client, "receipt/get", receipt_id=rid))["result"]
    assert result["barcode_format"] is None and result["items"] == []
    assert result["unexplained_h"] == -3500
    assert result["warranties"][0]["id"] == warranty["result"]["warranty_id"]
    signed = result["photos"][0]["url"]
    assert "authSig=" in signed
    assert (await http.get(signed, headers={"Authorization": ""})).status == 200
    assert (await http.get(f"{URL}/{pid}", headers={"Authorization": ""})).status == 401
    expired = async_sign_path(hass, f"{URL}/{pid}", timedelta(seconds=-1))
    assert (await http.get(expired, headers={"Authorization": ""})).status == 401
    edited = await _send(
        client,
        "receipt/save",
        receipt_id=rid,
        at=PAST,
        total_h=1200,
        client_request_id="edit",
        items=[{"name": "Zkušební položka", "unit": "ks", "qty": 1, "total_h": 1200}],
    )
    assert edited["result"]["receipt_id"] == rid
    changed = (await _send(client, "receipt/get", receipt_id=rid))["result"]
    assert changed["unexplained_h"] == 0 and changed["barcode"] == payload["barcode"]
    assert changed["photos"][0]["id"] == pid
    assert (await _send(client, "receipt/remove", receipt_id=rid))["success"]
    assert (await http.get(signed, headers={"Authorization": ""})).status == 404
    assert (await _send(client, "warranties"))["result"]["rows"][0]["receipt_id"] is None
    assert (await hass.async_add_executor_job(store.receipts))["total"] == 0


async def test_manual_edit_and_paid_h_round_trip(hass, entry, hass_client, hass_ws_client):
    http = await hass_client()
    client = await hass_ws_client(hass)
    uploaded = await _upload(http, await hass.async_add_executor_job(_photo))
    pid = (await uploaded.json())["photo_id"]
    saved = await _send(
        client,
        "receipt/save",
        at=PAST,
        total_h=3500,
        shop="Testovací obchod",
        store="Ukázková prodejna",
        number="B-1",
        client_request_id="manual-create",
        photo_ids=[pid],
        items=[
            {"name": "Mléko", "qty": 2, "unit": "ks", "total_h": 2000},
            {"name": "Mouka", "qty": 3, "unit": "ks", "total_h": 1499},
        ],
    )
    assert saved["success"], saved
    rid = saved["result"]["receipt_id"]
    warranty = await _send(
        client,
        "warranty/save",
        name="Konvice",
        until="2040-01-15",
        receipt_id=rid,
        line_name="Mléko",
    )
    assert warranty["success"], warranty
    edited = await _send(
        client,
        "receipt/save",
        receipt_id=rid,
        at=PAST,
        total_h=3500,
        number="B-2",
        client_request_id="manual-edit",
    )
    assert edited["success"], edited
    retry = await _send(
        client,
        "receipt/save",
        receipt_id=rid,
        at=PAST,
        total_h=3500,
        number="B-2",
        client_request_id="manual-edit",
    )
    assert retry["result"]["receipt_id"] == rid
    detail = (await _send(client, "receipt/get", receipt_id=rid))["result"]
    assert detail["shop"] == "Testovací obchod" and detail["store"] == "Ukázková prodejna"
    assert detail["number"] == "B-2"
    assert [item["name"] for item in detail["items"]] == ["Mléko", "Mouka"]
    assert detail["items"][1]["paid_h"] == 500 and type(detail["items"][1]["paid_h"]) is int
    assert detail["photos"][0]["id"] == pid
    assert detail["warranties"][0]["id"] == warranty["result"]["warranty_id"]
    found = (await _send(client, "receipts", text="mouka obchod"))["result"]
    assert found["total"] == 1
    assert found["rows"][0]["matched"][0]["paid_h"] == 500
    ranged = (await _send(client, "receipts", text="mouka", price_from_h=500, price_to_h=500))[
        "result"
    ]
    assert ranged["total"] == 1
    total_edit = await _send(
        client,
        "receipt/save",
        receipt_id=rid,
        at=PAST,
        total_h=4000,
        client_request_id="manual-total",
    )
    assert total_edit["success"], total_edit
    changed = (await _send(client, "receipt/get", receipt_id=rid))["result"]
    assert [item["name"] for item in changed["items"]] == ["Mléko", "Mouka"]
    assert changed["unexplained_h"] == 3500 - 1 - 4000
    cleared = await _send(
        client,
        "receipt/save",
        receipt_id=rid,
        at=PAST,
        total_h=4000,
        shop=None,
        store=None,
        items=[],
        client_request_id="manual-clear",
    )
    assert cleared["success"], cleared
    empty = (await _send(client, "receipt/get", receipt_id=rid))["result"]
    assert empty["shop"] == "" and empty["store"] is None and empty["items"] == []
    blank = await _send(
        client, "receipt/save", at=PAST, total_h=1200, client_request_id="manual-blank"
    )
    assert blank["success"], blank
    created = (await _send(client, "receipt/get", receipt_id=blank["result"]["receipt_id"]))[
        "result"
    ]
    assert created["shop"] == "" and created["items"] == []


@pytest.mark.parametrize("role", ["child", "guest", "kiosk", "custom", "unmapped"])
async def test_http_rejects_restricted_roles(hass, entry, hass_client, hass_admin_user, role):
    http = await hass_client()
    uploaded = await _upload(http, await hass.async_add_executor_job(_photo))
    pid = (await uploaded.json())["photo_id"]
    hass_admin_user.groups = []
    hass.config_entries.async_update_entry(
        entry,
        options={
            "roles": {} if role == "unmapped" else {hass_admin_user.id: role},
            "module_access": {hass_admin_user.id: {"shopping": "full"}},
        },
    )
    assert (await _upload(http, b"image")).status == 403
    assert (await http.get(f"{URL}/{pid}")).status == 403


async def test_upload_enforces_header_and_chunked_bounds(entry, hass_client):
    http = await hass_client()
    with patch.object(photo_http, "MAX_RECEIPT_IMAGE_BYTES", 128):
        assert (await _upload(http, bytes(70000))).status == 413
        with MultipartWriter("form-data") as writer:
            part = writer.append(bytes(1024))
            part.set_content_disposition("form-data", name="file", filename="demo.jpg")
            assert (await http.post(URL, data=writer, chunked=True)).status == 413


async def test_setup_removes_expired_staging(hass):
    def prepare():
        store = ShoppingStore(ws.shopping_db_path(hass)).open()
        pid = store.stage_photo(b"synthetic", "u")
        store.conn.execute("UPDATE receipt_photos SET created_at=0 WHERE id=?", (pid,))
        store.close()
        return pid

    pid = await hass.async_add_executor_job(prepare)
    assert await async_setup_component(hass, DOMAIN, {})
    store = await ws.async_get_store(hass)
    with pytest.raises(ShoppingError, match="not_found"):
        await hass.async_add_executor_job(store.read_photo, pid, "u")
    await ws.async_close_store(hass)


def _answers():
    return {
        "shop": "test",
        "store": "Karta 1234 5678 9012 3456",
        "at": PAST,
        "total_h": 3500.0,
        "number": "1234567890123456",
        "barcode": "9" * 22,
        "barcode_format": "itf",
        "items": [
            {
                "name": "Čaj 1234-5678-9012-3456",
                "qty": 2,
                "unit": "ks",
                "code": "1234567890123456",
                "total_h": 4500,
                "discount_h": 300,
            },
            {
                "name": "Káva",
                "qty": True,
                "unit_price_h": "2500",
                "total_h": None,
                "discount_h": -15,
                "data": "ignored",
            },
            "malformed",
        ],
    }


def test_installed_ha_ai_schema_and_draft():
    structure = _validate_structure_fields(receipt_ai._structure(False))
    schema = probatio.to_openapi(structure, custom_serializer=selector_serializer)
    items = schema["properties"]["items"]
    assert items["type"] == "array"
    assert items["items"]["properties"]["name"]["type"] == "string"
    assert items["items"]["properties"]["total_h"]["type"] == "number"
    assert structure({"items": [{"name": "Čaj", "total_h": 3500}]})["items"][0]["name"] == "Čaj"
    data = _answers()
    result = receipt_ai.receipt_draft(data)
    assert result["store"] == "Karta ••••"
    assert result["number"] == data["number"] and result["barcode"] == data["barcode"]
    assert result["items"][0]["name"] == "Čaj ••••" and result["items"][0]["code"] == "••••"
    assert result["items"][1]["qty"] is None and result["items"][1]["unit_price_h"] is None
    assert result["unexplained_h"] == 700
    assert {
        "invalid_qty",
        "invalid_unit_price_h",
        "invalid_discount_h",
        "invalid_item",
        "invalid_item_fields",
        "sum_mismatch",
    } == set(result["warnings"])
    assert receipt_ai.receipt_draft({"at": "3000-01-01", "items": {}})["warnings"] == [
        "invalid_at",
        "invalid_items",
    ]
    assert receipt_ai.receipt_draft(None)["warnings"] == ["invalid_answer"]


def test_warranty_draft_uses_only_printed_end_or_length():
    raw = {"name": "Zkušební výrobek", "bought_on": "2024-01-31", "serial": "1234 5678 9012 3456"}
    assert receipt_ai.warranty_draft(raw)["until"] is None
    draft = receipt_ai.warranty_draft({**raw, "length_months": 1})
    assert draft["until"] == "2024-02-29" and draft["serial"] == "••••"
    assert (
        receipt_ai.warranty_draft({**raw, "printed_until": "2040-01-01"})["until"] == "2040-01-01"
    )
    assert receipt_ai.warranty_draft({**raw, "length_days": 21})["until"] == "2024-02-21"
    assert receipt_ai.warranty_draft({"length_years": 2})["until"] is None
    assert receipt_ai.warranty_draft({**raw, "printed_until": "2020-01-01"})["warnings"] == [
        "invalid_until"
    ]
    assert receipt_ai.warranty_draft({**raw, "price_h": True})["warnings"] == ["invalid_price_h"]


@pytest.mark.parametrize("mode", ["ok", "timeout", "failed", "malformed"])
async def test_read_websocket_stages_ordered_attachments_and_never_saves(
    hass, entry, hass_client, hass_ws_client, mode
):
    http = await hass_client()
    client = await hass_ws_client(hass)
    unavailable = await _send(client, "photo/capability")
    assert unavailable["result"] == {"available": False, "hint": "ai_task_missing"}
    before = await _send(client, "receipt/read", photo_ids=["0" * 32])
    assert before["error"]["code"] == "ai_unavailable"
    ids = []
    for _ in range(2):
        response = await _upload(http, await hass.async_add_executor_job(_photo))
        ids.append((await response.json())["photo_id"])
    paths = []

    async def generate(call):
        assert call.data["entity_id"] == "ai_task.demo"
        handles = label_photos(hass)
        attachments = [
            entry["media_content_id"].rsplit("/", 1)[1] for entry in call.data["attachments"]
        ]
        assert list(handles) == attachments
        current = [handles[token][0] for token in attachments]
        paths.extend(current)
        assert all(await hass.async_add_executor_job(lambda: [path.is_file() for path in current]))
        if mode == "timeout":
            await asyncio.Event().wait()
        if mode == "failed":
            raise HomeAssistantError("sensitive provider output")
        if call.data["task_name"].endswith("záruka"):
            return {"data": {"name": "Test", "bought_on": "2024-01-31", "length_months": 1}}
        return {"data": _answers() if mode == "ok" else "unexpected"}

    hass.config.components.add("ai_task")
    hass.states.async_set("ai_task.demo", "ready", {"supported_features": 3})
    hass.services.async_register(
        "ai_task", "generate_data", generate, supports_response=SupportsResponse.ONLY
    )
    assert (await _send(client, "photo/capability"))["result"] == {"available": True, "hint": None}
    existing = await _send(
        client, "receipt/save", at=PAST, shop="TEST", total_h=3500, client_request_id="demo"
    )
    with patch.object(receipt_ai, "TIMEOUT", 0.1 if mode == "timeout" else 90):
        reply = await _send(client, "receipt/read", photo_ids=ids)
    if mode in {"failed", "timeout"}:
        assert reply["error"]["code"] == f"ai_{mode}"
    elif mode == "malformed":
        assert reply["result"]["warnings"] == ["invalid_answer"]
    else:
        assert reply["result"]["duplicate_of"] == existing["result"]["receipt_id"]
        warranty_reply = await _send(client, "warranty/read", photo_ids=ids)
        assert warranty_reply["result"]["until"] == "2024-02-29"
    assert len(paths) >= 2 and not label_photos(hass)
    assert not any(await hass.async_add_executor_job(lambda: [path.exists() for path in paths]))
    assert (await _send(client, "receipts"))["result"]["total"] == 1
    assert (await _send(client, "warranties"))["result"]["rows"] == []
