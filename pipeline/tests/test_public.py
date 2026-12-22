from pipeline.adapters import SourceError
from pipeline.public import parse, run
from pipeline.store import read


def test_rates(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    assert (
        parse(
            "Nobitex",
            {"stats": {"usdt-rls": {"latest": "1230", "isClosed": False}}},
            "2025-01-01T00:00:00Z",
        )["usdtIrt"]["value"]
        == "123"
    )
    assert (
        parse(
            "NerkhAra",
            {
                "items": [
                    {
                        "id": "usd",
                        "price": 23,
                        "unit": "IRT",
                        "updated_utc": "2020-01-01T00:00:00",
                    }
                ]
            },
            "2025-01-01T00:00:00Z",
        )["fx"]["value"]
        == "23"
    )
    assert (
        parse(
            "CoinGecko",
            {"bitcoin": {"usd": 54, "last_updated_at": 123}},
            "2025-01-01T00:00:00Z",
        )["BTC"]["value"]
        == "54"
    )

    def fail(*args, **kw):
        raise SourceError()

    run(fail)
    assert not read("data/market.json")["quotes"]
