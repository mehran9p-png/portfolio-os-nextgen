from datetime import UTC, date, datetime
from pathlib import Path
from shutil import copytree
from types import SimpleNamespace

import pytest

from pipeline import adapters, backfill, news, signals, snapshot, store, validate

fixtures = Path("tests/fixtures").resolve()
now = datetime(2024, 1, 1, 2, tzinfo=UTC)
quotes = store.read(fixtures / "quotes.json")
spec = {
    "class": "crypto",
    "limitPct": 10,
    "sources": [
        {"name": "coingecko", "coin": "fake"},
        {"name": "coinbase", "pair": "FAKE-USD"},
    ],
}
prior = {
    "priceUsd": "100",
    "asOf": "2023-12-31T12:00:00Z",
    "source": "fake",
    "stale": False,
}


@pytest.fixture
def local(tmp_path, monkeypatch):
    for folder in ["config", "data", "schemas"]:
        copytree(folder, tmp_path / folder)
    monkeypatch.chdir(tmp_path)
    store.write(
        "config/assets.json",
        {"X": spec, "usdIrt": {"class": "fx", "limitPct": 5, "sources": []}},
    )
    store.write(
        "data/prices.json",
        {
            "assets": {"X": prior},
            "usdIrt": None,
            "schemaVersion": 2,
            "generatedAt": None,
        },
    )
    store.write("data/meta.json", {"feeds": {}, "updatedAt": None})
    store.write("data/news.json", [])
    store.write("data/signals.json", {"pegs": {}, "moves": [], "gasGwei": None})
    monkeypatch.setattr(snapshot, "extras", dict)


def test_public_schema():
    validate.audit()
    for key in ["holdings", "transactions", "journal", "wallet", "address"]:
        with pytest.raises(ValueError):
            validate.public([{"nested": {key: None}}])
    with pytest.raises(ValueError):
        validate.check(
            [{"date": "2024-01-01", "prices": {"X": "0"}, "usdIrt": None}], "history"
        )
    with pytest.raises(ValueError):
        validate.check(
            [{"date": "2024-01-01", "prices": {"X": "-1"}, "usdIrt": None}], "history"
        )
    assert not validate.accept("0", "1", 20)
    assert not validate.accept("120", "100", 10, "124")
    assert validate.accept("120", "100", 10, "123.6")


def test_snapshot_fx_freshness_and_fallback(local):
    stamp = "2024-01-01T10:00:00Z"
    quote = {"value": "100", "asOf": stamp, "source": "fixture", "stale": False}
    asset = {"limitPct": 12}
    store.write("data/market.json", {"quotes": {"fx": quote}})
    assert snapshot.market_fx(asset, None, "2024-01-01T10:10:00Z") == quote
    assert snapshot.market_fx(asset, None, "2023-12-31T23:59:59Z") is None
    assert snapshot.market_fx(asset, quote, "2024-01-03T10:10:00Z")["stale"]
    for bad in ({"stale": True}, {"value": "300"}, {"value": "0"}, {"value": "bad"}):
        store.write("data/market.json", {"quotes": {"fx": dict(quote, **bad)}})
        assert snapshot.market_fx(asset, quote, stamp) == dict(quote, stale=True)


def test_quotes(local, monkeypatch):
    def fake(url, **kwargs):
        key = "coingecko" if "coingecko" in url else "coinbase"
        return SimpleNamespace(json=lambda **kw: quotes[key])

    monkeypatch.setattr(adapters, "request", fake)
    snapshot.run("2024-01-01T10:00:00Z")
    result = store.read("data/prices.json")["assets"]["X"]
    assert result["priceUsd"] == "119"
    snapshot.run("2024-01-01T12:00:00Z")
    assert len(store.read("data/history/2024.json")) == 1
    validate.audit()


def test_stale_and_fallback(local, monkeypatch):
    def fail(source, asset):
        if source["name"] == "coingecko":
            raise adapters.SourceError()
        return "104"

    monkeypatch.setattr(snapshot, "quote", fail)
    assert snapshot.collect(spec, prior, "now")["source"] == "coinbase"
    monkeypatch.setattr(
        snapshot, "quote", lambda s, a: "170" if s["name"] == "coinbase" else "120"
    )
    assert snapshot.collect(spec, prior, "now") == dict(prior, stale=True)
    assert snapshot.collect({"class": "fx", "sources": []}, None, "now") is None


def test_retries(monkeypatch):
    calls = []

    def limited(*args, **kwargs):
        calls.append(kwargs)
        return SimpleNamespace(status_code=429, headers={"Retry-After": "1"})

    monkeypatch.setattr(adapters.requests, "get", limited)
    monkeypatch.setattr(adapters.time, "sleep", lambda delay: None)
    with pytest.raises(adapters.SourceError):
        adapters.request("https://fake.invalid")
    assert len(calls) == 4 and calls[0]["timeout"] == 15


def test_backfill(local, monkeypatch):
    monkeypatch.setattr(
        adapters,
        "request",
        lambda *a, **k: SimpleNamespace(json=lambda **kw: quotes["chart"]),
    )
    backfill.run(date(2024, 1, 3))
    rows = store.read("data/history/2024.json")
    assert len(rows) == 2 and all(r["backfilled"] for r in rows)
    assert not store.write("data/history/2024.json", rows)
    assert store.upsert({"date": "2024-01-01", "prices": {"X": "123"}, "usdIrt": None})
    assert not store.upsert(rows[0])


def test_signals():
    old = {"assets": {"S": prior}, "usdIrt": {"value": "10"}}
    current = {
        "assets": {"S": {"priceUsd": "0.95", "stale": False}},
        "usdIrt": {"value": "11", "stale": False},
    }
    out = signals.build(
        current, old, {"S": {"class": "stable"}, "usdIrt": {"class": "fx"}}
    )
    assert out["pegs"]["S"] == "-5.000000" and len(out["moves"]) == 2


def test_cluster():
    source = {"name": "Test", "lang": "en", "trust": 10}
    rss = news.parse((fixtures / "feed.xml").read_bytes(), source)
    atom = news.parse((fixtures / "atom.xml").read_bytes(), dict(source, name="Other"))
    assert len(rss) == len(atom) == 1 and rss[0]["url"] == "https://first.invalid/test"
    rows, briefing = news.cluster(
        rss + rss + atom, store.read("config/asset_keywords.json"), [], now
    )
    assert len(rows) == 1 and rows[0]["assets"] == ["BTC", "ETH"]
    assert (
        rows[0]["sentiment"] == "auto:positive"
        and len(briefing["bullets"][0]["urls"]) == 2
    )


def test_conditional(local, monkeypatch):
    seen = []

    def fetch(url, headers):
        seen.append(headers)
        if "cointelegraph" in url:
            raise adapters.SourceError()
        return SimpleNamespace(
            status_code=304 if headers else 200,
            headers={"ETag": "test"},
            content=(fixtures / "feed.xml").read_bytes(),
        )

    monkeypatch.setattr(news, "request", fetch)
    news.run(now)
    news.run(now)
    assert {"If-None-Match": "test"} in seen
    assert len(store.read("data/news.json")) == 1
    validate.audit()
