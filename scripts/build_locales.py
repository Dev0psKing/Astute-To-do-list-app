#!/usr/bin/env python3
"""Build Django .po and .mo catalogs from scripts/translations.json.

The project deploys without gettext system binaries, so this script compiles
the MO format directly with Python's standard library.
"""

from __future__ import annotations

import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "scripts" / "translations.json"
LOCALE_DIR = ROOT / "locale"
JS_CATALOG_DIR = ROOT / "static" / "js" / "i18n"
LANGUAGES = ("fr", "es", "pt", "sw")
JS_LANGUAGES = ("fr", "es", "pt", "sw")
PLURAL_FORMS = {
    "fr": "nplurals=2; plural=(n > 1);",
    "es": "nplurals=2; plural=(n != 1);",
    "pt": "nplurals=2; plural=(n != 1);",
    "sw": "nplurals=2; plural=(n != 1);",
}


def po_escape(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace('"', '\\"')
        .replace("\n", "\\n")
        .replace("\r", "\\r")
        .replace("\t", "\\t")
    )


def write_po(path: Path, language: str, entries: list[tuple[str, str]]) -> None:
    lines = [
        f'msgid ""',
        f'msgstr ""',
        f'"Project-Id-Version: Astute\\n"',
        f'"Language: {language}\\n"',
        f'"MIME-Version: 1.0\\n"',
        f'"Content-Type: text/plain; charset=UTF-8\\n"',
        f'"Content-Transfer-Encoding: 8bit\\n"',
        f'"Plural-Forms: {PLURAL_FORMS[language]}\\n"',
        "",
    ]
    for msgid, msgstr in entries:
        if msgstr == msgid:
            continue
        lines.append(f'msgid "{po_escape(msgid)}"')
        lines.append(f'msgstr "{po_escape(msgstr)}"')
        lines.append("")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines), encoding="utf-8")


def write_mo(path: Path, language: str, entries: list[tuple[str, str]]) -> None:
    header = (
        "Project-Id-Version: Astute\n"
        f"Language: {language}\n"
        "MIME-Version: 1.0\n"
        "Content-Type: text/plain; charset=UTF-8\n"
        "Content-Transfer-Encoding: 8bit\n"
        f"Plural-Forms: {PLURAL_FORMS[language]}\n"
    )
    messages: dict[str, str] = {"": header}
    for msgid, msgstr in entries:
        if msgid and msgstr:
            messages[msgid] = msgstr
    keys = sorted(messages.keys())
    offsets = []
    ids = b""
    strs = b""
    for key in keys:
        encoded_key = key.encode("utf-8")
        encoded_value = messages[key].encode("utf-8")
        offsets.append((len(ids), len(encoded_key), len(strs), len(encoded_value)))
        ids += encoded_key + b"\0"
        strs += encoded_value + b"\0"
    keystart = 7 * 4 + 16 * len(keys)
    valuestart = keystart + len(ids)
    koffsets = []
    voffsets = []
    for o1, l1, o2, l2 in offsets:
        koffsets += [l1, o1 + keystart]
        voffsets += [l2, o2 + valuestart]
    output = (
        struct.pack(
            "Iiiiiii",
            0x950412DE,
            0,
            len(keys),
            7 * 4,
            7 * 4 + len(keys) * 8,
            0,
            0,
        )
        + struct.pack(f"{len(koffsets)}i", *koffsets)
        + struct.pack(f"{len(voffsets)}i", *voffsets)
        + ids
        + strs
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(output)


def write_js_catalog(path: Path, entries: list[tuple[str, str]]) -> None:
    """Write a browser catalog that can be served as a cacheable static asset."""
    catalog = {
        msgid: msgstr
        for msgid, msgstr in entries
        if msgid and msgstr
    }
    payload = json.dumps(
        catalog, ensure_ascii=False, separators=(",", ":")
    ).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    script = (
        "window.django = window.django || {};\n"
        "window.django.catalog = " + payload + ";\n"
        "window.django.gettext = function (message) {\n"
        "  var value = window.django.catalog[message];\n"
        "  if (Array.isArray(value)) value = value[0];\n"
        "  return typeof value === \"string\" ? value : message;\n"
        "};\n"
        "window.django.ngettext = function (singular, plural, count) {\n"
        "  var value = window.django.catalog[count === 1 ? singular : plural];\n"
        "  if (Array.isArray(value)) {\n"
        "    value = value[Math.min(count === 1 ? 0 : 1, value.length - 1)];\n"
        "  }\n"
        "  if (typeof value === \"string\") return value;\n"
        "  return count === 1 ? singular : plural;\n"
        "};\n"
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(script, encoding="utf-8")


def main() -> None:
    raw = json.loads(SOURCE.read_text(encoding="utf-8"))
    catalog_entries: dict[str, list[tuple[str, str]]] = {}
    for language in LANGUAGES:
        entries = []
        for msgid, translations in raw.items():
            value = translations.get(language)
            if isinstance(value, str) and value.strip():
                entries.append((msgid, value))
        catalog_entries[language] = entries
        po_path = LOCALE_DIR / language / "LC_MESSAGES" / "django.po"
        mo_path = LOCALE_DIR / language / "LC_MESSAGES" / "django.mo"
        write_po(po_path, language, entries)
        write_mo(mo_path, language, entries)
        print(f"{language}: {len(entries)} messages")
    for language in JS_LANGUAGES:
        entries = catalog_entries.get(language, [])
        write_js_catalog(JS_CATALOG_DIR / f"{language}.js", entries)
        print(f"{language}: {len(entries)} browser messages")


if __name__ == "__main__":
    main()
