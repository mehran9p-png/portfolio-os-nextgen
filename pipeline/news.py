"""Public feeds only. Clustering operates on retained story metadata."""

import hashlib
import html
import re
from datetime import UTC, datetime
from difflib import SequenceMatcher
from email.utils import parsedate_to_datetime
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from xml.etree import ElementTree as ET

from .adapters import SourceError, request
from .store import read, write
from .validate import check, public


def _url(link):
    url = urlsplit(link.strip())
    if url.scheme not in ("https", "http") or not url.netloc or url.username:
        raise ValueError()
    args = sorted(
        (k, v)
        for k, v in parse_qsl(url.query)
        if not k.startswith("utm_") and k not in ("fbclid", "gclid")
    )
    return urlunsplit(
        (url.scheme, url.netloc.lower(), url.path.rstrip("/"), urlencode(args), "")
    )


def _text(string):
    return " ".join(re.sub("<[^>]+>", " ", html.unescape(string)).split())


def parse(xml, source):
    if len(xml) > 4_000_000 or b"<!DOCTYPE" in xml.upper():
        raise ValueError("Unsafe feed")
    root = ET.fromstring(xml)
    rows = []
    for node in root.iter():
        if node.tag.split("}")[-1] not in ("item", "entry"):
            continue
        fields = {
            e.tag.split("}")[-1]: e.attrib.get("href") or "".join(e.itertext())
            for e in node
        }
        try:
            url = _url(fields["link"])
            stamp = (
                fields.get("published")
                or fields.get("updated")
                or fields.get("pubDate")
                or fields["date"]
            )
            try:
                dt = datetime.fromisoformat(stamp)
            except ValueError:
                dt = parsedate_to_datetime(stamp)
            if not dt.tzinfo:
                continue
            title = _text(fields["title"])
            desc = (
                fields.get("description")
                or fields.get("summary")
                or fields.get("content", "")
            )
            if title:
                rows.append(
                    {
                        "id": hashlib.sha256(url.encode()).hexdigest()[:24],
                        "title": title[:350],
                        "source": source["name"],
                        "url": url,
                        "lang": source["lang"],
                        "ts": dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "snippet": _text(desc)[:200],
                        "trust": source["trust"],
                    }
                )
        except (ValueError, KeyError, TypeError, OverflowError):
            continue
    return rows


def _normalize(text):
    return " ".join(
        re.findall(r"\w+", text.lower().replace("ي", "ی").replace("ك", "ک"))
    )


def cluster(items, keywords, moves, now):
    items = [
        i
        for i in items
        if 0 <= (now - datetime.fromisoformat(i["ts"])).total_seconds() <= 72 * 3600
    ]
    groups = []
    urls = set()
    for item in sorted(items, key=lambda x: (x["trust"], x["ts"]), reverse=True):
        if item["url"] in urls:
            continue
        urls.add(item["url"])
        title = _normalize(item["title"])
        tokens = set(title.split())
        for base, words, members in groups:
            if (
                len(tokens & words) / max(1, len(tokens | words)) >= 0.62
                or SequenceMatcher(None, base, title).ratio() >= 0.86
            ):
                members.append(item)
                break
        else:
            groups.append((title, tokens, [item]))
    ranked = []
    moving = {m["assetId"] for m in moves}
    for _, _, group in groups:
        lead = group[0].copy()
        text = " " + _normalize(lead["title"] + " " + lead["snippet"]) + " "
        tags = sorted(
            k
            for k, names in keywords.items()
            if any(" " + _normalize(alias) + " " in text for alias in names)
        )
        age = (now - datetime.fromisoformat(lead["ts"])).total_seconds() // 3600
        score = (
            lead.pop("trust")
            + 4 * len({m["source"] for m in group})
            + max(0, 24 - int(max(0, age)))
            + 6 * len(moving.intersection(tags))
        )
        words = set(text.split())
        direction = len(words & {"rise", "gains", "rally", "up", "رشد", "صعود"}) - len(
            words & {"fall", "loss", "crash", "down", "ریزش", "سقوط"}
        )
        tone = (
            "positive" if direction > 0 else "negative" if direction < 0 else "neutral"
        )
        lead.update(assets=tags, score=score, sentiment="auto:" + tone)
        ranked.append((lead, [m["url"] for m in group]))
    ranked.sort(key=lambda pair: (pair[0]["score"], pair[0]["ts"]), reverse=True)
    briefing = {
        "date": max((i["ts"][:10] for i, _ in ranked[:5]), default=None),
        "auto": True,
        "bullets": [
            {"text": item["title"], "assets": item["assets"], "urls": links}
            for item, links in ranked[:5]
        ],
    }
    return [lead for lead, _ in ranked[:250]], briefing


def run(now=None):
    now = now or datetime.now(UTC)
    old = read("data/news.json")
    meta = read("data/meta.json")
    items = []
    success = False
    for source in read("config/news_sources.json"):
        name = source["name"]
        state = meta["feeds"].get(name, {})
        cached = [dict(i, trust=source["trust"]) for i in old if i["source"] == name]
        try:
            response = request(
                source["url"],
                headers={"If-None-Match": state["etag"]} if state.get("etag") else {},
            )
            if response.status_code == 304:
                rows = cached
            else:
                rows = parse(response.content, source)
                if not rows:
                    raise SourceError()
                meta["feeds"][name] = {
                    "etag": response.headers.get("ETag", ""),
                    "ids": [i["id"] for i in rows],
                }
            if any(
                0
                <= (now - datetime.fromisoformat(i["ts"])).total_seconds()
                <= 72 * 3600
                for i in rows
            ):
                success = True
        except (SourceError, ValueError, ET.ParseError):
            rows = cached
        items.extend(rows[:100])
    results, briefing = cluster(
        items,
        read("config/asset_keywords.json"),
        read("data/signals.json")["moves"],
        now,
    )
    if success:
        meta["updatedAt"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    for key, data in {"news": results, "briefing": briefing, "meta": meta}.items():
        public(data)
        write(f"data/{key}.json", check(data, key))


if __name__ == "__main__":
    run()
