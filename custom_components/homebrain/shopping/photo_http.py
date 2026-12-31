"""Authenticated streaming photo upload and private reads for shopping records."""

import sqlite3
from datetime import timedelta
from http import HTTPStatus

from aiohttp import BodyPartReader, web
from homeassistant.components.http import HomeAssistantView
from homeassistant.components.http.auth import async_sign_path

from ..product_image import MAX_RECEIPT_IMAGE_BYTES, to_receipt_webp
from ..roles import user_allowed
from .validate import ShoppingError
from .ws import async_get_store

UPLOAD_URL = "/api/homebrain/shopping/photos"
FILE_URL = UPLOAD_URL + "/{photo_id}"


class PhotoUploadView(HomeAssistantView):
    """Stage a single multipart file for the authenticated uploader."""

    url = UPLOAD_URL
    name = "api:homebrain:shopping:photos"
    requires_auth = True

    async def post(self, request: web.Request) -> web.Response:
        """Bound the stream before decoding the image in the executor."""
        hass = request.app["hass"]
        user = request.get("hass_user")
        if not user_allowed(hass, user, "homebrain/shopping/receipt/save"):
            return self.json_message("unauthorized", HTTPStatus.FORBIDDEN)
        if (request.content_length or 0) > MAX_RECEIPT_IMAGE_BYTES + 65536:
            return self.json_message("too_large", HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
        try:
            reader = await request.multipart()
            part = await reader.next()
            if not isinstance(part, BodyPartReader) or part.name != "file":
                return self.json_message("missing_file", HTTPStatus.BAD_REQUEST)
            data = bytearray()
            while chunk := await part.read_chunk(65536):
                if len(data) + len(chunk) > MAX_RECEIPT_IMAGE_BYTES:
                    return self.json_message("too_large", HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
                data.extend(chunk)
        except (ValueError, AssertionError, KeyError):
            return self.json_message("bad_request", HTTPStatus.BAD_REQUEST)
        try:
            image = await hass.async_add_executor_job(to_receipt_webp, bytes(data), ShoppingError)
        except ShoppingError as err:
            if err.code == "ENRICH_IMAGE_TOO_LARGE":
                return self.json_message("too_large", HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            return self.json_message("unsupported_type", HTTPStatus.UNSUPPORTED_MEDIA_TYPE)
        try:
            store = await async_get_store(hass)
            photo_id = await hass.async_add_executor_job(store.stage_photo, image, user.id)
        except (OSError, sqlite3.Error):
            return self.json_message("photo_storage_failed", HTTPStatus.INTERNAL_SERVER_ERROR)
        return self.json({"photo_id": photo_id}, HTTPStatus.CREATED)


class PhotoFileView(HomeAssistantView):
    """Serve photos using HA bearer or signed path authentication and current read access."""

    url = FILE_URL
    name = "api:homebrain:shopping:photos:file"
    requires_auth = True

    async def get(self, request: web.Request, photo_id: str) -> web.Response:
        """Resolve a private photo without disclosing its on-disk name."""
        hass = request.app["hass"]
        user = request.get("hass_user")
        if not (
            user_allowed(hass, user, "homebrain/shopping/receipt/get")
            or user_allowed(hass, user, "homebrain/shopping/warranties")
        ):
            return web.Response(status=HTTPStatus.FORBIDDEN)
        try:
            store = await async_get_store(hass)
            data = await hass.async_add_executor_job(store.read_photo, photo_id, user.id)
        except ShoppingError:
            return web.Response(status=HTTPStatus.NOT_FOUND)
        except (OSError, sqlite3.Error):
            return web.Response(status=HTTPStatus.INTERNAL_SERVER_ERROR)
        return web.Response(
            body=data,
            content_type="image/webp",
            headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
        )


def sign_photos(hass, entry):
    """Replace internal photo ids with short-lived HA URLs bound to the calling session."""
    entry["photos"] = [
        {
            "id": photo_id,
            "url": async_sign_path(hass, FILE_URL.format(photo_id=photo_id), timedelta(minutes=5)),
        }
        for photo_id in entry["photos"]
    ]


VIEWS = (PhotoUploadView, PhotoFileView)
