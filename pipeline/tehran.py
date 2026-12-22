"""Read the public Tehran index and its constituents without sending portfolio identifiers."""

from datetime import UTC, datetime
from decimal import Decimal

import requests

from .store import read, write
from .validate import accept, public

ROOT = "https://cdn.tsetmc.com/api/"
INDEX = "32097828799138957"
PATHS = {
    "TSETMC": "ClosingPrice/GetIndexCompany/" + INDEX,
    "TEDPIX": "Index/GetIndexB1LastAll/SelectedIndexes/1",
}


def _number(raw, divisor=1):
    value = Decimal(str(raw)) / divisor
    if not value.is_finite() or value <= 0:
        raise ValueError()
    return format(value, "f")


def parse(source, payload, now):
    result = {}
    if source == "TEDPIX":
        for row in payload["indexB1"]:
            if str(row["insCode"]) == INDEX:
                result["TEDPIX"] = {"value": _number(row["xDrNivJIdx004"])}
    else:
        for item in payload["indexCompany"]:
            try:
                symbol = (
                    item["instrument"]["lVal18AFC"]
                    .strip()
                    .replace("ي", "ی")
                    .replace("ك", "ک")
                )
                if symbol:
                    result[symbol] = {
                        "value": _number(item["pDrCotVal"], 10),
                        "previous": _number(item["priceYesterday"], 10),
                    }
            except (ValueError, TypeError, KeyError, ArithmeticError, AttributeError):
                continue
    return {
        k: {**v, "asOf": now, "stale": False, "source": source}
        for k, v in result.items()
    }


def run(fetch=requests.get):
    path = "data/market.json"
    data = read(path)
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    stocks = data.setdefault("tehran", {})
    for row in stocks.values():
        row["stale"] = True
    for source, url in PATHS.items():
        state = data["sources"].setdefault(source, {})
        state["ok"] = False
        try:
            response = fetch(
                ROOT + url,
                timeout=15,
                allow_redirects=False,
                headers={"User-Agent": "PortfolioOS/3 public market prices"},
            )
            response.raise_for_status()
            rows = parse(source, response.json(parse_float=Decimal), now)
            rows = {
                k: q
                for k, q in rows.items()
                if accept(q["value"], stocks.get(k, {}).get("value"), 25)
                and accept(q["value"], q.get("previous"), 25)
            }
            if rows:
                data["updated"] = now
                stocks.update(rows)
                # Date these observations by retrieval, never by an inferred exchange session.
                dated = {r["date"]: r for r in data.get("history", [])}
                day = now[:10]
                row = dated.setdefault(day, {"date": day, "prices": {}})
                row.setdefault("tehran", {}).update(
                    {k: q["value"] for k, q in rows.items()}
                )
                data["history"] = [dated[d] for d in sorted(dated)[-1100:]]
                state.update(ok=True, success=now, keys=[str(len(rows))])
        except (
            requests.RequestException,
            ValueError,
            TypeError,
            ArithmeticError,
            KeyError,
        ):
            continue
    public(data)
    write(path, data)


if __name__ == "__main__":
    run()
