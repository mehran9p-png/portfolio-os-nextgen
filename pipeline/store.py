"""Stable atomic JSON storage. Jobs run from the project root."""

import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile


def read(path, default=None):
    path = Path(path)
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    data = (
        json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False)
        + "\n"
    ).encode()
    if path.exists() and path.read_bytes() == data:
        return False
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    try:
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)
    return True


def upsert(row):
    from .validate import check

    path = "data/history/" + row["date"][:4] + ".json"
    rows = {r["date"]: r for r in read(path, [])}
    old = rows.get(row["date"])
    if old and row.get("backfilled") and not old.get("backfilled"):
        return False
    if old:
        row = dict(
            row,
            prices={**old["prices"], **row["prices"]},
            usdIrt=row["usdIrt"] or old["usdIrt"],
        )
    rows[row["date"]] = row
    result = [rows[k] for k in sorted(rows)]
    check(result, "history")
    return write(path, result)
