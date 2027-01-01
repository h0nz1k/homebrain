"""WebSocket API of Nákupy (``homebrain/shopping/*``), part of the Rodina module.

* ``import`` – HA admin only: receipts + offers from an outside tool (all-or-nothing).
* ``receipt/delete`` – HA admin only.
* ``overview`` / ``history`` / ``product`` / ``recipe`` – owner + adult (read).
* ``match`` – owner + adult: confirm / reject / reset / merge / rename / size.

Nákupy page (#291, module ``shopping``, ``TIPS_COMMANDS``):

* ``offers`` – owner + adult (like the reads above): paged offers, views, counts, leaflets.
* ``list/add`` / ``list/undo`` – owner + adult: add one item to the configured list and
  return its uid; undo removes only a uid this user added through ``list/add`` in the last
  10 minutes.
* ``list/update`` / ``list/remove`` / ``list/clear_done`` – owner + adult: tick, rename or
  delete an item that is on the list right now, or remove the completed uids just read.
  Services: ``todo.add_item``, ``todo.update_item``, ``todo.remove_item`` and
  ``todo.get_items``, only on the configured entity.
* ``list/move`` – owner + adult: reorder one open item. There is no todo service for
  moving; the live entity is found through the entity registry platform and
  ``entity_platform.async_get_platforms``, then ``async_move_todo_item`` runs only when
  the entity supports ``MOVE_TODO_ITEM``.

Why: purchases are private household data; child, kiosk, guest and the custom role get none
of it (``roles.py``, role-bound like the other adult-only Rodina commands).
Where it ends: HomeBrain makes no outgoing request here. Besides the list writes above
the todo list is only read (``todo.get_items``, like ``family/get``). ``family/shopping/*``
is unchanged. A missing or failing todo entity leaves history working and the overview
says the list is unavailable. ``on_list`` and usual-goods exclusion still count only open
items; ``offers.list`` also returns completed ones (``done``) and ``can_move``.
Logs carry counts only, never item names, stores, receipt ids or payloads.
"""

from __future__ import annotations

import asyncio
import logging
import time
from pathlib import Path
from typing import Any, Final

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.components.todo import TodoListEntityFeature
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity_platform import async_get_platforms
from homeassistant.util import dt as dt_util

from ..const import DOMAIN
from ..family import model as family_model
from ..family.ws_common import _bindings, _service, family_options
from ..modules import STATE_DISABLED, module_states
from ..recipes import websocket as recipes_ws
from ..recipes.store import RecipeError
from ..roles import require_access
from . import diet, rules, tips
from .matching import CONFIRMED, REJECTED, fold, match_level
from .sizes import parse_size
from .store import NOT_FOUND, ShoppingStore
from .validate import INVALID_FIELD, ShoppingError, import_payload

_LOGGER = logging.getLogger(__name__)
_STORE_KEY: Final = "shopping_store"
_STORE_LOCK_KEY: Final = "shopping_store_lock"
_ADDED_KEY: Final = "shopping_list_added"
UNDO_SECONDS: Final = 600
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


async def async_cleanup_photos(hass: HomeAssistant) -> None:
    """Prune staging on setup when a shopping database already exists."""
    if await hass.async_add_executor_job(shopping_db_path(hass).is_file):
        try:
            store = await async_get_store(hass)
            await hass.async_add_executor_job(store.cleanup_photos)
        except Exception:  # noqa: BLE001 - unrelated HA modules can still start
            _LOGGER.warning("photo_cleanup_failed")


async def async_warm_offers(hass: HomeAssistant) -> None:
    """Prepare the offers listing after start or import (#300); a failure only costs speed."""
    if not await hass.async_add_executor_job(shopping_db_path(hass).is_file):
        return
    try:
        store = await async_get_store(hass)
        await hass.async_add_executor_job(store.warm_offers, dt_util.now().date())
    except Exception:  # noqa: BLE001 - the page prepares the listing itself
        _LOGGER.warning("offers_warm_failed")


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


def _list_entity(hass: HomeAssistant) -> str | None:
    """The configured shopping list entity (Rodina binding / option), if it exists."""
    eid = family_model.shopping_entity(
        hass.states.async_all(), _bindings(hass), family_options(hass)
    )
    if not eid or hass.states.get(eid) is None:
        return None
    return eid


