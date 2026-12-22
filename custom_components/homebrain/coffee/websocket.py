"""Role-gated coffee commands and signed WebP variants."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

import voluptuous as vol
from aiohttp import web
from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.components.http.auth import async_sign_path
from homeassistant.core import HomeAssistant

from ..const import DOMAIN
from ..product_image import to_webp, to_webp_full
from ..product_lookup import LookupError, decode_photo
from ..roles import access_gated, user_allowed
from ..safe_fetch import MAX_URL_LEN, SafeFetcher, create_session
from .domain import CoffeeError, prague_today
from .lookup import providers_info, run_lookup
from .store import CoffeeStore

_STORE = "coffee_store"
_LOCK = "coffee_store_lock"
_SESSION = "coffee_lookup_session"
_IMAGE = "/api/homebrain/coffee/image/{asset_id}/{variant}"
_HEX_ID = re.compile(r"[0-9a-f]{32}")
_TYPE = "homebrain/coffee/"
_ID = vol.All(str, vol.Length(min=1, max=64))
_OP = vol.All(str, vol.Length(min=8, max=128))


async def async_setup(hass: HomeAssistant, _entry) -> None:
    """Open and validate the coffee schema inside the module setup boundary."""
    await async_get_store(hass)


async def async_get_store(hass: HomeAssistant) -> CoffeeStore:
    """Return one opened database, including across simultaneous requests."""
    data = hass.data.setdefault(DOMAIN, {})
    async with data.setdefault(_LOCK, asyncio.Lock()):
        if _STORE not in data:
            path = Path(hass.config.path("homebrain", "coffee.db"))
            data[_STORE] = await hass.async_add_executor_job(CoffeeStore(path).open)
        return data[_STORE]


async def async_close_store(hass: HomeAssistant) -> None:
    """Release the module's database and bounded lookup session."""
    data = hass.data.get(DOMAIN, {})
    async with data.setdefault(_LOCK, asyncio.Lock()):
        if (store := data.pop(_STORE, None)) is not None:
            await hass.async_add_executor_job(store.close)
        if (session := data.pop(_SESSION, None)) is not None:
            await session.close()


def _fetcher(hass: HomeAssistant) -> SafeFetcher:
    data = hass.data.setdefault(DOMAIN, {})
    if _SESSION not in data:
        data[_SESSION] = create_session(allow_cookies=False)
    return SafeFetcher(data[_SESSION])


def _signed(hass, connection, coffee: dict) -> dict:
    image = coffee.get("image")
    if image is None:
        return coffee
    urls = {
        key: async_sign_path(
            hass,
            _IMAGE.format(asset_id=image["id"], variant=variant),
            timedelta(hours=12),
            refresh_token_id=connection.refresh_token_id,
        )
        for key, variant in (("url", "thumb"), ("fullUrl", "full"))
    }
    return {**coffee, "image": {"sourceUrl": None, **image, **urls}}


def _image_dir(hass: HomeAssistant) -> Path:
    return Path(hass.config.path("homebrain", "media", "coffee"))


def _store_image(folder: Path, raw: bytes, source_url: str | None = None) -> dict:
    thumb, full = to_webp(raw), to_webp_full(raw)
    asset = uuid4().hex
    folder.mkdir(parents=True, exist_ok=True)
    thumb_path, full_path = (folder / f"{asset}-{variant}.webp" for variant in ("thumb", "full"))
    try:
        thumb_path.write_bytes(thumb)
        full_path.write_bytes(full)
    except OSError:
        thumb_path.unlink(missing_ok=True)
        full_path.unlink(missing_ok=True)
        raise
    return {"id": asset, "sourceUrl": source_url}


def _read(store: CoffeeStore, action: str, fields: dict, today: str) -> dict:
    if action == "list":
        return {"coffees": store.list(), "today": today}
    if action == "events":
        return {"events": store.events(fields.get("coffee_id"), fields.get("limit", 100))}
    coffee = store.get(fields["coffee_id"])
    prices = [p for p in coffee["packages"] if p["priceCzk"] is not None]
    return {"coffee": coffee, "events": store.events(coffee["id"]), "priceHistory": prices}


def _store_photo(folder: Path, photo: str) -> dict:
    raw, _mime = decode_photo(photo)
    return _store_image(folder, raw)


async def _write(hass, store, action: str, operation: str, fields: dict) -> dict:
    source_url = fields.pop("image_url", None)
    if photo := fields.pop("photo", None):
        folder = _image_dir(hass)
        fields["image_factory"] = lambda: _store_photo(folder, photo)
    elif source_url is not None:
        coffee_id = fields.get("coffee_id")
        if replay := await hass.async_add_executor_job(store.replay, action, operation, coffee_id):
            return replay
        if coffee_id is not None:
            await hass.async_add_executor_job(store.get, coffee_id)
        try:
            raw, _, _ = await _fetcher(hass).get(source_url, "image")
        except ValueError as err:
            raise LookupError("LOOKUP_URL_NOT_ALLOWED") from err
        folder = _image_dir(hass)
        fields["image_factory"] = lambda: _store_image(folder, raw, source_url)
    elif action == "set_image":
        raise CoffeeError("IMAGE_MISSING")
    return await hass.async_add_executor_job(lambda: store.write(action, operation, **fields))


