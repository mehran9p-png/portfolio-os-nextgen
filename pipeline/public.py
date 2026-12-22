"""Public, portfolio-independent price universe. Values on disk are strings."""

from datetime import UTC, datetime
from decimal import Decimal

from .adapters import SourceError, request
from .store import read, write
from .validate import accept, public

COINS = {
    "BTC": "bitcoin",
    "ETH": "ethereum",
    "SOL": "solana",
    "USDT": "tether",
    "USDC": "usd-coin",
    "TRX": "tron",
    "TON": "the-open-network",
    "BNB": "binancecoin",
    "AVAX": "avalanche-2",
    "POL": "polygon-ecosystem-token",
}
NERKH = {"usd": "fx", "gold-18k": "GOLD18", "usdt": "usdtIrt", "coin-emami": "EMAMI"}


def parse(name, obj, now):
    rows = {}

    def add(key, value, stamp, stale=False):
        amount = Decimal(str(value))
        if amount.is_finite() and amount > 0:
            if stamp != now:
                age = (
                    datetime.fromisoformat(now) - datetime.fromisoformat(stamp)
                ).total_seconds()
                stale = stale or age > 36 * 3600 or age < -300
            rows[key] = {
                "value": format(amount, "f"),
                "asOf": stamp,
                "source": name,
                "stale": stale,
            }

    if name == "NerkhAra":
        for row in obj["items"]:
            if row["id"] in NERKH and row["unit"] == "IRT":
                add(
                    NERKH[row["id"]],
                    row["price"],
                    row["updated_utc"].rstrip("Z") + "Z",
                    bool(obj.get("stale")),
                )
    if name == "Nobitex":
        row = obj["stats"]["usdt-rls"]
        if not row["isClosed"]:
            add("usdtIrt", Decimal(row["latest"]) / 10, now)
    if name == "CoinGecko":
        for k, coin in COINS.items():
            if coin in obj and obj[coin].get("usd"):
                stamp = datetime.fromtimestamp(
                    obj[coin]["last_updated_at"], UTC
                ).strftime("%Y-%m-%dT%H:%M:%SZ")
                add(k, obj[coin]["usd"], stamp)
    if name.startswith("Coinbase") and obj["data"]["currency"] == "USD":
        add(name.split()[-1], obj["data"]["amount"], now)
    return rows


def append_history(history, sources):
    maps = {}
    for symbol, data in sources.items():
        unit = "toman" if symbol in NERKH else "Tether (USDT)"
        if data.get("unit") != unit or data.get("id") != symbol:
            continue
        key = NERKH.get(symbol, symbol.upper())
        for day, price in data["points"][-400:]:
            if price and Decimal(price) > 0:
                maps.setdefault(day, {})[key] = Decimal(price)
    for day, item in sorted(maps.items()):
        row = history.setdefault(day, {"date": day, "prices": {}})["prices"]
        if item.get("fx", 0) >= 100 and item.get("usdtIrt", 0) >= 100:
            item["USDT"] = item["usdtIrt"] / item["fx"]
        for key, amount in item.items():
            if key in ["ETH", "SOL", "BTC"]:
                if "USDT" not in item:
                    continue
                amount *= item["USDT"]
            if key in ("fx", "usdtIrt") and amount < 100:
                continue
            previous = next(
                (
                    history[d]["prices"][key]
                    for d in sorted(history, reverse=True)
                    if d < day and key in history[d]["prices"]
                ),
                None,
            )
            if accept(
                amount,
                previous,
                20 if key in ("fx", "usdtIrt", "GOLD18", "EMAMI") else 40,
            ):
                row.setdefault(key, format(amount, ".12f"))


def run(fetch=request):
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    old = read("data/market.json", {"quotes": {}, "sources": {}, "history": []})
    quotes = {k: dict(v, stale=True) for k, v in old["quotes"].items()}
    sources = old["sources"]
    accepted = set()
    rejected = {}

    def collect(name, url, params=None):
        try:
            rows = parse(name, fetch(url, params=params).json(parse_float=Decimal), now)
            if not rows:
                raise SourceError()
            keys = []
            for k, q in rows.items():
                prev = old["quotes"].get(k)
                if prev and (q["stale"] or q["asOf"] < prev["asOf"]):
                    continue
                if k in ("fx", "usdtIrt") and Decimal(q["value"]) < 100:
                    continue
                limit = 20 if k in ("fx", "usdtIrt", "GOLD18", "EMAMI") else 40
                if not accept(
                    q["value"], prev and prev["value"], limit, rejected.get(k)
                ):
                    rejected[k] = q["value"]
                    continue
                if k not in quotes or quotes[k]["stale"]:
                    quotes[k] = q
                if not q["stale"]:
                    accepted.add(k)
                    keys.append(k)
            if not keys:
                raise SourceError()
            sources[name] = {"success": now, "ok": True, "keys": keys}
        except (
            SourceError,
            ArithmeticError,
            KeyError,
            ValueError,
            TypeError,
            OverflowError,
        ):
            sources[name] = {**sources.get(name, {}), "ok": False}

    collect("NerkhAra", "https://nerkhara.com/api/v1/latest.json")
    collect(
        "Nobitex",
        "https://apiv2.nobitex.ir/market/stats",
        {"srcCurrency": "usdt", "dstCurrency": "rls"},
    )
    collect(
        "CoinGecko",
        "https://api.coingecko.com/api/v3/simple/price",
        {
            "ids": ",".join(COINS.values()),
            "vs_currencies": "usd",
            "include_last_updated_at": "true",
        },
    )
    for key in ["BTC", "ETH", "SOL", "USDT"]:
        if quotes.get(key, {}).get("stale", True):
            collect(
                "Coinbase " + key, f"https://api.coinbase.com/v2/prices/{key}-USD/spot"
            )
    history = {r["date"]: r for r in old["history"]}
    if len(history) < 365:
        datasets = {}
        for symbol in ["usd", "usdt", "gold-18k", "btc", "eth", "sol", "coin-emami"]:
            try:
                response = fetch(f"https://nerkhara.com/api/v1/history/{symbol}.json")
                datasets[symbol] = response.json(parse_float=Decimal)
            except (SourceError, ValueError):
                continue
        append_history(history, datasets)
    for k, q in quotes.items():
        if not q["stale"]:
            d = q["asOf"][:10]
            history.setdefault(d, {"date": d, "prices": {}})["prices"][k] = q["value"]
    result = {
        "quotes": quotes,
        "sources": sources,
        "history": [history[k] for k in sorted(history)[-1100:]],
        "updated": now if accepted else old.get("updated"),
    }
    result["tehran"] = old.get("tehran", {})
    public(result)
    write("data/market.json", result)


if __name__ == "__main__":
    run()
