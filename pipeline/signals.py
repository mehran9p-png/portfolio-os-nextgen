from decimal import Decimal

from .adapters import SourceError, request


def _pct(a, b):
    return format((Decimal(a) / Decimal(b) - 1) * 100, ".6f")


def build(current, previous, assets, extras=None):
    result = {"gasGwei": None, "pegs": {}, "moves": [], **(extras or {})}
    for key, item in {**current["assets"], "usdIrt": current["usdIrt"]}.items():
        if not item or item["stale"]:
            continue
        fx = key == "usdIrt"
        old = previous["usdIrt"] if fx else previous["assets"].get(key)
        field = "value" if fx else "priceUsd"
        if assets[key]["class"] == "stable":
            result["pegs"][key] = _pct(item[field], 1)
        if old:
            move = _pct(item[field], old[field])
            if abs(Decimal(move)) >= (2 if fx else 5):
                result["moves"].append({"assetId": key, "pct": move})
    return result


def extras():
    result = {}
    try:
        data = request("https://api.coingecko.com/api/v3/global").json(
            parse_float=Decimal
        )
        result["btcDominance"] = format(
            Decimal(data["data"]["market_cap_percentage"]["btc"]), ".6f"
        )
    except (SourceError, KeyError, TypeError, ValueError, ArithmeticError):
        pass
    from .store import read

    for endpoint in read("config/rpc.json").get("chains", {}).get("1", []):
        try:
            if _rpc(endpoint, "eth_chainId") != 1:
                continue
            result["gasGwei"] = format(
                Decimal(_rpc(endpoint, "eth_gasPrice")) / 10**9, "f"
            )
            break
        except SourceError:
            continue
    return result


def _rpc(endpoint, method):
    import random
    import re
    import time

    import requests

    for attempt in range(4):
        try:
            response = requests.post(
                endpoint,
                timeout=15,
                allow_redirects=False,
                headers={"User-Agent": "PortfolioOS/2 public network fee monitor"},
                json={"jsonrpc": "2.0", "id": 1, "method": method, "params": []},
            )
            if response.status_code == 429:
                break
            response.raise_for_status()
            obj = response.json()
            raw = obj["result"]
            if obj["id"] == 1 and re.fullmatch(
                r"0x(?:0|[1-9a-fA-F][0-9a-fA-F]{0,63})", raw
            ):
                return int(raw, 16)
            break
        except (requests.RequestException, KeyError, ValueError, TypeError):
            if attempt < 3:
                time.sleep(2**attempt + random.random())
    raise SourceError("Gas unavailable")
