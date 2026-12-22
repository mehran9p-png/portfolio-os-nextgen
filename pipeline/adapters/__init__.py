"""Server-side public sources. Never pass user inputs to these adapters."""

import random
import time
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from urllib.parse import urlsplit

import requests

_last = {}


class SourceError(Exception):
    """The provider was unavailable or returned invalid data."""


def request(url, headers=None, params=None):
    host = urlsplit(url).hostname
    delay = 6 if host == "api.coingecko.com" else 1
    for attempt in range(4):
        time.sleep(max(0, _last.get(host, 0) + delay - time.monotonic()))
        _last[host] = time.monotonic()
        wait = 2**attempt + random.random()
        try:
            response = requests.get(
                url,
                params=params,
                timeout=15,
                allow_redirects=False,
                headers={
                    "User-Agent": "PortfolioOS/2 public daily prices and RSS reader",
                    **(headers or {}),
                },
            )
            if response.status_code in (200, 304):
                return response
            if response.status_code == 429:
                retry = response.headers.get("Retry-After", "60")
                if not retry.isdigit() or int(retry) > 90:
                    break
                wait += int(retry)
            elif response.status_code < 500:
                break
        except requests.RequestException:
            pass
        if attempt < 3:
            time.sleep(wait)
    raise SourceError("Source unavailable")


def _number(value):
    n = Decimal(value)
    if not n.is_finite() or n <= 0:
        raise SourceError("Bad price")
    return format(n, "f")


def quote(source, asset):
    try:
        if source["name"] == "coingecko":
            coin = source["coin"]
            data = request(
                "https://api.coingecko.com/api/v3/simple/price",
                params={"ids": coin, "vs_currencies": "usd"},
            ).json(parse_float=Decimal)
            return _number(data[coin]["usd"])
        if source["name"] == "coinbase":
            pair = source["pair"]
            data = request(f"https://api.coinbase.com/v2/prices/{pair}/spot").json(
                parse_float=Decimal
            )
            if data["data"]["currency"] == "USD":
                return _number(data["data"]["amount"])
    except (ValueError, KeyError, TypeError, InvalidOperation) as exc:
        raise SourceError("Invalid quote") from exc
    raise SourceError("Unsupported quote source")


def historical(source, asset, start, end):
    if source["name"] != "coingecko":
        raise SourceError("Unsupported history source")
    try:
        coin = source["coin"]
        url = f"https://api.coingecko.com/api/v3/coins/{coin}/market_chart/range"
        data = request(
            url, params={"vs_currency": "usd", "from": start, "to": end}
        ).json(parse_float=Decimal)
        return {
            datetime.fromtimestamp(int(ms) // 1000, UTC).date().isoformat(): _number(p)
            for ms, p in data["prices"]
            if start <= int(ms) // 1000 < end
        }
    except (ValueError, KeyError, TypeError, InvalidOperation, OverflowError) as exc:
        raise SourceError("Invalid history") from exc
