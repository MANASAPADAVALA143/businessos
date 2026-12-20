from __future__ import annotations

import csv
import io
from typing import Iterable, Sequence

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def csv_safe_cell(value: object) -> str:
    """Neutralizes spreadsheet formula injection (CWE-1236) in exported CSV cells."""
    text = "" if value is None else str(value)
    if text.startswith(_FORMULA_PREFIXES):
        return "'" + text
    return text


def build_safe_csv(headers: Sequence[str], rows: Iterable[Sequence[object]]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, quoting=csv.QUOTE_MINIMAL)
    writer.writerow([csv_safe_cell(h) for h in headers])
    for row in rows:
        writer.writerow([csv_safe_cell(cell) for cell in row])
    return buf.getvalue()
