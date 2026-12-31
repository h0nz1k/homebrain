"""Shared ephemeral attachments and timeout handling for Home Assistant AI tasks."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable, Sequence
from contextlib import AsyncExitStack
from typing import Any

from homeassistant.exceptions import HomeAssistantError

from .label_photo import label_photos, write_label


class PhotoAIError(Exception):
    """Stable AI task error code without provider-supplied data."""


def service_task(hass: Any, entity: str, data: dict, *, prefer_default: bool = False):
    """Bind the public generate_data service and optional preferred-entity fallback."""

    async def call(attachments):
        payload = {**data, "attachments": attachments} if attachments else data
        if prefer_default:
            try:
                return await hass.services.async_call(
                    "ai_task", "generate_data", payload, blocking=True, return_response=True
                )
            except HomeAssistantError:
                pass
        return await hass.services.async_call(
            "ai_task",
            "generate_data",
            {**payload, "entity_id": entity},
            blocking=True,
            return_response=True,
        )

    return call


async def photo_task(
    hass: Any,
    photos: Sequence[tuple[bytes, str]],
    call: Callable[[list[dict]], Awaitable[Any]],
    *,
    timeout_s: float,
    catalogue: str | None = None,
    writer=write_label,
    mapped_errors: tuple[type[Exception], ...] = (Exception,),
) -> Any:
    """Stage ordered files, run an AI task, and remove temporary media on exit."""
    async with AsyncExitStack() as cleanup:
        attachments = []
        for image, mime in photos:
            args = (hass.config.config_dir, image, mime)
            if catalogue is not None:
                args = (*args, catalogue)
            job = hass.async_add_executor_job(writer, *args)
            # Executor work can outlive cancellation, so recover its path for cleanup.
            try:
                token, path = await asyncio.shield(job)
            except asyncio.CancelledError:
                token, path = await job
                await hass.async_add_executor_job(path.unlink, True)
                raise
            cleanup.push_async_callback(_remove_attachment, hass, token, path)
            mime = mime or "image/jpeg"
            label_photos(hass)[token] = (path, mime, time.monotonic())
            attachments.append(
                {
                    "media_content_id": f"media-source://homebrain/label/{token}",
                    "media_content_type": mime,
                }
            )
        try:
            async with asyncio.timeout(timeout_s):
                return await call(attachments)
        except TimeoutError:
            raise PhotoAIError("ai_timeout") from None
        except mapped_errors:
            raise PhotoAIError("ai_failed") from None


async def _remove_attachment(hass, token, path):
    label_photos(hass).pop(token, None)
    await hass.async_add_executor_job(path.unlink, True)
