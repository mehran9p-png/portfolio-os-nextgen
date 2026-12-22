import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

original = zipfile.ZipFile(sys.argv[1])
for p in original.namelist():
    if p.endswith("/"):
        continue
    assert Path(p).is_file(), p
    if p.startswith(("assets/", "data/", "config/")) or p in [
        "index.html",
        "demo.json",
        "manifest.webmanifest",
        "tests/core/release.test.js",
        "tests/core/coverage.test.js",
        "tests/core/custody.test.js",
        "tests/core/startup.test.js",
    ]:
        assert Path(p).read_bytes() == original.read(p), p
for file in Path("js").rglob("*.js"):
    body = file.read_text()
    assert not re.search(
        r"innerHTML|eth_sendTransaction|eth_sign|personal_sign|eth_sendRawTransaction|signTransaction",
        body,
    ), file
s = Path("sw.js").read_text()
shell = json.loads(re.search("const shell=(.*)", s)[1])
assert all("./" + str(f) in shell for f in Path("js").rglob("*.js"))
assert all(Path(f).is_file() for f in shell)
print(
    "PASS original files present, unchanged index/CSP, config, public data, demo, assets and selected regression suites"
)
print(
    "PASS no innerHTML or named signing/sending methods in client JS, complete SW module list"
)
print("Input SHA-256", hashlib.sha256(Path(sys.argv[1]).read_bytes()).hexdigest())
