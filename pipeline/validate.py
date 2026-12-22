"""Validator for the exact JSON Schema vocabulary used in this repository."""

import re
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

from .store import read


def _require(ok):
    if not ok:
        raise ValueError("Invalid data")


def check(value, schema):
    if isinstance(schema, str):
        schema = read(
            Path(__file__).resolve().parents[1] / "schemas" / f"{schema}.json"
        )
        _require(schema is not None)
    if "anyOf" in schema:
        for option in schema["anyOf"]:
            try:
                return check(value, option)
            except ValueError:
                continue
        raise ValueError("No matching schema")
    if "type" in schema:
        types = {
            "array": list,
            "object": dict,
            "integer": int,
            "null": type(None),
            "string": str,
            "boolean": bool,
        }
        _require(type(value) is types[schema["type"]])
    if "const" in schema:
        _require(type(value) is type(schema["const"]) and value == schema["const"])
    if "enum" in schema:
        _require(value in schema["enum"])
    if isinstance(value, str):
        pattern = schema.get("pattern", "")
        if schema.get("format") == "date" or pattern == r"^\d{4}-\d\d-\d\d$":
            _require(date.fromisoformat(value).isoformat() == value)
        if (
            schema.get("format") == "date-time"
            or "T" in pattern
            and pattern.endswith("Z$")
        ):
            _require(datetime.fromisoformat(value).tzinfo is not None)
        _require(re.search(schema.get("pattern", ""), value))
        _require(len(value) <= schema.get("maxLength", len(value)))
    if isinstance(value, list):
        for item in value:
            check(item, schema.get("items", {}))
    if isinstance(value, dict):
        _require(set(schema.get("required", [])) <= value.keys())
        for key, item in value.items():
            if "propertyNames" in schema:
                check(key, schema["propertyNames"])
            rule = schema.get("properties", {}).get(
                key, schema.get("additionalProperties", {})
            )
            _require(rule is not False)
            check(item, rule)
    return value


def public(value):
    # Fixed structures are closed by schema. Dynamic maps also restrict key names.
    _privacy(value)
    if isinstance(value, dict):
        if "quotes" in value or "history" in value:
            check(value, "market")
        elif "feeds" in value:
            check(value, "meta")
        elif "bullets" in value:
            check(value, "briefing")
        elif "pegs" in value:
            check(value, "signals")
        elif "schemaVersion" in value:
            check(value, "prices")
        else:
            raise ValueError("Unknown public document")
    elif isinstance(value, list):
        if value and "schemaVersion" in value[0]:
            for item in value:
                public(item)
        else:
            check(value, "history" if value and "prices" in value[0] else "news")
    else:
        raise ValueError("Unknown public document")  # noqa: TRY004 - callers catch ValueError


def _privacy(value):
    if isinstance(value, dict):
        _require(
            not (
                {
                    "holdings",
                    "transactions",
                    "journal",
                    "wallet",
                    "wallets",
                    "address",
                    "personal",
                    "accounts",
                    "balances",
                    "notes",
                    "rpckey",
                    "private",
                    "secrets",
                    "__proto__",
                    "constructor",
                    "prototype",
                }
                & {k.casefold() for k in value}
            )
        )
        for item in value.values():
            _privacy(item)
    elif isinstance(value, list):
        for item in value:
            _privacy(item)


def accept(value, previous, limit, confirm=None):
    price = Decimal(value)
    if not price.is_finite() or price <= 0:
        return False
    if not previous or abs(price / Decimal(previous) - 1) * 100 <= Decimal(limit):
        return True
    return confirm is not None and abs(Decimal(confirm) / price - 1) <= Decimal("0.03")


def audit():
    for path in Path("data").rglob("*"):
        if not path.is_file():
            continue
        _require(path.suffix == ".json")
        _require(
            path.parent == Path("data")
            and path.stem in {"market", "signals", "news", "briefing", "meta", "prices"}
            or path.parent == Path("data/history")
            and re.fullmatch(r"[0-9]{4}", path.stem)
        )
        data = read(path)
        public(data)
        history = path.parent.name == "history"
        check(data, "history" if history else path.stem)
        if history:
            dates = [r["date"] for r in data]
            _require(
                sorted(set(dates)) == dates
                and all(d.startswith(path.stem + "-") for d in dates)
            )


if __name__ == "__main__":
    audit()
