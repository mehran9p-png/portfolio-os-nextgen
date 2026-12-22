from types import SimpleNamespace

import requests

from pipeline.notify import send


def test_market_events(monkeypatch):
    calls = []

    def record(url, **kwargs):
        calls.append(kwargs["json"])
        return SimpleNamespace(status_code=200, json=lambda: {"ok": True})

    monkeypatch.setattr(requests, "post", record)
    monkeypatch.delenv("MARKET_BOT", raising=False)
    signals = {
        "pegs": {"USDT": "-1.10"},
        "moves": [{"assetId": "BTC", "pct": "7.2"}],
        "gasGwei": None,
    }
    assert not send(signals)
    monkeypatch.setenv("MARKET_BOT", "fake")
    monkeypatch.setenv("MARKET_CHAT", "fake")
    assert send(signals)
    assert "USDT" in calls[0]["text"] and "BTC" in calls[0]["text"]
    assert not send({"pegs": {"USDT": "0.02"}, "moves": [], "gasGwei": None})
    assert len(calls) == 1
