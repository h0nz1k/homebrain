"""Role-bound WebSocket commands for receipt search, proposals and warranty maintenance."""

import sqlite3
from functools import partial

import voluptuous as vol
from homeassistant.components import websocket_api

from ..label_photo import ai_entity
from ..roles import require_access
from . import receipt_ai
from . import receipt_input as fields
from .photo_http import sign_photos
from .validate import PRAGUE, ShoppingError, _datetime
from .ws import _error, async_get_store

_ID = vol.All(str, vol.Length(min=1, max=80))
_TEXT = vol.All(str, vol.Length(max=240))
_DATE = vol.All(str, vol.Length(min=10, max=10))
_PRICE = vol.All(int, vol.Range(min=-fields.MAX_HALERE, max=fields.MAX_HALERE))
_PHOTO_ID = vol.Match(r"\A[0-9a-f]{32}\Z")
_PHOTOS = vol.All([_PHOTO_ID], vol.Length(max=4), vol.Unique())
_READ_PHOTOS = vol.All(_PHOTOS, vol.Length(min=1))
_STATE = vol.In(("active", "ends_soon", "ended"))


def _command(name, fields=None):
    """Register a validated command with the normal HomeBrain access gate."""
    command_type = f"homebrain/shopping/{name}"

    def wrap(handler):
        return websocket_api.websocket_command(
            {vol.Required("type"): command_type, **(fields or {})}
        )(require_access(websocket_api.async_response(handler)))

    return wrap


async def _run(hass, connection, msg, action):
    try:
        result = await action()
    except ShoppingError as err:
        _error(connection, msg, err)
        return
    except (OSError, sqlite3.Error):
        _error(connection, msg, ShoppingError("storage_failed"))
        return
    connection.send_result(msg["id"], result)


async def _store_job(hass, method, *args, **kwargs):
    store = await async_get_store(hass)
    return await hass.async_add_executor_job(partial(getattr(store, method), *args, **kwargs))


@_command(
    "receipts",
    {
        vol.Optional("text"): _TEXT,
        vol.Optional("shops"): vol.All(
            [vol.All(str, vol.Length(min=1, max=120))], vol.Length(max=100)
        ),
        vol.Optional("date_from"): _DATE,
        vol.Optional("date_to"): _DATE,
        vol.Optional("price_from_h"): _PRICE,
        vol.Optional("price_to_h"): _PRICE,
        vol.Optional("only_warranty"): bool,
        vol.Optional("page"): vol.All(int, vol.Range(min=0)),
        vol.Optional("page_size"): vol.All(int, vol.Range(min=1, max=100)),
    },
)
async def receipts(hass, connection, msg):
    """Search and aggregate the filtered receipt history."""

    async def action():
        query = {key: value for key, value in msg.items() if key not in {"id", "type"}}
        for key in ("date_from", "date_to"):
            if key in query:
                query[key] = fields.date_field(query[key], key)
        for key in ("price_from_h", "price_to_h"):
            if key in query:
                fields.halere(query[key], key)
        return await _store_job(hass, "receipts", **query)

    await _run(hass, connection, msg, action)


@_command("receipt/get", {vol.Required("receipt_id"): _ID})
async def get_receipt(hass, connection, msg):
    """Return one receipt with signed photos and related warranties."""

    async def action():
        result = await _store_job(hass, "get_receipt", msg["receipt_id"])
        sign_photos(hass, result)
        for warranty in result["warranties"]:
            sign_photos(hass, warranty)
        return result

    await _run(hass, connection, msg, action)


async def _read(hass, connection, msg, *, warranty=False):
    async def action():
        capability = receipt_ai.capability(hass)
        if not capability["available"]:
            raise ShoppingError("ai_unavailable")
        entity = ai_entity(hass, need_photo=True)
        if entity is None:
            raise ShoppingError("ai_unavailable")
        images = await _store_job(hass, "read_staged_photos", connection.user.id, msg["photo_ids"])
        result = await receipt_ai.read_draft(hass, entity, images, warranty=warranty)
        if not warranty and result["shop"] and result["at"] and result["total_h"] is not None:
            day = _datetime(result["at"], "at").astimezone(PRAGUE).date().isoformat()
            result["duplicate_of"] = await _store_job(
                hass, "duplicate_receipt", result["shop"], day, result["total_h"]
            )
        return result

    await _run(hass, connection, msg, action)


