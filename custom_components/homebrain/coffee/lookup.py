"""Read-only proposals from EAN, a public product page or a label photo."""

from __future__ import annotations

import asyncio
import time
from typing import Any

from ..label_photo import ai_entity, label_photos, write_label
from ..product_lookup import decode_photo, ld_products, off_product
from ..safe_fetch import SafeFetcher
from .domain import COFFEE_TEXT, FORMS, SPECIES, CoffeeError, end_date, valid_ean

_OFF_FIELDS = "product_name_cs,product_name,brands,product_quantity,product_quantity_unit"
_AI_TEXT = tuple(field for field in COFFEE_TEXT if field not in ("note", "source", "confidence"))
_AI_FIELDS = (
    *_AI_TEXT,
    "bestBefore",
    "roastedOn",
    "form",
    "species",
    "roastLevel",
    "arabicaPercent",
    "defaultWeightG",
)
_PHOTO_PROMPT = (
    "Transcribe only legible coffee label facts. Omit unknown fields or return null. "
    "Return name, brand (roaster), line, originCountry, originRegion, process, "
    "roastLevel (1–5 only when printed on that scale), species (arabica/robusta/blend), "
    "arabicaPercent, form (beans/ground/capsules/instant/other), defaultWeightG, "
    "flavourNotes, description, brewMethods, ean, bestBefore, and roastedOn. "
    "Use YYYY-MM-DD or YYYY-MM for bestBefore and YYYY-MM-DD for roastedOn. "
    "Keep the precision stated on the label. Never infer missing facts."
)


def providers_info(hass: Any) -> list[dict]:
    """Describe available proposal sources for the add form."""
    ai = "ai_task" in hass.config.components and ai_entity(hass, need_photo=True) is not None
    return [
        {"id": "openfoodfacts", "inputs": ["ean"], "available": True},
        {"id": "web_page", "inputs": ["url"], "available": True},
        {"id": "ai_task", "inputs": ["photo"], "available": ai},
    ]


def _text(value: object) -> str | None:
    return value.strip()[:400] or None if isinstance(value, str) else None


def _label_fields(raw: dict) -> dict:
    fields = {key: _text(raw.get(key)) for key in _AI_TEXT}
    ean = fields.get("ean")
    fields["ean"] = ean if ean and valid_ean(ean) else None
    for key in ("bestBefore", "roastedOn"):
        try:
            end_date(raw[key], month=key == "bestBefore")
            fields[key] = raw[key]
        except (KeyError, TypeError, ValueError):
            fields[key] = None
    for key, choices in (("form", FORMS), ("species", SPECIES)):
        fields[key] = raw.get(key) if raw.get(key) in choices else None
    for key, low, high in (
        ("defaultWeightG", 0.01, 100000),
        ("roastLevel", 1, 5),
        ("arabicaPercent", 0, 100),
    ):
        value = raw.get(key)
        try:
            number = float(value)
            fields[key] = (
                number
                if low <= number <= high and (key != "roastLevel" or number.is_integer())
                else None
            )
        except (TypeError, ValueError, OverflowError):
            fields[key] = None
    return fields


async def _photo(hass: Any, encoded: str) -> dict:
    from homeassistant.exceptions import HomeAssistantError  # noqa: PLC0415
    from homeassistant.helpers.selector import TextSelector  # noqa: PLC0415
    from probatio import Optional, Schema  # noqa: PLC0415

    entity = ai_entity(hass, need_photo=True) if "ai_task" in hass.config.components else None
    if entity is None:
        raise CoffeeError("LOOKUP_AI_UNAVAILABLE")
    # Imported here, after the guard: ai_task pulls in camera and its optional native stack,
    # so it is importable only where HA has already loaded it. No other module imports it for us.
    from homeassistant.components.ai_task import async_generate_data  # noqa: PLC0415

    raw, mime = await hass.async_add_executor_job(decode_photo, encoded)
    token, path = await hass.async_add_executor_job(
        write_label, hass.config.config_dir, raw, mime, "coffee"
    )
    label_photos(hass)[token] = (path, mime, time.monotonic())
    try:
        async with asyncio.timeout(90):
            result = await async_generate_data(
                hass,
                entity_id=entity,
                task_name="HomeBrain – etiketa kávy",
                instructions=_PHOTO_PROMPT,
                structure=Schema({Optional(field): TextSelector() for field in _AI_FIELDS}),
                attachments=[
                    {
                        "media_content_id": f"media-source://homebrain/label/{token}",
                        "media_content_type": mime,
                    }
                ],
            )
            data = result.as_dict().get("data")
            return _label_fields(data) if isinstance(data, dict) else {}
    except (TimeoutError, HomeAssistantError) as err:
        raise CoffeeError("LOOKUP_AI_FAILED") from err
    finally:
        label_photos(hass).pop(token, None)
        await hass.async_add_executor_job(path.unlink, True)


async def run_lookup(hass: Any, fetch: SafeFetcher | None, inputs: dict) -> dict:
    """Propose facts without changing the catalogue or retaining a label attachment."""
    fields = {}
    if ean := inputs.get("ean"):
        if not valid_ean(ean):
            raise CoffeeError("INVALID_FIELD", "ean")
        provider = "openfoodfacts"
        assert fetch is not None
        product = await off_product(fetch, ean, _OFF_FIELDS)
        if product is not None:
            quantity = product.get("product_quantity")
            factor = {"g": 1, "kg": 1000}.get(_text(product.get("product_quantity_unit")))
            weight = float(quantity) * factor if factor and type(quantity) in (float, int) else None
            fields = {
                "name": _text(product.get("product_name_cs")) or _text(product.get("product_name")),
                "brand": _text(product.get("brands")),
                "defaultWeightG": weight if weight and 0.01 <= weight <= 100000 else None,
                "ean": ean,
            }
    elif url := inputs.get("url"):
        provider = "web_page"
        assert fetch is not None
        raw, _final, _type = await fetch.get(url, "page")
        products = await hass.async_add_executor_job(ld_products, raw.decode("utf-8", "replace"))
        if products:
            product = products[0]
            brand = product.get("brand")
            fields = {
                "name": _text(product.get("name")),
                "description": _text(product.get("description")),
                "brand": _text(brand.get("name") if isinstance(brand, dict) else brand),
            }
    elif photo := inputs.get("photo"):
        provider = "ai_task"
        fields = await _photo(hass, photo)
    else:
        raise CoffeeError("LOOKUP_INPUT_REQUIRED")
    return {"proposals": [{"provider": provider, "fields": fields}] if any(fields.values()) else []}
