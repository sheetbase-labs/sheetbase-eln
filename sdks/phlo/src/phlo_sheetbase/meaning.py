"""What a Sheetbase column comment says.

Open tables write one line of meaning into each column's Iceberg ``doc``::

    <label> | unit: <unit> (UCUM <code>) | <description>

The label comes first, the unit and its UCUM code are optional, and whatever is
left is the description (which also carries the shared list and ontology terms
the lab attached). This turns the line back into fields.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_UNIT = re.compile(r"^unit:\s*(?P<text>.*?)(?:\s*\(UCUM\s+(?P<ucum>[^)]+)\))?\s*$")


@dataclass(frozen=True)
class ColumnMeaning:
    label: str | None
    unit: str | None
    ucum: str | None
    description: str | None


def parse_column_doc(doc: str | None) -> ColumnMeaning:
    if not doc:
        return ColumnMeaning(None, None, None, None)

    parts = [p.strip() for p in doc.split(" | ")]
    label = parts[0] or None
    unit = ucum = None
    rest: list[str] = []

    for part in parts[1:]:
        found = _UNIT.match(part) if unit is None and part.startswith("unit:") else None
        if found:
            unit = found.group("text") or None
            ucum = (found.group("ucum") or "").strip() or None
        elif part:
            rest.append(part)

    return ColumnMeaning(label, unit, ucum, " | ".join(rest) or None)
