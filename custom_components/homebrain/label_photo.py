"""Ephemeral attachments and AI capability detection shared by catalogue lookups."""

from __future__ import annotations

import os
import secrets
import time
from pathlib import Path
from typing import Any

from .const import DOMAIN

LABEL_TTL_S = 300


def ai_entities(hass: Any) -> list[tuple[str, int]]:
    """Read available AI Task capabilities from HA state."""
    out = []
    for state in hass.states.async_all("ai_task"):
        features = state.attributes.get("supported_features") or 0
        if isinstance(features, int) and features & 1 and state.state != "unavailable":
            out.append((state.entity_id, features))
    return out


def ai_entity(hass: Any, need_photo: bool) -> str | None:
    """First capable ``ai_task`` entity (sorted); only a fallback, see ``AiTaskProvider``.

    The owner's preferred entity is not read here: it lives in ``ai_task``'s private
    ``hass.data`` (#27). ``ai_task.generate_data`` without ``entity_id`` uses it publicly.
    """
    entities = dict(ai_entities(hass))
    for entity_id in sorted(entities):
        if not need_photo or entities[entity_id] & 2:
            return entity_id
    return None


def label_photos(hass: Any) -> dict[str, tuple[Path, str, float]]:
    """Share live attachment tokens with the HomeBrain media source."""
    return hass.data.setdefault(DOMAIN, {}).setdefault("wine_label_photos", {})


def write_label(
    config_dir: str, photo: bytes, mime: str, catalogue: str | None = None
) -> tuple[str, Path]:
    """Stage an owner-selected label photo until the AI call completes."""
    folder = Path(config_dir) / "homebrain" / "tmp"
    if catalogue is not None:
        folder = folder / catalogue
    return _write_attachment(folder, photo, mime)


def write_receipt_attachment(config_dir: str, photo: bytes, mime: str) -> tuple[str, Path]:
    """Stage private AI media alongside saved shopping photos."""
    root = Path(config_dir) / "homebrain" / "receipts"
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    root.chmod(0o700)
    return _write_attachment(root / "tmp", photo, mime)


def _write_attachment(folder: Path, photo: bytes, mime: str) -> tuple[str, Path]:
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    ext = {"image/png": ".png", "image/webp": ".webp"}.get(mime, ".jpg")
    token = secrets.token_hex(16)
    path = folder / f"label-{token}{ext}"
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(photo)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return token, path


def cleanup_label_photos(hass: Any) -> None:
    """Drop expired temp label photos (normally removed right after the AI call)."""
    now = time.monotonic()
    photos = label_photos(hass)
    for token, (path, _mime, at) in list(photos.items()):
        if now - at > LABEL_TTL_S:
            photos.pop(token, None)
            path.unlink(missing_ok=True)
