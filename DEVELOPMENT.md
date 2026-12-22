# Portfolio OS 3.3.0

A Persian, right-to-left personal finance PWA with no client dependencies. The repository root is directly servable. No package install, transpilation or build is required to use the site. Version 3 has its own IndexedDB database. The previous application and its data remain separate.

## Open or publish

On Windows extract the archive and run Start.cmd with Python 3 installed. The launcher can also use the existing Codex Python runtime on this computer. Open http://127.0.0.1:8083/ and keep the server running. Alternatively run python -m http.server 8083 --bind 127.0.0.1 from the extracted root. Opening HTML directly with file URLs cannot run module imports or the service worker.

For GitHub Pages push the contents of the source directory to main, including .github and .nojekyll. Select Settings → Pages → GitHub Actions. Run CI, then Pages. The workflow copies static files without compiling code. Enable Actions write access to the public data jobs if allowed by your branch rules. The site-only archive can also be hosted directly as static files. It contains no scheduler. The packaged quotes reflect the time of collection. No GitHub publication, private account connection or live financial transaction is performed by setup.

## First use

1. The first screen is an isolated synthetic example. Choose the top start-personal button to leave it. Reopening demo never clears the personal account.
2. Open Settings from the top bar. Open the public price panel to inspect the last successful fetch and enter missing quotes. The fx and usdtIrt rates are toman per dollar and per tether. GOLD18 is toman per gram. EMAMI is toman per coin. TEDPIX is the index level. Public crypto quotes are in USD.
3. Create cash, bank and brokerage accounts. Supply a starting date and cash balance. Add manual positions with symbol, quantity, average cost and quote currency. Independent positions count alongside monitored wallets. To represent the same balance, link the manual position to one wallet ID and token ID. Use separate identifiers for unrelated symbols. For Tehran stocks use toman prices, sector, yesterday's quote, estimated exit fee and expected dividend per share.
4. Add public wallets with the correct network and role. Watched wallets stay outside totals. Sync is manual. Never enter private keys or seed phrases. Providers see the IP and address. Optional custom RPC URLs must be HTTPS. Never embed credentials in URLs. A compatible endpoint can use an optional encrypted X-API-Key from Settings.
5. Enter same-currency events against accounts. A transfer requires different accounts in the same currency. For cash-only movements use unit price one. Record a loan liability and separately record the associated disbursement if it is not included in the opening account balance. Use the installment button for exact scheduled amounts.
6. Use the dashboard and reports after recording prices and flows. Reports print from the browser. Edit scenario assumptions in the treasury, goals, risk and opportunity sections. Results are hypothetical estimates. No orders are transmitted.

## Backup

Use Settings to export JSON. A new password requires 12 characters with at least five distinct characters. It enables PBKDF2-SHA256 with 600,000 iterations and AES-256-GCM. Both the core and nextgen-ext exports require a password. On a clean installation restore the core first, then restore the separate encrypted analytics file. Restoring the core preserves existing analytics. Imports replace the current v3 account after validation and explicit confirmation and retain up to eight local restore points. The demo has no access to personal restore actions. CSV is a ledger interchange format with stable IDs, Gregorian ISO dates and decimal strings. Import into the same account and asset structure. Repeated event IDs are skipped. Do not edit identifiers in spreadsheets. Clearing browser data or changing the origin can make local records unavailable. Keep encrypted copies separately.

## Maintenance

The snapshot workflow runs every six hours. pipeline.public retrieves public quotes, maintains data/market.json and merges up to 400 source observations on initial backfill. The older public snapshot job supplies signal files. The news workflow runs every three hours. Each refresh triggers Pages publication. Missing quotes retain their old time or stay unpriced. Inspect the sources panel and Actions results before relying on any value.

Run python -m pip install -r requirements.txt once for Python 3.12 development. Run python -m pytest -q, python -m ruff check -q, python -m pipeline.validate and node --test --test-reporter=dot with Node 22+. These checks use synthetic data and mocked providers. After editing static modules update the cache version and precache list in sw.js. Public JSON refreshes independently.

