from types import SimpleNamespace

import requests

from pipeline import signals, store


def test_chain_check_and_unit_conversion(monkeypatch):
    monkeypatch.setattr(
        store, "read", lambda path: {"chains": {"1": ["wrong", "right"]}}
    )
    monkeypatch.setattr(
        signals,
        "request",
        lambda url: SimpleNamespace(
            json=lambda **args: {"data": {"market_cap_percentage": {"btc": 50}}}
        ),
    )
    calls = []

    def mock(url, json, **kwargs):
        calls.append((url, json["method"]))
        value = (
            "0x2"
            if url == "wrong"
            else "0x1"
            if json["method"] == "eth_chainId"
            else "0x3b9aca00"
        )
        return SimpleNamespace(
            status_code=200,
            raise_for_status=lambda: None,
            json=lambda: {"result": value, "id": 1},
        )

    monkeypatch.setattr(requests, "post", mock)
    assert signals.extras() == {"gasGwei": "1", "btcDominance": "50.000000"}
    assert calls == [
        ("wrong", "eth_chainId"),
        ("right", "eth_chainId"),
        ("right", "eth_gasPrice"),
    ]
