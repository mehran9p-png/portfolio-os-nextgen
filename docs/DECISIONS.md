# Engineering decisions

- Publish a separate root-level v3 app and use a database name scoped to v3 and its subpath.
- Separate manual accounts, positions, loan balances and chain snapshots and fold ledger events chronologically.
- Preserve exact decimal strings in storage and use fixed-point BigInt at scale 10^18 for monetary arithmetic.
- Keep interest, transfer and trading currencies explicit and use the local USDT cross where available.
- Use Gregorian UTC dates on disk and Intl Persian calendar conversion and date controls in the UI.
- Generate monthly dues in the Jalali calendar, clamp invalid final days and reconcile the last amortization payment to the remaining balance.
- Calculate daily returns using end-of-day external contributions, income and expenses. Exclude internal cash transfers. Value reviewed wallet flows using the closest supported quote within three days.
- Compute annualized XIRR by bounded bisection with actual days over 365 and suppress unbracketed roots.
- Treat historical cash balances as opening balances on their effective dates and use up to three prior calendar days of observations for missing quotes.
- Exclude unpriced tokens and expose missing observations instead of using zero as their quote.
- Preserve manual and on-chain holdings independently unless explicitly linked by wallet and token ID, flag matching tickers, reserve watch-only roles for observation and prevent duplicate chain and address pairs.
- Deduplicate reviewed activities with chain, transaction and leg identifiers and mark them as nonposting to prevent crediting assets already represented in chain snapshots.
- Keep unknown token decimals visibly raw until the owner supplies the normalized quantity and price.
- Treat NFT balances and protocol receipts separately from confirmed market valuations. Allow direct entry for unsupported positions.
- Query public providers only on explicit wallet sync. Use a user-chosen HTTPS endpoint and optional encrypted key for compatible gateways.
- Use DEX Screener only for matching base-token addresses and pairs reporting at least USD 50,000 of liquidity. Prefer the deepest eligible pair returned.
- Use independent 12-uniform standardized shocks, a fixed seed and 240 monthly paths for repeatable scenario comparisons. Annual parameters are nominal and divided by 12.
- Show a nominal early-payoff comparison without discounting future interest. Runway is current cash divided by the next payment.
- Use a fee-adjusted fixed point to recalculate target wealth and sort simulated sells before buys. No transaction execution.
- Keep demo and real profiles isolated. Persist one IndexedDB record containing active data and the eight most recent restore points.
- Use one public market universe independent of owners' private holdings. Prices for unsupported instruments can be entered locally.
- Restrict scripts and styles to the same origin. Allow HTTPS connections so users can configure arbitrary EVM RPC hosts.
- Serve static HTML and modules directly. Precache local code, CSS, licensed fonts and synthetic fixtures, refresh public JSON independently.
- Keep local financial data outside logs and repository files. Test using synthetic accounts and no user wallet addresses.

- Store dated Tehran prices in a separate toman map so stock quotes do not get multiplied by USD conversion twice.
- Normalize supported wallet identifiers, compare snapshot quantities with reviewed activity and interrupt returns when a change cannot be reconciled.
- Resolve NFT collection floors by platform and contract, with a strict contract match and finite query budget.
- Pin optional ERC-4626 reads to one block and revalue the receipt in place without adding a second balance.
- Keep token transfer legs separate from native network fees and provide on-demand detail for older Solana signatures.

## Portfolio OS 3.2 presentation

- Retain the same v3 origin-scoped storage contract, schemas, Python adapters, services and financial core byte for byte.
- Group navigation into five areas. Use a compact bottom bar and route picker on narrow screens.
- Load only the local Vazirmatn variable font. Preserve smaller monetary values with extra significant digits and exact titles.
- Use navy with teal for primary navigation and data, gold for comparison and the main hero action. Keep gain and loss colors independent of asset identity.
- Use cubic paths bounded by adjacent samples, leave missing values disconnected, and keep tooltips on real observations.
- Use a labeled vertical axis, calendar ticks, accessible keyboard navigation and a textual summary alongside the SVG.
- Show a trend only with at least two observations. Unknown token prices remain missing.
- Generate nine illustrations with ImageGen and encode as WebP. The production prompts are in ARTWORK.md.
- Use twelve rows per table page and expand filtered rows for printing. Cards replace tables at mobile widths except for the correlation matrix.
- Keep the demo theme and digit defaults as tiny browser UI preferences independent of the financial record.
- Package the scheduler, validator and deployment jobs alongside the static Pages root. Only public runtime files are deployed to the separate private preview.