async def _run(hass, connection, msg, action: str) -> None:
    fields = {key: value for key, value in msg.items() if key not in ("id", "type")}
    try:
        if action == "lookup_providers":
            result = {"providers": providers_info(hass)}
        elif action == "lookup":
            fetch = _fetcher(hass) if fields.get("url") or fields.get("ean") else None
            result = await run_lookup(hass, fetch, fields)
        else:
            store = await async_get_store(hass)
            if operation := fields.pop("source_operation_id", None):
                result = await _write(hass, store, action, operation, fields)
            else:
                result = await hass.async_add_executor_job(
                    _read, store, action, fields, prague_today().isoformat()
                )
    except (CoffeeError, LookupError) as err:
        connection.send_error(msg["id"], err.code, getattr(err, "field", None) or err.code)
        return
    if "coffee" in result:
        result["coffee"] = _signed(hass, connection, result["coffee"])
    if "coffees" in result:
        result["coffees"] = [_signed(hass, connection, coffee) for coffee in result["coffees"]]
    connection.send_result(msg["id"], result)


def _command(action: str, fields: dict) -> Callable:
    @websocket_api.websocket_command({vol.Required("type"): _TYPE + action, **fields})
    @websocket_api.async_response
    async def handler(hass, connection, msg):
        await _run(hass, connection, msg, action)

    return access_gated(handler)


_C = {vol.Required("coffee_id"): _ID}
_P = {**_C, vol.Required("package_id"): _ID}
_W = {vol.Required("source_operation_id"): _OP}
_DATE = {vol.Optional("date"): vol.All(str, vol.Length(max=10))}
_PHOTO = vol.All(str, vol.Length(min=1, max=4_100_000))
_IMAGE_INPUT = {
    vol.Exclusive("photo", "image"): _PHOTO,
    vol.Exclusive("image_url", "image"): vol.All(str, vol.Length(min=1, max=MAX_URL_LEN)),
}
COMMANDS = (
    _command("list", {}),
    _command("get", _C),
    _command(
        "events",
        {
            vol.Optional("coffee_id"): _ID,
            vol.Optional("limit"): vol.All(int, vol.Range(min=1, max=500)),
        },
    ),
    _command(
        "create",
        {
            **_W,
            vol.Required("coffee"): dict,
            vol.Optional("packages"): dict,
            **_IMAGE_INPUT,
        },
    ),
    _command("update", {**_C, **_W, vol.Required("changes"): dict}),
    _command("add_packages", {**_C, **_W, vol.Required("packages"): dict}),
    _command("update_package", {**_P, **_W, vol.Required("changes"): dict}),
    _command("open_package", {**_P, **_W, **_DATE}),
    _command("finish_package", {**_P, **_W, **_DATE}),
    _command("undo", {**_P, **_W, vol.Optional("event_id"): int}),
    _command("delete_package", {**_P, **_W}),
    _command("set_image", {**_C, **_W, **_IMAGE_INPUT}),
    _command(
        "lookup",
        {
            vol.Exclusive("ean", "input"): vol.All(str, vol.Length(max=14)),
            vol.Exclusive("url", "input"): vol.All(str, vol.Length(max=500)),
            vol.Exclusive("photo", "input"): _PHOTO,
        },
    ),
    _command("lookup_providers", {}),
)


class CoffeeImageView(HomeAssistantView):
    """Serve the signed thumbnail or full photo to catalogue readers."""

    url = _IMAGE
    name = "api:homebrain:coffee:image"
    requires_auth = True

    async def get(self, request: web.Request, asset_id: str, variant: str) -> web.StreamResponse:
        """Check effective access before resolving a local image variant."""
        hass = request.app["hass"]
        if not user_allowed(hass, request.get("hass_user"), _TYPE + "get"):
            return web.Response(status=403)
        if not _HEX_ID.fullmatch(asset_id) or variant not in ("thumb", "full"):
            return web.Response(status=404)
        path = _image_dir(hass) / f"{asset_id}-{variant}.webp"
        if not await hass.async_add_executor_job(path.is_file):
            return web.Response(status=404)
        return web.FileResponse(
            path,
            headers={
                "Content-Type": "image/webp",
                "Cache-Control": "private, max-age=3600",
                "X-Content-Type-Options": "nosniff",
            },
        )


def async_register(hass: HomeAssistant, register: Callable) -> None:
    """Register coffee commands and their image endpoint as an isolated module."""
    for command in COMMANDS:
        register(hass, command)
    if getattr(hass, "http", None) is not None:
        hass.http.register_view(CoffeeImageView())