@_command("receipt/read", {vol.Required("photo_ids"): _READ_PHOTOS})
async def read_receipt(hass, connection, msg):
    """Propose a receipt from staged images without claiming or persisting it."""
    await _read(hass, connection, msg)


@_command(
    "receipt/save",
    {
        vol.Optional("receipt_id"): _ID,
        vol.Required("client_request_id"): _ID,
        vol.Optional("shop"): vol.Any(None, str),
        vol.Optional("store"): vol.Any(None, str),
        vol.Required("at"): str,
        vol.Required("total_h"): _PRICE,
        vol.Optional("number"): vol.Any(None, str),
        vol.Optional("barcode"): vol.Any(None, str),
        vol.Optional("barcode_format"): vol.Any(None, str),
        vol.Optional("items"): list,
        vol.Optional("photo_ids"): _PHOTOS,
    },
)
async def save_receipt(hass, connection, msg):
    """Persist only confirmed manual receipt data, using a per-user retry key."""

    async def action():
        receipt = fields.manual_receipt(msg)
        return await _store_job(
            hass,
            "save_receipt",
            receipt,
            connection.user.id,
            msg["client_request_id"],
            msg.get("photo_ids", []),
            editing="receipt_id" in msg,
        )

    await _run(hass, connection, msg, action)


@_command("receipt/remove", {vol.Required("receipt_id"): _ID})
async def remove_receipt(hass, connection, msg):
    """Delete a manual receipt, leaving warranty snapshots available."""
    await _run(
        hass,
        connection,
        msg,
        partial(
            _store_job,
            hass,
            "delete_receipt",
            msg["receipt_id"],
            manual_only=True,
        ),
    )


@_command("warranties", {vol.Optional("text"): _TEXT, vol.Optional("state"): _STATE})
async def warranties(hass, connection, msg):
    """List warranty snapshots sorted by expiry with Prague-local states."""

    async def action():
        rows = await _store_job(
            hass, "warranties", text=msg.get("text", ""), state=msg.get("state")
        )
        for row in rows:
            sign_photos(hass, row)
        return {"rows": rows}

    await _run(hass, connection, msg, action)


@_command("warranty/read", {vol.Required("photo_ids"): _READ_PHOTOS})
async def read_warranty(hass, connection, msg):
    """Propose warranty fields without saving a warranty."""
    await _read(hass, connection, msg, warranty=True)


@_command(
    "warranty/save",
    {
        vol.Optional("warranty_id"): _ID,
        vol.Required("name"): str,
        vol.Required("until"): _DATE,
        vol.Optional("bought_on"): vol.Any(None, _DATE),
        vol.Optional("receipt_id"): vol.Any(None, _ID),
        vol.Optional("line_name"): vol.Any(None, str),
        vol.Optional("shop"): vol.Any(None, str),
        vol.Optional("price_h"): vol.Any(None, _PRICE),
        vol.Optional("serial"): vol.Any(None, str),
        vol.Optional("note"): vol.Any(None, str),
        vol.Optional("photo_ids"): _PHOTOS,
    },
)
async def save_warranty(hass, connection, msg):
    """Save a confirmed warranty, optionally attached to a receipt."""

    async def action():
        return await _store_job(
            hass,
            "save_warranty",
            fields.warranty(msg),
            connection.user.id,
            msg.get("photo_ids", []),
            warranty_id=msg.get("warranty_id"),
        )

    await _run(hass, connection, msg, action)


@_command("warranty/delete", {vol.Required("warranty_id"): _ID})
async def delete_warranty(hass, connection, msg):
    """Delete a warranty and photos belonging to it."""
    await _run(
        hass, connection, msg, partial(_store_job, hass, "delete_warranty", msg["warranty_id"])
    )


@_command("photo/capability")
async def photo_capability(hass, connection, msg):
    """Report availability without opening the database or calling AI."""
    connection.send_result(msg["id"], receipt_ai.capability(hass))


COMMANDS = (
    receipts,
    get_receipt,
    read_receipt,
    save_receipt,
    remove_receipt,
    warranties,
    read_warranty,
    save_warranty,
    delete_warranty,
    photo_capability,
)
