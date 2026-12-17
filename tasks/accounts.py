"""Account name helpers shared by forms, views and invitation copy."""


def clean_name(value):
    """Collapses surrounding and repeated whitespace in a display name."""
    return " ".join((value or "").split())


def split_name(value):
    """Splits a single name field into Django's first_name/last_name pair."""
    parts = clean_name(value).split()
    if not parts:
        return "", ""
    return parts[0], " ".join(parts[1:])


def join_name(first_name, last_name):
    return " ".join(
        part for part in (clean_name(first_name), clean_name(last_name)) if part
    )


def user_full_name(user):
    """The user's stored name, or an empty string when none is set."""
    if user is None:
        return ""
    get_full_name = getattr(user, "get_full_name", None)
    name = clean_name(get_full_name()) if callable(get_full_name) else ""
    if not name:
        name = join_name(
            getattr(user, "first_name", ""),
            getattr(user, "last_name", ""),
        )
    return name


def user_display_name(user):
    """The name shown for a user, falling back to their email when unset."""
    if user is None:
        return ""
    return user_full_name(user) or (getattr(user, "email", "") or "").strip()
