"""Opt-in public market notifications. Do not send user data."""

import os
from decimal import Decimal

import requests

from .store import read
from .validate import check, public


def send(signals):
    token = os.environ.get("MARKET_BOT")
    chat = os.environ.get("MARKET_CHAT")
    if not token or not chat:
        return False
    check(signals, "signals")
    public(signals)
    assets = read("config/assets.json")
    lines = []
    for key, value in signals["pegs"].items():
        if key in assets and abs(Decimal(value)) >= 1:
            lines.append(f"{key} · انحراف از یک دلار {Decimal(value):+.2f}%")
    for item in signals["moves"]:
        key = item["assetId"]
        if key in assets:
            lines.append(f"{key} · تغییر قیمت {Decimal(item['pct']):+.2f}%")
    if not lines:
        return False
    try:
        response = requests.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            timeout=15,
            allow_redirects=False,
            headers={"User-Agent": "PortfolioOS/2 public event notifier"},
            json={"chat_id": chat, "text": "\n".join(lines)[:4000]},
        )
        return response.status_code == 200 and response.json().get("ok") is True
    except (requests.RequestException, ValueError, AttributeError):
        return False


if __name__ == "__main__":
    send(read("data/signals.json"))
