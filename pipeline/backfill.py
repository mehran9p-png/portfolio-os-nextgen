from datetime import UTC, datetime, time, timedelta
from decimal import Decimal

from .adapters import SourceError, historical
from .store import read, upsert
from .validate import accept


def run(today=None, days=365):
    today = today or datetime.now(UTC).date()
    end = int(datetime.combine(today, time(), tzinfo=UTC).timestamp())
    start = end - 86400 * days
    rows = {}
    for key, spec in read("config/assets.json").items():
        values = {}
        for source in spec["sources"]:
            try:
                for day, price in historical(source, spec, start, end).items():
                    values.setdefault(day, {})[source["name"]] = price
            except SourceError:
                continue
        last = None
        for day, quotes in sorted(values.items()):
            if not (str(today - timedelta(days=days)) <= day < str(today)):
                continue
            for name, price in quotes.items():
                if not accept(price, last, spec["limitPct"]) and not any(
                    accept(price, last, spec["limitPct"], v)
                    for k, v in quotes.items()
                    if k != name
                ):
                    continue
                last = price
                row = rows.setdefault(
                    day, {"date": day, "prices": {}, "usdIrt": None, "backfilled": True}
                )
                if key == "usdIrt":
                    row[key] = price
                else:
                    row["prices"][key] = format(Decimal(price), ".12f")
                break
    for row in rows.values():
        upsert(row)


if __name__ == "__main__":
    run()
