from datetime import UTC, datetime
from decimal import Decimal

from .adapters import SourceError, quote
from .signals import build, extras
from .store import read, upsert, write
from .validate import accept, check, public


def collect(asset, old, now):
    field = "value" if asset["class"] == "fx" else "priceUsd"
    previous = old and old[field]
    candidates = {}
    for source in asset["sources"]:
        try:
            value = quote(source, asset)
        except SourceError:
            continue
        supported = any(
            accept(value, previous, asset["limitPct"], price)
            for name, price in candidates.items()
            if name != source["name"]
        )
        if supported or accept(value, previous, asset["limitPct"]):
            return {field: value, "asOf": now, "source": source["name"], "stale": False}
        candidates[source["name"]] = value
    if old:
        return {
            field: old[field],
            "source": old["source"],
            "asOf": old["asOf"],
            "stale": True,
        }
    return None


def market_fx(asset, old, now):
    """Reuse the public USD quote without inventing a new source timestamp."""
    fallback = dict(old, stale=True) if old else None
    rate = read("data/market.json", {}).get("quotes", {}).get("fx")
    if not rate or rate.get("stale", True):
        return fallback
    try:
        stamp = datetime.fromisoformat(rate["asOf"])
        age = (datetime.fromisoformat(now) - stamp).total_seconds()
        if not 0 <= age <= 24 * 3600:
            return fallback
        if old and stamp < datetime.fromisoformat(old["asOf"]):
            return fallback
        if not accept(rate["value"], old and old["value"], asset["limitPct"]):
            return fallback
        return {key: rate[key] for key in ("value", "asOf", "source", "stale")}
    except (ValueError, KeyError, TypeError, ArithmeticError):
        return fallback


def run(now=None):
    now = now or datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    old = read("data/prices.json")
    assets = read("config/assets.json")
    fx = collect(assets["usdIrt"], old["usdIrt"], now)
    if not fx or fx["stale"]:
        fx = market_fx(assets["usdIrt"], old["usdIrt"], now)
    data = {"schemaVersion": 2, "generatedAt": now, "usdIrt": fx, "assets": {}}
    daily = {}
    for key, spec in assets.items():
        if key == "usdIrt":
            continue
        price = collect(spec, old["assets"].get(key), now)
        if price:
            data["assets"][key] = price
            if not price["stale"]:
                daily[key] = format(Decimal(price["priceUsd"]), ".12f")
                if fx and not fx["stale"]:
                    price["priceIrt"] = format(
                        Decimal(price["priceUsd"]) * Decimal(fx["value"]), ".6f"
                    )
    if not daily and (not fx or fx["stale"]):
        data["generatedAt"] = old.get("generatedAt")
    signals = build(data, old, assets, extras())
    public([data, signals])
    check(data, "prices")
    check(signals, "signals")
    if daily or (fx and not fx["stale"]):
        upsert(
            {
                "date": now[:10],
                "prices": daily,
                "usdIrt": fx["value"] if fx and not fx["stale"] else None,
            }
        )
    write("data/prices.json", data)
    write("data/signals.json", signals)


if __name__ == "__main__":
    run()
