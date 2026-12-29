"""WebSocket API of Nákupy (``homebrain/shopping/*``), part of the Rodina module.

* ``import`` – HA admin only: receipts + offers from an outside tool (all-or-nothing).
* ``receipt/delete`` – HA admin only.
* ``overview`` / ``history`` / ``product`` / ``recipe`` – owner + adult (read).
* ``match`` – owner + adult: confirm / reject / reset / merge / rename / size.

Why: purchases are private household data; child, kiosk, guest and the custom role get none
of it (``roles.py``, role-bound like the other adult-only Rodina commands).
Where it ends: HomeBrain makes no outgoing request here. The todo list is only read
(``todo.get_items``, like ``family/get``); adding stays ``family/shopping/add``. A missing or
failing todo entity leaves history working and the overview says the list is unavailable.
Logs carry counts only, never item names, stores, receipt ids or payloads.
"""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import Any, Final

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util

from ..const import DOMAIN
from ..family import model as family_model
from ..family.ws_common import _bindings, _service, family_options
from ..modules import STATE_DISABLED, module_states
from ..recipes import websocket as recipes_ws
from ..recipes.store import RecipeError
from ..roles import require_access
from . import rules
from .matching import CONFIRMED, REJECTED, fold, match_level
from .sizes import parse_size
from .store import NOT_FOUND, ShoppingStore
from .validate import INVALID_FIELD, ShoppingError, import_payload

_LOGGER = logging.getLogger(__name__)
_STORE_KEY: Final = "shopping_store"
_STORE_LOCK_KEY: Final = "shopping_store_lock"
_SHOP = vol.All(str, vol.Match(r"^[a-z0-9_-]{1,32}$"))
_TEXT = vol.All(str, vol.Strip, vol.Length(min=1, max=160))


def shopping_db_path(hass: HomeAssistant) -> Path:
    """Runtime DB lives in /config/homebrain/, never in the repo or /www."""
    return Path(hass.config.path("homebrain", "shopping.db"))


async def async_get_store(hass: HomeAssistant) -> ShoppingStore:
    """Open the DB lazily, once: concurrent first commands wait for the same store.

    Without the lock two commands on an empty DB would both migrate it (``schema_migrations
    already exists`` / ``database is locked``) and on an existing DB the second store leaks.
    """
    data = hass.data.setdefault(DOMAIN, {})
    if (store := data.get(_STORE_KEY)) is not None:
        return store
    lock = data.setdefault(_STORE_LOCK_KEY, asyncio.Lock())
    async with lock:
        if (store := data.get(_STORE_KEY)) is None:
            store = await hass.async_add_executor_job(ShoppingStore(shopping_db_path(hass)).open)
            data[_STORE_KEY] = store
    return store


async def async_close_store(hass: HomeAssistant) -> None:
    """Close the DB on unload (the next command reopens it)."""
    if (store := hass.data.get(DOMAIN, {}).pop(_STORE_KEY, None)) is not None:
        await hass.async_add_executor_job(store.close)


def _error(connection: Any, msg: dict[str, Any], err: ShoppingError) -> None:
    if err.code == NOT_FOUND:
        connection.send_error(msg["id"], "not_found", "Nenalezeno")
    elif err.code == INVALID_FIELD:
        connection.send_error(msg["id"], "invalid_format", f"Neplatné pole: {err.field}")
    else:
        connection.send_error(msg["id"], err.code, "Chyba nákupní databáze")


async def _run(hass: HomeAssistant, connection: Any, msg: dict[str, Any], job: Any) -> None:
    store = await async_get_store(hass)
    try:
        result = await hass.async_add_executor_job(job, store)
    except ShoppingError as err:
        _error(connection, msg, err)
        return
    connection.send_result(msg["id"], result)


