#!/usr/bin/env python3
"""Audit hardcoded hex colours in column-related CSS selectors.

Phase 1 made theme.css the single owner of palette tokens; board.css keeps
only component tokens. Column selectors must reference tokens (notably
--column-color for user-customisable column colours) instead of embedding
hex literals. User-defined colours arrive as inline styles from stored
data (boardView.ts sets --column-color) and are deliberately not audited.

Usage: python scripts/audit-tokens.py [css-dir]
Exit 1 if any hardcoded hex is found in a column-related selector.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSS_DIR = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "static" / "css"
HEX = re.compile(r"#[0-9a-fA-F]{3,8}\b")
COLUMN_SELECTOR = re.compile(r"(\[class\*=['\"]column|data-column|\.column[a-zA-Z0-9_-]*|\.cards\b)")


def strip_comments(text: str) -> str:
    return re.sub(r"/\*.*?\*/", "", text, flags=re.S)


def rules(text: str):
    """Yield (selector, body) for flat CSS rules (no nesting support needed)."""
    for match in re.finditer(r"([^{}]+)\{([^{}]*)\}", text):
        yield match.group(1).strip(), match.group(2)


def main() -> int:
    findings = []
    checked = 0
    for css in sorted(CSS_DIR.glob("*.css")):
        text = strip_comments(css.read_text(encoding="utf-8", errors="ignore"))
        for selector, body in rules(text):
            if selector.startswith(("@", ":root", "html.light", "html{")):
                continue
            if not COLUMN_SELECTOR.search(selector):
                continue
            checked += 1
            for hit in HEX.finditer(body):
                findings.append(f"{css.name}: {selector} -> {hit.group(0)}")
    for line in findings:
        print(f"FAIL {line}")
    print(f"audit-tokens: {checked} column-related rules checked in {CSS_DIR}, "
          f"{len(findings)} hardcoded hex finding(s)")
    return 1 if findings else 0


if __name__ == "__main__":
    raise SystemExit(main())