See [STATUS.md](STATUS.md), [implementation decisions](docs/DECISIONS.md) and [verification limits](docs/OPEN_ITEMS.md). Local Vazirmatn is distributed with [its OFL license](assets/fonts/OFL.txt). Iranian rates and daily history include data from [NerkhAra](https://nerkhara.com/en/api/).

## Updated market and wallet features

From the Tehran stock page choose Add symbol, select an available symbol, enter your own quantity and cost basis, then save. Prices are fetched with python -m pipeline.tehran after the public quote job. The feed includes the last transaction and yesterday's close. Retrieval time is shown when the exchange does not report a valid event date. TEDPIX is an index, not a balance. Use manual quotes for unsupported instruments.

Open wallet activity to review transfers before using performance metrics. Additional Solana details can be retrieved on demand. The ERC-4626 check only calls read methods for an eligible receipt token. Check its underlying address before entering a price. The receipt is revalued in place. EVM NFT collection floor estimates use public collection addresses, never wallet credentials.

This version keeps the v3 IndexedDB database when served from the same origin and path. Keep a separate encrypted backup before changing hosts. See STATUS.md for observed results and scope.

## Release 3.3.0 UI checks

With Node 22+, Playwright available as test tooling and Edge installed, run node tests/ui/browser.cjs . ui-shots. The first argument can instead point to the extracted Pages package. TEST_CHANNEL selects an installed Chromium channel. This is a development check only. No runtime library is loaded by the UI. See README.md for Persian installation steps.

For a local Chromium binary set CHROMIUM to its absolute path. The browser, maintenance and close scripts each start an ephemeral loopback server. The close script also runs dashboard.cjs. To exercise the historical encryption module set PORTFOLIO_330 to a trusted extracted 3.3.0 root. Install Playwright as development tooling outside the static site. The regression run used Node 24 and Playwright 1.62.1. The legacy compatibility check accepts PORTFOLIO_PREVIOUS pointing to a trusted, extracted 3.2 root. Without it, the test uses the current encryption module for its round trip.

```sh
python -m pip install -r requirements.txt
node --test --test-reporter=spec
python -m pytest -q
ruff check
python -m pipeline.validate
CHROMIUM=/usr/bin/chromium node tests/ui/browser.cjs . ui-shots
CHROMIUM=/usr/bin/chromium PORTFOLIO_PREVIOUS=../orig node tests/ui/maintenance.cjs
```

## Persistence and compatibility

Database version 1 still contains the private store and key v3 with data and history. The separate v3-revision key defaults to zero. Updates compare the revision and previous value inside a single read-write transaction. Recovery adds the damaged record under a unique v3-corrupt- key in the same transaction. A transaction failure rolls back both operations. The encrypted recovery download preserves ordinary JSON values after decryption. The local archive preserves structured-clone values even if a cycle or BigInt needs a readable fallback in JSON. Storage failure or deletion of the database itself cannot be repaired by the recovery screen.

js/core/user.js remains in use for the demo constructor, news filtering and legacy user-key migration tests. js/services/db.js keeps the older user and preImport helpers separate from the active v3 write path. schemas/user.json documents the legacy user payload. The current input guard lives in js/core/shape.js and js/core/finance.js. The unused watchImport export was removed. sw.js continues to bypass watch.enc so a private file cannot enter the cache. assets/fonts/.gitkeep is a historical directory marker. The font and OFL license are the runtime assets.

## Configuration inventory

- assets.json defines public symbols, providers and limits for the legacy prices and signals job. The primary market universe is in pipeline/public.py. data/prices.json and data/history retain the earlier public format for signals and compatibility. years.json indexes those history files for the offline cache.
- news_sources.json and asset_keywords.json supply the feed list, trust weights and news tags. Keep the schema feed names synchronized when adding providers.
- chains.json is the legacy EVM network catalog. rpc.json, indexer.json and token_overrides.json are intentionally empty compatibility templates for earlier adapters. The v3 client uses js/services/networks.js and local settings. Editing those templates does not configure the active client. All config files are public. Never put a secret or personal address in them.
- The v3 storage schema and the public schemaVersion 2 for older datasets are independent of the release number.

For a release comparison run `python tests/verify_archive.py ../input.zip`, with the accepted source ZIP identified in REPORT-FA.md. This checks retention of files, selected byte-for-byte invariants, the precache list and a short list of forbidden client API names. It is a targeted regression check.