def _todo_entity(hass: HomeAssistant, eid: str) -> Any:
    """The live todo entity for ``eid``, or ``None`` when it is not loaded.

    Home Assistant has no public getter for a todo entity object. The lookup uses the
    entity registry platform and ``async_get_platforms``; a missing registry entry,
    platform or entity all count as „component missing“ and the caller treats the list
    as unable to move. This does not read ``hass.data`` of the todo integration.
    """
    registry_entry = er.async_get(hass).async_get(eid)
    if registry_entry is None:
        return None
    for platform in async_get_platforms(hass, registry_entry.platform):
        entity = platform.entities.get(eid)
        if entity is not None:
            return entity
    return None


def _can_move(hass: HomeAssistant, eid: str | None) -> bool:
    """True when the configured list can reorder items (``MOVE_TODO_ITEM``)."""
    if not eid:
        return False
    entity = _todo_entity(hass, eid)
    features = getattr(entity, "supported_features", 0) or 0
    return bool(features & TodoListEntityFeature.MOVE_TODO_ITEM)


async def _list_items(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> list[dict[str, Any]] | None:
    """All todo items with ``done``, or ``None`` when the list is missing or fails."""
    if (eid := _list_entity(hass)) is None:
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
        {
            "uid": i.get("uid"),
            "summary": i.get("summary") or "",
            "done": i.get("status") == "completed",
        }
        for i in items
        if i.get("uid")
    ]


