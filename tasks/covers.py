"""Card cover-image processing and URL helpers.

Covers follow the same rules as profile pictures (see ``avatars.py``):
content-validated, EXIF-stripped by re-encoding, stored as a resized JPEG
in the database, and served from an authenticated endpoint.
"""

import io

MAX_COVER_UPLOAD_BYTES = 10 * 1024 * 1024
COVER_MAX_DIMENSION = 1200
ALLOWED_COVER_FORMATS = {"JPEG", "PNG", "WEBP"}


class CoverError(ValueError):
    """Raised when an uploaded cover image cannot be accepted."""


def process_cover_upload(uploaded_file):
    """Returns ``(jpeg_bytes, "image/jpeg")`` for a valid uploaded image."""
    from PIL import Image, ImageOps

    try:
        data = uploaded_file.read(MAX_COVER_UPLOAD_BYTES + 1)
    except Exception as exc:
        raise CoverError("That file could not be read. Please try another image.") from exc
    if not data:
        raise CoverError("Choose an image file to upload.")
    if len(data) > MAX_COVER_UPLOAD_BYTES:
        raise CoverError("That image is too large. Please use one under 10 MB.")

    try:
        Image.MAX_IMAGE_PIXELS = 30_000_000
        with Image.open(io.BytesIO(data)) as image:
            image.load()
            if image.format not in ALLOWED_COVER_FORMATS:
                raise CoverError(
                    "Please upload a JPEG, PNG or WebP image "
                    "(iPhone HEIC photos need converting first)."
                )
            image = ImageOps.exif_transpose(image)
            if image.mode in ("RGBA", "LA") or (
                image.mode == "P" and "transparency" in image.info
            ):
                rgba = image.convert("RGBA")
                background = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
                image = Image.alpha_composite(background, rgba).convert("RGB")
            else:
                image = image.convert("RGB")
            image.thumbnail((COVER_MAX_DIMENSION, COVER_MAX_DIMENSION), Image.LANCZOS)
            output = io.BytesIO()
            image.save(output, format="JPEG", quality=82, optimize=True)
            return output.getvalue(), "image/jpeg"
    except CoverError:
        raise
    except Exception as exc:
        raise CoverError("That file doesn't look like a JPEG, PNG or WebP image.") from exc


def cover_url_for(item):
    """Cache-busted cover endpoint URL, or ``None`` when the card has none."""
    if item is None or not getattr(item, "cover_image", None):
        return None
    version = 0
    if getattr(item, "cover_updated_at", None) is not None:
        version = int(item.cover_updated_at.timestamp())
    return f"/api/items/{item.id}/cover/?v={version}-{len(bytes(item.cover_image))}"
