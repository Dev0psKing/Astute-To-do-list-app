"""Profile-picture processing and URL helpers.

Uploads are validated by content (not extension), center-cropped to a
square, resized, stripped of EXIF metadata by re-encoding, and stored as
a small JPEG in the database (see ``UserProfile``).
"""

import hashlib
import io

from django.core.exceptions import ObjectDoesNotExist

MAX_AVATAR_UPLOAD_BYTES = 10 * 1024 * 1024
AVATAR_SIZE = 192
ALLOWED_AVATAR_FORMATS = {"JPEG", "PNG", "WEBP"}


class AvatarError(ValueError):
    """Raised when an uploaded profile picture cannot be accepted."""


def process_avatar_upload(uploaded_file):
    """Returns ``(jpeg_bytes, "image/jpeg")`` for a valid uploaded image."""
    from PIL import Image, ImageOps

    try:
        data = uploaded_file.read(MAX_AVATAR_UPLOAD_BYTES + 1)
    except Exception as exc:  # unreadable upload stream
        raise AvatarError("That file could not be read. Please try another image.") from exc
    if not data:
        raise AvatarError("Choose an image file to upload.")
    if len(data) > MAX_AVATAR_UPLOAD_BYTES:
        raise AvatarError("That image is too large. Please use one under 10 MB.")

    try:
        # Bound decoded memory before Pillow allocates for huge dimensions.
        Image.MAX_IMAGE_PIXELS = 30_000_000
        with Image.open(io.BytesIO(data)) as image:
            image.load()
            if image.format not in ALLOWED_AVATAR_FORMATS:
                raise AvatarError(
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
            width, height = image.size
            side = min(width, height)
            left = (width - side) // 2
            top = (height - side) // 2
            image = image.crop((left, top, left + side, top + side))
            if side != AVATAR_SIZE:
                image = image.resize((AVATAR_SIZE, AVATAR_SIZE), Image.LANCZOS)
            output = io.BytesIO()
            image.save(output, format="JPEG", quality=85, optimize=True)
            return output.getvalue(), "image/jpeg"
    except AvatarError:
        raise
    except Exception as exc:
        raise AvatarError("That file doesn't look like a JPEG, PNG or WebP image.") from exc


def get_profile_image(user):
    """Returns the user's ``UserProfile`` row or ``None`` (relation-cached)."""
    if user is None or not getattr(user, "id", None):
        return None
    try:
        profile = user.profile_image
    except (ObjectDoesNotExist, AttributeError):
        return None
    return profile if profile and profile.image_data else None


def avatar_url_for(user):
    """Cache-busted avatar endpoint URL, or ``None`` when there is no picture."""
    profile = get_profile_image(user)
    if profile is None:
        return None
    version = hashlib.sha256(bytes(profile.image_data)).hexdigest()[:12]
    return f"/api/avatars/{user.id}/?v={version}"
