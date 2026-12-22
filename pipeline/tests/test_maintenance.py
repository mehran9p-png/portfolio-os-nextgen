"""Synthetic feeds and isolated files only."""

import re
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import pytest

from pipeline import adapters, news, public, tehran, validate
from pipeline.store import read, write

previous = "2025-01-01T00:00:00Z"


def market():
    return {
        "sources": {},
        "history": [],
        "updated": previous,
        "quotes": {
            "fx": {
                "value": "100000",
                "source": "NerkhAra",
                "asOf": previous,
                "stale": False,
            }
        },
    }


def test_15_one_toman_and_old_coingecko(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    write("data/market.json", market())
    stamp = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

    def fetch(url, **kwargs):
        if url.endswith("latest.json"):
            payload = {
                "items": [
                    {"id": "usd", "unit": "IRT", "price": "1", "updated_utc": stamp}
                ]
            }
        elif "coingecko" in url:
            payload = {"bitcoin": {"usd": 100, "last_updated_at": 123}}
        else:
            raise adapters.SourceError()
        return SimpleNamespace(json=lambda **kw: payload)

    public.run(fetch)
    result = read("data/market.json")
    assert result["updated"] == previous
    assert result["quotes"]["fx"] == dict(market()["quotes"]["fx"], stale=True)
    assert result["quotes"]["BTC"]["stale"]
    assert not result["history"]
    assert not any(s["ok"] for s in result["sources"].values())
    history = {}
    public.append_history(
        history,
        {"usd": {"id": "usd", "unit": "toman", "points": [["2025-01-01", "1"]]}},
    )
    assert "fx" not in history["2025-01-01"]["prices"]


def test_15_tehran_outlier_retains_value_and_timestamp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    old = {
        "value": "1200",
        "previous": "1200",
        "source": "TSETMC",
        "asOf": previous,
        "stale": False,
    }
    write("data/market.json", dict(market(), tehran={"آزمایش": old}))
    row = {
        "instrument": {"lVal18AFC": "آزمایش"},
        "pDrCotVal": 10,
        "priceYesterday": 12000,
    }

    def fetch(*args, **kwargs):
        return SimpleNamespace(
            raise_for_status=lambda: None,
            json=lambda **kw: {"indexCompany": [row], "indexB1": []},
        )

    tehran.run(fetch)
    result = read("data/market.json")
    assert result["tehran"]["آزمایش"] == dict(old, stale=True)
    assert result["updated"] == previous
    assert not result["sources"]["TSETMC"]["ok"]


@pytest.mark.parametrize(
    "field", ["personal", "accounts", "balances", "notes", "unexpected"]
)
def test_16_closed_market(field):
    for where in ["root", "quote", "history", "sources", "ticker"]:
        d = market()
        d["history"] = [{"date": "2025-01-01", "prices": {"fx": "100000"}}]
        obj = {
            "root": d,
            "quote": d["quotes"]["fx"],
            "history": d["history"][0],
            "sources": d["sources"],
            "ticker": d["history"][0]["prices"],
        }[where]
        obj[field] = "1"
        with pytest.raises(ValueError):
            validate.public(d)
        with pytest.raises(ValueError):
            validate.check(d, "market")


@pytest.mark.parametrize(
    "patch",
    [
        {"asOf": "2025-02-30T00:00:00Z"},
        {"asOf": "yesterday"},
        {"value": "0"},
        {"value": "-12"},
        {"value": "0.0000"},
        {"value": 100},
        {"value": "NaN"},
    ],
)
def test_16_strict_date_and_price(patch):
    d = market()
    d["quotes"]["fx"].update(patch)
    with pytest.raises(ValueError):
        validate.public(d)


def test_16_public_file_whitelist(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    write("data/market.json", market())
    validate.audit()
    write("data/private.json", market())
    with pytest.raises(ValueError):
        validate.audit()


def test_24_news_expiration_and_total_failure(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    now = datetime(2025, 1, 5, 12, tzinfo=UTC)
    post = {
        "id": "a",
        "source": "CoinDesk",
        "ts": previous,
        "title": "Synthetic",
        "url": "https://test.invalid/a",
        "lang": "en",
        "snippet": "",
        "assets": [],
        "sentiment": "auto:neutral",
        "score": 2,
    }
    write(
        "config/news_sources.json",
        [{"name": "CoinDesk", "url": "https://test.invalid", "trust": 8}],
    )
    write("config/asset_keywords.json", {})
    write("data/signals.json", {"moves": []})
    write("data/meta.json", {"updatedAt": previous, "feeds": {}})
    write("data/news.json", [post])

    def fail(*args, **kwargs):
        raise adapters.SourceError()

    monkeypatch.setattr(news, "request", fail)
    news.run(now)
    assert read("data/news.json") == []
    assert read("data/briefing.json") == {"auto": True, "date": None, "bullets": []}
    assert read("data/meta.json")["updatedAt"] == previous
    write("data/news.json", [dict(post, ts="2025-01-04T00:00:00Z")])
    news.run(now)
    assert read("data/briefing.json")["date"] == "2025-01-04"
    assert read("data/meta.json")["updatedAt"] == previous


def test_25_pinned_workflows():
    assert re.search(
        r"^requests==\d+\.\d+\.\d+$", Path("requirements.txt").read_text(), re.MULTILINE
    )
    for path in Path(".github/workflows").glob("*.yml"):
        content = path.read_text()
        if path.stem in {"ci", "snapshot", "news"}:
            assert "python -m pip install -r requirements.txt" in content
        assert not re.search(r"pip install .*requests", content)


def test_26_28_version_and_legacy_inventory():
    version = read("package.json")["version"]
    for name in ["README.md", "DEVELOPMENT.md", "STATUS.md"]:
        assert version in Path(name).read_text().splitlines()[0]
    docs = Path("DEVELOPMENT.md").read_text()
    for path in Path("config").glob("*.json"):
        assert path.name in docs
    assert "js/core/user.js" in docs
    assert "watchImport" not in Path("js/services/wallet.js").read_text()