async def _open_items(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> list[dict[str, Any]] | None:
    """Open todo items, or ``None`` when the list is missing or fails (history still works)."""
    items = await _list_items(hass, connection, msg)
    if items is None:
        return None
    return [{"uid": i["uid"], "summary": i["summary"]} for i in items if not i["done"]]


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
    hass.async_create_background_task(async_warm_offers(hass), "homebrain_shopping_warm")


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


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/offers",
        vol.Optional("text"): vol.Any(None, vol.All(str, vol.Length(max=80))),
        vol.Optional("shops", default=list): vol.All([_SHOP], vol.Length(max=20)),
        vol.Optional("view", default="for_you"): vol.In(tips.VIEWS),
        vol.Optional("sort", default="ending"): vol.In(tips.SORTS),
        vol.Optional("page", default=0): vol.All(int, vol.Range(min=0, max=10000)),
        vol.Optional("page_size", default=tips.PAGE_SIZE): vol.All(
            int, vol.Range(min=1, max=tips.PAGE_SIZE_MAX)
        ),
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_offers(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    items = await _list_items(hass, connection, msg)
    today = dt_util.now().date()
    store = await async_get_store(hass)

    def job(store: ShoppingStore) -> dict[str, Any]:
        return store.offers(
            items,
            today,
            text=(msg.get("text") or "").strip() or None,
            shops=msg["shops"],
            view=msg["view"],
            sort=msg["sort"],
            page=msg["page"],
            page_size=msg["page_size"],
        )

    try:
        result = await hass.async_add_executor_job(job, store)
    except ShoppingError as err:
        _error(connection, msg, err)
        return
    result["list"]["can_move"] = bool(
        result["list"]["available"] and _can_move(hass, _list_entity(hass))
    )
    connection.send_result(msg["id"], result)


def _added(hass: HomeAssistant) -> dict[str, tuple[str, float]]:
    """``uid -> (user_id, monotonic time)`` of items added through ``list/add``."""
    return hass.data.setdefault(DOMAIN, {}).setdefault(_ADDED_KEY, {})


def _prune(added: dict[str, tuple[str, float]], now: float) -> None:
    for uid in [uid for uid, (_user, at) in added.items() if now - at > UNDO_SECONDS]:
        del added[uid]


async def _uids(hass: HomeAssistant, connection: Any, msg: dict[str, Any], eid: str) -> dict:
    resp = await _service(hass, connection, msg, "todo", "get_items", {}, {"entity_id": eid}, True)
    return {
        i["uid"]: i.get("summary") or ""
        for i in (resp or {}).get(eid, {}).get("items", [])
        if i.get("uid")
    }


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/list/add",
        vol.Required("summary"): vol.All(str, vol.Strip, vol.Length(min=1, max=120)),
        vol.Optional("diet", default=[]): vol.All([vol.In(diet.DIETS)], vol.Length(max=2)),
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_list_add(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    """Add one item to the configured list; the uid is learnt by diffing ``get_items``.

    ``diet`` (the offer's labels) is kept in the text when the name does not say it.
    """
    if (eid := _list_entity(hass)) is None:
        connection.send_error(msg["id"], "not_configured", "Nákupní seznam není nastaven")
        return
    summary = diet.item_text(msg["summary"], msg["diet"])
    try:
        before = await _uids(hass, connection, msg, eid)
        await _service(
            hass, connection, msg, "todo", "add_item", {"item": summary}, {"entity_id": eid}
        )
        after = await _uids(hass, connection, msg, eid)
    except (HomeAssistantError, vol.Invalid):
        _LOGGER.debug("Shopping list add failed")
        connection.send_error(msg["id"], "service_failed", "Nákupní seznam je nedostupný")
        return
    new = [uid for uid, text in after.items() if uid not in before and text == summary]
    uid = new[-1] if len(new) >= 1 else None
    if uid is not None:
        added = _added(hass)
        now = time.monotonic()
        _prune(added, now)
        added[uid] = (connection.user.id, now)
    connection.send_result(
        msg["id"], {"uid": uid, "summary": summary, "diet": diet.item_labels(summary)}
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/list/undo",
        vol.Required("uid"): vol.All(str, vol.Length(min=1, max=255)),
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_list_undo(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    """Remove an item this user added through ``list/add`` within the last 10 minutes."""
    added = _added(hass)
    _prune(added, time.monotonic())
    record = added.get(msg["uid"])
    if record is None or record[0] != connection.user.id:
        connection.send_error(msg["id"], "not_found", "Položku už nejde vrátit")
        return
    if (eid := _list_entity(hass)) is None:
        connection.send_error(msg["id"], "not_configured", "Nákupní seznam není nastaven")
        return
    try:
        await _service(
            hass, connection, msg, "todo", "remove_item", {"item": [msg["uid"]]}, {"entity_id": eid}
        )
    except (HomeAssistantError, vol.Invalid):
        _LOGGER.debug("Shopping list undo failed")
        connection.send_error(msg["id"], "service_failed", "Nákupní seznam je nedostupný")
        return
    added.pop(msg["uid"], None)
    connection.send_result(msg["id"], {"ok": True})


async def _require_uid(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any], uid: str
) -> dict[str, Any] | None:
    """The current list row for ``uid``, or ``None`` after sending ``not_found``."""
    items = await _list_items(hass, connection, msg)
    if items is None:
        connection.send_error(msg["id"], "service_failed", "Nákupní seznam je nedostupný")
        return None
    found = next((item for item in items if item["uid"] == uid), None)
    if found is None:
        connection.send_error(msg["id"], "not_found", "Položka na seznamu není")
        return None
    return found


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/list/update",
        vol.Required("uid"): vol.All(str, vol.Length(min=1, max=255)),
        vol.Optional("summary"): vol.All(str, vol.Strip, vol.Length(min=1, max=120)),
        vol.Optional("done"): bool,
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_list_update(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    """Rename and/or tick one item that is on the configured list right now."""
    if "summary" not in msg and "done" not in msg:
        connection.send_error(msg["id"], "invalid_format", "Neplatné pole: summary")
        return
    if (eid := _list_entity(hass)) is None:
        connection.send_error(msg["id"], "not_configured", "Nákupní seznam není nastaven")
        return
    if await _require_uid(hass, connection, msg, msg["uid"]) is None:
        return
    data: dict[str, Any] = {"item": msg["uid"]}
    if "summary" in msg:
        data["rename"] = msg["summary"]
    if "done" in msg:
        data["status"] = "completed" if msg["done"] else "needs_action"
    try:
        await _service(hass, connection, msg, "todo", "update_item", data, {"entity_id": eid})
    except (HomeAssistantError, vol.Invalid):
        _LOGGER.debug("Shopping list update failed")
        connection.send_error(msg["id"], "service_failed", "Nákupní seznam je nedostupný")
        return
    connection.send_result(msg["id"], {"ok": True})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/list/remove",
        vol.Required("uid"): vol.All(str, vol.Length(min=1, max=255)),
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_list_remove(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    """Delete one item that is on the configured list right now."""
    if (eid := _list_entity(hass)) is None:
        connection.send_error(msg["id"], "not_configured", "Nákupní seznam není nastaven")
        return
    if await _require_uid(hass, connection, msg, msg["uid"]) is None:
        return
    try:
        await _service(
            hass, connection, msg, "todo", "remove_item", {"item": [msg["uid"]]}, {"entity_id": eid}
        )
    except (HomeAssistantError, vol.Invalid):
        _LOGGER.debug("Shopping list remove failed")
        connection.send_error(msg["id"], "service_failed", "Nákupní seznam je nedostupný")
        return
    _added(hass).pop(msg["uid"], None)
    connection.send_result(msg["id"], {"ok": True})


@websocket_api.websocket_command({vol.Required("type"): "homebrain/shopping/list/clear_done"})
@require_access
@websocket_api.async_response
async def websocket_shopping_list_clear_done(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    """Remove exactly the completed uids read in this call, nothing added meanwhile."""
    if (eid := _list_entity(hass)) is None:
        connection.send_error(msg["id"], "not_configured", "Nákupní seznam není nastaven")
        return
    try:
        items = await _list_items(hass, connection, msg)
    except (HomeAssistantError, vol.Invalid):
        items = None
    if items is None:
        connection.send_error(msg["id"], "service_failed", "Nákupní seznam je nedostupný")
        return
    uids = [item["uid"] for item in items if item["done"] and item["uid"]]
    if uids:
        try:
            await _service(
                hass, connection, msg, "todo", "remove_item", {"item": uids}, {"entity_id": eid}
            )
        except (HomeAssistantError, vol.Invalid):
            _LOGGER.debug("Shopping list clear_done failed")
            connection.send_error(msg["id"], "service_failed", "Nákupní seznam je nedostupný")
            return
        added = _added(hass)
        for uid in uids:
            added.pop(uid, None)
    connection.send_result(msg["id"], {"ok": True, "removed": len(uids)})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homebrain/shopping/list/move",
        vol.Required("uid"): vol.All(str, vol.Length(min=1, max=255)),
        vol.Optional("previous_uid"): vol.All(str, vol.Length(min=1, max=255)),
    }
)
@require_access
@websocket_api.async_response
async def websocket_shopping_list_move(
    hass: HomeAssistant, connection: Any, msg: dict[str, Any]
) -> None:
    """Move one open item after ``previous_uid``, or to the first place when it is omitted.

    Both uids must be on the list right now and still open. The shopping_list platform
    inserts the item immediately after ``previous_uid`` in the stored order, so a completed
    item that sat between two open ones stays put relative to the rest of the list.
    """
    previous = msg.get("previous_uid")
    if previous is not None and previous == msg["uid"]:
        connection.send_error(msg["id"], "invalid_format", "Neplatné pole: previous_uid")
        return
    if (eid := _list_entity(hass)) is None:
        connection.send_error(msg["id"], "not_configured", "Nákupní seznam není nastaven")
        return
    items = await _list_items(hass, connection, msg)
    if items is None:
        connection.send_error(msg["id"], "service_failed", "Nákupní seznam je nedostupný")
        return
    by_uid = {item["uid"]: item for item in items}
    moved = by_uid.get(msg["uid"])
    if moved is None or moved["done"]:
        connection.send_error(msg["id"], "not_found", "Položka na seznamu není")
        return
    if previous is not None:
        neighbour = by_uid.get(previous)
        if neighbour is None or neighbour["done"]:
            connection.send_error(msg["id"], "not_found", "Položka na seznamu není")
            return
    entity = _todo_entity(hass, eid)
    features = getattr(entity, "supported_features", 0) or 0
    if entity is None or not (features & TodoListEntityFeature.MOVE_TODO_ITEM):
        connection.send_error(msg["id"], "not_supported", "Seznam neumí měnit pořadí")
        return
    try:
        await entity.async_move_todo_item(uid=msg["uid"], previous_uid=previous)
    except HomeAssistantError:
        _LOGGER.debug("Shopping list move failed")
        connection.send_error(msg["id"], "service_failed", "Nákupní seznam je nedostupný")
        return
    connection.send_result(msg["id"], {"ok": True})


# Registered under the module ``shopping`` (the Nákupy page), not ``family``.
TIPS_COMMANDS: Final = (
    websocket_shopping_offers,
    websocket_shopping_list_add,
    websocket_shopping_list_undo,
    websocket_shopping_list_update,
    websocket_shopping_list_remove,
    websocket_shopping_list_clear_done,
    websocket_shopping_list_move,
)

COMMANDS: Final = (
    websocket_shopping_import,
    websocket_shopping_overview,
    websocket_shopping_history,
    websocket_shopping_product,
    websocket_shopping_match,
    websocket_shopping_receipt_delete,
    websocket_shopping_recipe,
)