async def _open_items(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> list[dict[str, Any]] | None:
    """Open todo items, or ``None`` when the list is missing or fails (history still works)."""
    eid = family_model.shopping_entity(
        hass.states.async_all(), _bindings(hass), family_options(hass)
    )
    if not eid or hass.states.get(eid) is None:
        return None
    try:
        resp = await _service(
            hass, connection, msg, "todo", "get_items", {}, {"entity_id": eid}, True
        )
    except (HomeAssistantError, vol.Invalid):
        _LOGGER.debug("Shopping list unavailable for the shopping overview")
        return None
    items = (resp or {}).get(eid, {}).get("items", [])
    return [
        {"uid": i.get("uid"), "summary": i.get("summary") or ""}
        for i in items
        if i.get("uid") and i.get("status") != "completed"
    ]


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/import",
        vol.Optional("receipts"): list,
        vol.Optional("offers"): vol.Any(None, dict),
        vol.Optional("replace_empty"): bool,
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_import(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    payload = {k: msg[k] for k in ("receipts", "offers", "replace_empty") if k in msg}
    try:
        data = import_payload(payload)
    except ShoppingError as err:
        _error(connection, msg, err)
        return
    await _run(hass, connection, msg, lambda store: store.import_data(data))


@websocket_api.websocket_command({vol.Required("type"): "homebrain/shopping/overview"})
@require_access
@websocket_api.async_response
async def websocket_shopping_overview(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    items = await _open_items(hass, connection, msg)
    today = dt_util.now().date()
    await _run(hass, connection, msg, lambda store: store.overview(items, today))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/history",
        vol.Optional("shop"): vol.Any(None, _SHOP),
        vol.Optional("text"): vol.Any(None, vol.All(str, vol.Length(max=80))),
        vol.Optional("month"): vol.Any(None, vol.All(str, vol.Match(r"^\d{4}-(0[1-9]|1[0-2])$"))),
        vol.Optional("page", default=0): vol.All(int, vol.Range(min=0, max=10000)),
        vol.Optional("page_size", default=20): vol.All(int, vol.Range(min=1, max=100)),
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_history(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    def job(store: ShoppingStore) -> dict[str, Any]:
        return store.history(
            shop=msg.get("shop"),
            text=(msg.get("text") or "").strip() or None,
            month=msg.get("month"),
            page=msg["page"],
            page_size=msg["page_size"],
        )

    await _run(hass, connection, msg, job)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/product",
        vol.Required("product_id"): vol.All(int, vol.Range(min=1)),
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_product(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    await _run(hass, connection, msg, lambda store: store.product(msg["product_id"]))


MATCH_ACTIONS: Final = ("confirm", "reject", "reset", "merge", "rename", "size")


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/match",
        vol.Required("action"): vol.In(MATCH_ACTIONS),
        vol.Optional("text"): _TEXT,
        vol.Optional("product_id"): vol.All(int, vol.Range(min=1)),
        vol.Optional("offer"): {vol.Required("shop"): _SHOP, vol.Required("name"): _TEXT},
        vol.Optional("into"): vol.All(int, vol.Range(min=1)),
        vol.Optional("name"): vol.Any(None, vol.All(str, vol.Strip, vol.Length(max=120))),
        vol.Optional("size"): vol.Any(None, vol.All(str, vol.Strip, vol.Length(max=40))),
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_match(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    def job(store: ShoppingStore) -> dict[str, Any]:
        return apply_match(store, msg)

    await _run(hass, connection, msg, job)


def apply_match(store: ShoppingStore, msg: dict[str, Any]) -> dict[str, Any]:
    """One person's matching edit; decisions are used from then on and survive re-import."""
    action = msg["action"]
    if action in ("confirm", "reject", "reset"):
        if not msg.get("text"):
            raise ShoppingError(INVALID_FIELD, "text")
        if "offer" in msg:
            target = f"o:{msg['offer']['shop']}:{fold(msg['offer']['name'])}"
        elif "product_id" in msg:
            target = f"p:{msg['product_id']}"
        else:
            raise ShoppingError(INVALID_FIELD, "product_id")
        decision = {"confirm": CONFIRMED, "reject": REJECTED, "reset": None}[action]
        store.decide(rules.subject_key(msg["text"]), target, decision)
        return {"ok": True, "subject": rules.subject_key(msg["text"]), "target": target}
    if "product_id" not in msg:
        raise ShoppingError(INVALID_FIELD, "product_id")
    if action == "merge":
        if "into" not in msg:
            raise ShoppingError(INVALID_FIELD, "into")
        return store.merge(msg["product_id"], msg["into"])
    if action == "rename":
        return store.set_product(msg["product_id"], own_name=msg.get("name") or None)
    size = msg.get("size") or None
    if size is not None and parse_size(size) is None:
        raise ShoppingError(INVALID_FIELD, "size")
    return store.set_product(msg["product_id"], size_text=size)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/receipt/delete",
        vol.Required("receipt_id"): vol.All(str, vol.Length(min=1, max=80)),
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_receipt_delete(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    await _run(hass, connection, msg, lambda store: store.delete_receipt(msg["receipt_id"]))


def recipe_lines(
    recipe: dict[str, Any], servings: int, open_items: list[dict[str, Any]] | None
) -> dict[str, Any]:
    """Proposed list lines for a recipe scaled to ``servings`` plus what is already listed."""
    base = recipe.get("servings")
    factor = servings / base if base else 1.0
    lines = []
    for ingredient in recipe.get("ingredients") or []:
        qty = ingredient.get("qty")
        amount = None if qty is None else round(qty * factor, 2)
        unit = ingredient.get("unit")
        parts = [_amount(amount) if amount is not None else None, unit, ingredient["name"]]
        on_list = [
            {"uid": item["uid"], "summary": item["summary"], "match": level}
            for item in open_items or []
            if (level := match_level(ingredient["name"], rules.list_quantity(item["summary"])[1]))
        ]
        lines.append(
            {
                "name": ingredient["name"],
                "qty": amount,
                "unit": unit,
                "group": ingredient.get("group"),
                "text": " ".join(p for p in parts if p),
                "on_list": on_list,
            }
        )
    return {
        "recipe_id": recipe["id"],
        "servings": servings,
        "scaled": bool(base),
        "list_available": open_items is not None,
        "lines": lines,
    }


def _amount(value: float) -> str:
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return text.replace(".", ",")


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/recipe",
        vol.Required("recipe_id"): vol.All(str, vol.Match(r"^[0-9a-f]{32}$")),
        vol.Required("servings"): vol.All(int, vol.Range(min=1, max=99)),
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_recipe(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    # Public Recepty API only; a disabled module or a missing recipes.db is "not found".
    if module_states(hass).get(
        "recipes"
    ) == STATE_DISABLED or not await hass.async_add_executor_job(
        recipes_ws.recipes_db_path(hass).exists
    ):
        connection.send_error(msg["id"], "not_found", "Recept nenalezen")
        return
    recipe_store = await recipes_ws.async_get_store(hass)
    try:
        recipe = await hass.async_add_executor_job(recipe_store.get, msg["recipe_id"])
    except RecipeError:
        connection.send_error(msg["id"], "not_found", "Recept nenalezen")
        return
    items = await _open_items(hass, connection, msg)
    connection.send_result(msg["id"], recipe_lines(recipe, msg["servings"], items))


COMMANDS: Final = (
    websocket_shopping_import,
    websocket_shopping_overview,
    websocket_shopping_history,
    websocket_shopping_product,
    websocket_shopping_match,
    websocket_shopping_receipt_delete,
    websocket_shopping_recipe,
)
