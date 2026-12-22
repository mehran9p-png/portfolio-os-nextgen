import requests

from pipeline.store import read, write
from pipeline.tehran import INDEX, parse, run


def test_stock_rial_conversion_and_fallback(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    item = {
        "instrument": {"lVal18AFC": "آزمايش"},
        "pDrCotVal": 12345,
        "priceYesterday": 12000,
    }
    stamp = "2025-01-01T00:00:00Z"
    rows = parse("TSETMC", {"indexCompany": [item]}, stamp)
    assert rows["آزمایش"]["value"] == "1234.5"
    assert rows["آزمایش"]["previous"] == "1200"
    assert (
        parse("TEDPIX", {"indexB1": [{"insCode": INDEX, "xDrNivJIdx004": 123}]}, "t")[
            "TEDPIX"
        ]["value"]
        == "123"
    )
    write(
        "data/market.json",
        {"quotes": {}, "history": [], "updated": stamp, "sources": {}, "tehran": rows},
    )

    def unavailable(*a, **kw):
        raise requests.exceptions.SSLError()

    run(unavailable)
    old = read("data/market.json")["tehran"]["آزمایش"]
    assert old["stale"] and old["asOf"] == stamp
