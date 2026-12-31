"""Bounded WebP encoding for local catalogue photos."""

import io
from contextlib import contextmanager

from .product_lookup import LookupError

MAX_IMAGE_BYTES = 4_000_000
MAX_IMAGE_PX = (600, 800)
MAX_WEBP_BYTES = 350_000
MAX_RECEIPT_IMAGE_BYTES = 12_000_000
MAX_FULL_IMAGE_PX = (2000, 2000)  # longest edge for the full-resolution copy
MAX_FULL_WEBP_BYTES = 1_500_000  # ~1.5 MB byte cap for the full copy


@contextmanager
def _open_image(data: bytes, error: type[Exception], byte_limit: int = MAX_IMAGE_BYTES):
    from PIL import Image, UnidentifiedImageError  # noqa: PLC0415 - HA ships Pillow

    if len(data) > byte_limit:
        raise error("ENRICH_IMAGE_TOO_LARGE")
    try:
        with Image.open(io.BytesIO(data)) as img:
            if img.format not in {"JPEG", "PNG", "WEBP"}:
                raise error("ENRICH_IMAGE_INVALID")
            if img.width * img.height > 20_000_000:
                raise error("ENRICH_IMAGE_TOO_LARGE")
            yield img
    except Image.DecompressionBombError as err:
        raise error("ENRICH_IMAGE_TOO_LARGE") from err
    except (UnidentifiedImageError, OSError) as err:
        raise error("ENRICH_IMAGE_INVALID") from err


def image_dimensions(data: bytes) -> tuple[int, int]:
    """Read the dimensions of a supported image within the catalogue limits."""
    with _open_image(data, LookupError) as img:
        return img.size


def _reencode_webp(
    data: bytes,
    box: tuple[int, int],
    byte_cap: int,
    qualities: tuple[int, ...],
    error: type[Exception],
    *,
    input_limit: int = MAX_IMAGE_BYTES,
    orient: bool = False,
) -> bytes:
    """Validate, drop metadata, composite transparency onto white and fit into the box."""
    from PIL import Image, ImageOps  # noqa: PLC0415 - HA ships Pillow

    with _open_image(data, error, input_limit) as img:
        if orient:
            img = ImageOps.exif_transpose(img)
        if "A" in img.getbands() or "transparency" in img.info:
            rgba = img.convert("RGBA")
            clean = Image.new("RGB", rgba.size, "white")
            clean.paste(rgba, mask=rgba.getchannel("A"))
        else:
            clean = img.convert("RGB")
    clean.info.clear()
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


def to_receipt_webp(data: bytes, error: type[Exception] = LookupError) -> bytes:
    """Encode an oriented receipt at up to 3000 px and 2.5 MB, stripping metadata."""
    return _reencode_webp(
        data,
        (3000, 3000),
        2_500_000,
        (85, 72, 60, 45, 30),
        error,
        input_limit=MAX_RECEIPT_IMAGE_BYTES,
        orient=True,
    )
