"""Bounded WebP encoding for local catalogue photos."""

import io

from .product_lookup import LookupError

MAX_IMAGE_BYTES = 4_000_000
MAX_IMAGE_PX = (600, 800)
MAX_WEBP_BYTES = 350_000
MAX_FULL_IMAGE_PX = (2000, 2000)  # longest edge for the full-resolution copy
MAX_FULL_WEBP_BYTES = 1_500_000  # ~1.5 MB byte cap for the full copy


def _reencode_webp(
    data: bytes,
    box: tuple[int, int],
    byte_cap: int,
    qualities: tuple[int, ...],
    error: type[Exception],
) -> bytes:
    """Validate, drop EXIF/ICC/metadata, fit into ``box`` (never upscales), cap bytes."""
    from PIL import Image, UnidentifiedImageError  # noqa: PLC0415 - HA ships Pillow

    if len(data) > MAX_IMAGE_BYTES:
        raise error("ENRICH_IMAGE_TOO_LARGE")
    try:
        with Image.open(io.BytesIO(data)) as img:
            if img.format not in {"JPEG", "PNG", "WEBP"}:
                raise error("ENRICH_IMAGE_INVALID")
            if img.width * img.height > 20_000_000:
                raise error("ENRICH_IMAGE_TOO_LARGE")
            clean = img.convert("RGB")
    except (UnidentifiedImageError, OSError) as err:
        raise error("ENRICH_IMAGE_INVALID") from err
    clean.thumbnail(box)
    for quality in qualities:
        out = io.BytesIO()
        clean.save(out, "WEBP", quality=quality, method=4)
        if out.tell() <= byte_cap:
            return out.getvalue()
    raise error("ENRICH_IMAGE_TOO_LARGE")


def to_webp(data: bytes, error: type[Exception] = LookupError) -> bytes:
    """Thumbnail re-encode used by lists and cards (max 600x800)."""
    return _reencode_webp(data, MAX_IMAGE_PX, MAX_WEBP_BYTES, (82, 70, 55), error)


def to_webp_full(data: bytes, error: type[Exception] = LookupError) -> bytes:
    """Full-resolution copy for the label viewer: longest edge <= 2000 px, <= 1.5 MB."""
    return _reencode_webp(data, MAX_FULL_IMAGE_PX, MAX_FULL_WEBP_BYTES, (85, 72, 60), error)
