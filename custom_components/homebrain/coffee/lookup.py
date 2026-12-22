"""Read-only proposals from EAN, a public product page or a label photo."""

from __future__ import annotations

import asyncio
import re
import time
from base64 import b64encode
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urljoin, urlsplit

from ..label_photo import ai_entity, label_photos, write_label
from ..product_image import image_dimensions, to_webp, to_webp_full
from ..product_lookup import LookupError, decode_photo, ld_products, off_product
from ..safe_fetch import SafeFetcher
from .domain import (
    COFFEE_TEXT,
    FORMS,
    SPECIES,
    TASTE_VALUES,
    CoffeeError,
    _number,
    end_date,
    valid_ean,
)

_OFF_FIELDS = "product_name_cs,product_name,brands,product_quantity,product_quantity_unit"
_AI_TEXT = tuple(field for field in COFFEE_TEXT if field not in ("note", "source", "confidence"))
_AI_FIELDS = (
    *_AI_TEXT,
    "bestBefore",
    "roastedOn",
    "form",
    "species",
    "roastLevel",
    *TASTE_VALUES,
    "arabicaPercent",
    "defaultWeightG",
)
_PHOTO_PROMPT = (
    "Transcribe only legible coffee label facts. Omit unknown fields or return null. "
    "Return name, brand (roaster), line, originCountry, originRegion, process, "
    "species (arabica/robusta/blend), "
    "roastLevel, intensity, acidity, bitterness, body, sweetness: transcribe the printed "
    "fraction verbatim (e.g. 2/5), only when the denominator 5 is explicit. Never convert scales. "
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


_SCALE = r"(?P<value>[1-5](?:[.,][05])?)\s*(?:/|z|out of)\s*5\b(?![.,]\d|\s*/)"
_TASTE_TERMS = {
    "intensity": "intensity|intenzita",
    "acidity": "acidity|kyselost",
    "bitterness": "bitterness|hořkost",
    "body": "body|plnost|tělo",
    "sweetness": "sweetness|sladkost",
    "roastLevel": "roast(?: level)?|(?:stupeň )?pražení",
}


def _scale(match: re.Match | None, field: str) -> float | None:
    if match is None:
        return None
    value = float(match["value"].replace(",", "."))
    try:
        _number(value, field, 1, 5, 1 if field == "roastLevel" else 0.5)
    except CoffeeError:
        return None
    return value


def _srcset(value: str) -> list[str]:
    """Read declared image URLs, considering the widest or highest density first."""
    variants = []
    for entry in value.split(","):
        parts = entry.split()
        if parts and not parts[0].startswith("data:"):
            descriptor = parts[1] if len(parts) == 2 else "1x"
            if re.fullmatch(r"[0-9]+(?:\.[0-9]+)?[wx]", descriptor):
                variants.append((float(descriptor[:-1]), parts[0]))
    return [url for _, url in sorted(variants, reverse=True)]


class _ProductPage(HTMLParser):
    """Read page text and group explicitly linked photo variants."""

    def __init__(self) -> None:
        super().__init__()
        self.text: list[str] = []
        self.skip: str | None = None
        self.social: list[str] = []
        self.images: list[tuple[list[str], bool]] = []
        self.link = ""
        self.picture: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if tag in {"script", "style", "template"} and self.skip is None:
            self.skip = tag
        if self.skip is not None:
            return
        attrs = {key: value or "" for key, value in attrs}
        if tag == "meta" and (attrs.get("property") or attrs.get("name")) in {
            "og:image",
            "og:image:url",
            "og:image:secure_url",
        }:
            self.social.append(attrs.get("content", ""))
        if tag == "a":
            href = attrs.get("href", "")
            direct = re.search(r"\.(?:jpe?g|png|webp)(?:[?#]|$)", href, re.I)
            gallery = any(key in attrs for key in ("data-lightbox", "data-fancybox", "download"))
            self.link = href if direct or gallery else ""
        if tag == "picture":
            self.picture = []
        if tag == "source" and self.picture is not None:
            self.picture.extend(_srcset(attrs.get("srcset", "")))
        if tag == "img":
            variants = [
                self.link,
                attrs.get("data-full", ""),
                attrs.get("data-zoom-image", ""),
                *_srcset(attrs.get("srcset", "")),
                *_srcset(attrs.get("data-srcset", "")),
                *(self.picture or []),
                attrs.get("data-src", ""),
                attrs.get("src", ""),
            ]
            product_hint = "image" in attrs.get("itemprop", "").split() or bool(
                re.search(r"product|gallery|packshot", attrs.get("class", ""), re.I)
            )
            self.images.append((variants, product_hint))

    def handle_endtag(self, tag: str) -> None:
        if self.skip == tag:
            self.skip = None
        if tag == "a":
            self.link = ""
        if tag == "picture":
            self.picture = None

    def handle_data(self, data: str) -> None:
        if self.skip is None:
            self.text.append(data.strip())


def _structured_images(value: object) -> list[str]:
    items = value if isinstance(value, list) else [value]
    return [
        url
        for item in items
        for url in (
            (item.get("contentUrl"), item.get("url")) if isinstance(item, dict) else (item,)
        )
        if isinstance(url, str)
    ]


def _photo_candidates(parser: _ProductPage, product: dict, base: str) -> list[str]:
    def resolve(values: list[str]) -> list[str]:
        urls = []
        for value in values:
            if value and not value.startswith("data:"):
                try:
                    url = urljoin(base, value)
                    if urlsplit(url).scheme == "https":
                        urls.append(url)
                except ValueError:
                    continue
        return urls

    seeds = resolve([*parser.social, *_structured_images(product.get("image"))])
    variants = []
    for group, product_hint in parser.images:
        urls = resolve(group)
        if (
            product_hint
            or any(url in seeds for url in urls)
            or (not seeds and len(parser.images) == 1)
        ):
            variants.extend(urls)
    # Bound server-side work even if a page advertises hundreds of variants.
    return list(dict.fromkeys([*variants, *seeds]))[:16]


def _page_fields(page: str, base: str = "") -> tuple[dict, list[str]]:
    parser = _ProductPage()
    parser.feed(page)
    products = ld_products(page)
    product = products[0] if products else {}
    brand = product.get("brand")
    description = product.get("description")
    properties = product.get("additionalProperty", [])
    if isinstance(properties, dict):
        properties = [properties]
    if isinstance(properties, list):
        parser.text.extend(
            f"{item.get('name')} {item.get('value')}"
            for item in properties
            if isinstance(item, dict)
        )
    if isinstance(description, str):
        details = _ProductPage()
        details.feed(description)
        parser.text.extend(details.text)
    text = " ".join(parser.text)
    fields = {
        "name": _text(product.get("name")),
        "description": _text(description),
        "brand": _text(brand.get("name") if isinstance(brand, dict) else brand),
        **{
            field: _scale(re.search(rf"\b(?:{terms})\s*[:–-]?\s*{_SCALE}", text, re.I), field)
            for field, terms in _TASTE_TERMS.items()
        },
    }

    return fields, _photo_candidates(parser, product, base)


async def _product_photo(hass: Any, fetch: SafeFetcher, urls: list[str]) -> dict | None:
    """Preview the largest acceptable photo from URLs declared by the product page."""
    candidates = []
    download_slots = asyncio.Semaphore(4)

    async def inspect(url: str) -> None:
        async with download_slots:
            try:
                raw, _, _ = await fetch.get(url, "image")
                width, height = await hass.async_add_executor_job(image_dimensions, raw)
                candidates.append((width, height, url, raw))
            except (LookupError, ValueError):
                return

    try:
        async with asyncio.timeout(18):
            await asyncio.gather(*(inspect(url) for url in urls))
    except TimeoutError:
        pass

    for width, height, url, raw in sorted(
        candidates, key=lambda item: (item[0] * item[1], max(item[:2])), reverse=True
    ):
        try:
            await hass.async_add_executor_job(to_webp_full, raw)
            thumb = await hass.async_add_executor_job(to_webp, raw)
        except LookupError:
            continue
        return {
            "sourceUrl": url,
            "previewUrl": "data:image/webp;base64," + b64encode(thumb).decode("ascii"),
            "width": width,
            "height": height,
        }
    return None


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
        ("arabicaPercent", 0, 100),
    ):
        value = raw.get(key)
        try:
            number = float(value)
            fields[key] = number if low <= number <= high else None
        except (TypeError, ValueError, OverflowError):
            fields[key] = None
    for key in _TASTE_TERMS:
        printed = _text(raw.get(key))
        fields[key] = _scale(re.fullmatch(_SCALE, printed, re.I) if printed else None, key)
    if any(fields[key] is not None for key in _TASTE_TERMS):
        fields["tasteSource"] = "producer"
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
    image = None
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
        raw, final, _type = await fetch.get(url, "page")
        fields, urls = await hass.async_add_executor_job(
            _page_fields, raw.decode("utf-8", "replace"), final
        )
        if urls:
            image = await _product_photo(hass, fetch, urls)
    elif photo := inputs.get("photo"):
        provider = "ai_task"
        fields = await _photo(hass, photo)
    else:
        raise CoffeeError("LOOKUP_INPUT_REQUIRED")
    proposal = {"provider": provider, "fields": fields}
    if image is not None:
        proposal["image"] = image
    return {"proposals": [proposal] if image is not None or any(fields.values()) else []}
