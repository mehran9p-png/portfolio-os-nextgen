"""Run from the extracted source root with the accepted source ZIP as argument."""

import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

BASE = "a5501775f196383eaa60df5094ae64ba233f2d5993e0593efe05497d02d9bc22"
FINANCE = "d1395c9f263f99b0c898d387b6592310b2e16db6f5aad13b220ae4c9dcfe2394"
OLDER = "1a74ad4148c189b83dfd111291dd0577c95918eca046b686b7e465739057080e"


def digest(data):
    return hashlib.sha256(data).hexdigest()


source = Path(sys.argv[1])
assert digest(source.read_bytes()) == BASE, "Wrong source ZIP"
with zipfile.ZipFile(source) as original:
    names = {n for n in original.namelist() if not n.endswith("/")}
    assert len(original.infolist()) == 216 and len(names) == 189
    locked = {
        "index.html", "manifest.webmanifest", "demo.json",
        "js/services/crypto.js", "js/services/db.js", "js/services/profile.js",
        "tests/core/release.test.js", "tests/core/coverage.test.js",
        "tests/core/custody.test.js", "tests/core/startup.test.js",
    }
    core = {n for n in names if n.startswith("js/core/")}
    assert len(core) == 11 and "js/core/finance.js" in core
    assert core == {p.as_posix() for p in Path("js/core").rglob("*") if p.is_file()}
    changed = set()
    for name in sorted(names):
        file = Path(name)
        assert file.is_file(), name
        if file.read_bytes() != original.read(name):
            assert name not in locked | core, name
            assert not name.startswith(("assets/", "data/", "config/")), name
            changed.add(name)
    marker = b"export function risk(c)"
    planning = "js/views/planning.js"
    current = Path(planning).read_bytes()
    assert current.count(marker) == 1
    assert current.split(marker)[1] == original.read(planning).split(marker)[1]
    assert Path("js/services/scenarios.js").read_bytes() == original.read("js/services/scenarios.js")

finance = Path("js/core/finance.js").read_bytes()
assert digest(finance) == FINANCE, "finance.js differs from accepted source"
# Reconstruct the older file in memory only. The accepted correction stays in place.
patch = (
    b"   // Convert USD quotes with the same dated FX rate used for the portfolio total.\n"
    b"   if(f.manual?.fx?.ts.slice(0,10)===date)prices.fx=f.manual.fx.value\n"
    b"   if(date===today&&live.fx)prices.fx=live.fx\n"
)
assert finance.count(patch) == 1 and digest(finance.replace(patch, b"")) == OLDER

for file in Path("js").rglob("*.js"):
    assert not re.search(
        r"innerHTML|eth_sendTransaction|eth_sign|personal_sign|eth_sendRawTransaction|"
        r"signTransaction|requestPermission|showNotification|pushManager|clipboard\.writeText",
        file.read_text(),
    ), file

worker = Path("sw.js").read_text()
shell = json.loads(re.search(r"^const shell=(.*)$", worker, re.MULTILINE)[1])
expected = ["./index.html", "./manifest.webmanifest", "./demo.json"] + sorted(
    "./" + f.as_posix()
    for folder in ["assets", "config", "css", "js"]
    for f in Path(folder).rglob("*")
    if f.is_file()
)
assert shell == expected and len(shell) == len(set(shell)) == 72
cache = digest(b"".join(Path(f).read_bytes() for f in shell))[:16]
assert f"const name=prefix+'{cache}'" in worker and cache != "0226a4d0da9b6b00"
added = {"tests/ui/close.cjs"}
assert all(Path(name).is_file() and name not in names for name in added)
for doc in ["REPORT-FA.md", "STATUS.md"]:
    report = Path(doc).read_text()
    assert cache in report and FINANCE in report, doc
    for name in changed | added:
        assert f"`{name}`" in report, (doc, name)
print("PASS accepted base, locked files, historical three-line finance fix and risk lab")
print("PASS client checks and precache", len(shell), cache)
print("Modified", *sorted(changed), sep="\n")
print("Added", *sorted(added), sep="\n")
