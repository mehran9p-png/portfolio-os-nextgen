# Verification and operational boundaries

## Historical observations from the supplied archive

The provider results below predate 3.3.0. Current local test scope is recorded in STATUS.md.

- [NerkhAra](https://nerkhara.com/en/api/) returned dollar, tether, 18k gold and Emami coin prices in toman. Its history returned these instruments and BTC, ETH and SOL quoted in tether. Historical crypto is converted with matching dated local tether and dollar rates, an implied dollar rate.
- [Nobitex](https://apidocs.nobitex.ir/) returned a USDT to rial quote. The adapter divides by ten. [CoinGecko](https://docs.coingecko.com/reference/simple-price) returned spot quotes and provider timestamps. Short-lived differences between sources are expected.
- [Chain metadata](https://chainid.network/chains.json) and JSON-RPC network IDs were checked for Ethereum, Arbitrum One, Optimism, Base, Polygon, BNB Chain and Avalanche. This verifies network identity only.
- Bitcoin Blockstream tip, Solana PublicNode health, TronGrid block metadata, TON Center masterchain and jetton list, and Ethereum and Optimism Blockscout stats responded. Private addresses were never sent.
- For API scope see [Esplora](https://github.com/Blockstream/esplora/blob/master/API.md), [Solana token accounts](https://solana.com/developers/cookbook/tokens/get-all-token-accounts), [TronGrid](https://developers.tron.network/docs/get-trc20-transaction-history), [TON Center](https://docs.ton.org/api/v3/overview) and [DEX Screener](https://docs.dexscreener.com/api/reference).

## Remaining boundaries

- [LIVE RESPONSE] The Python adapter retrieved 406 Tehran stock quotes and the index over verified HTTPS. A separate urllib probe failed certificate validation. No TLS bypass is used. Values are the last trades in toman. The date describes retrieval, not the exchange event. Failed refreshes preserve prior rows under stale flags. Not all funds are represented.
- [UNVERIFIED] Coinbase fallback timed out. Use the primary public quotes, retained quotes or manual override. Live availability from GitHub runners and regional networks varies.
- [PARTIAL] Each native balance endpoint responded to a public reference address. Private wallet histories and CORS are not fully verified. Blockscout coverage varies. Routescan provides a second source for Ethereum and Avalanche ERC-20 data. BNB and custom EVM chains may require manual token entry.
- [UNVERIFIED] DEX Screener token-specific liquidity, optional custom RPC key handling with actual providers and contract valuations. Manually price unpriced assets. Unidentified raw balances must be normalized by the user.
- [PARTIAL] Some explorer results omit internal traces or token log indexes. Bitcoin reads confirmed history. Solana expands up to eight recent signatures automatically and offers older details on demand. TON raw quantities without trusted decimals are marked. Item caps and throttling can cause gaps. Transfers between two monitored accounts can still need manual matching.
- [PARTIAL] Collection floors are estimates from CoinGecko, not guaranteed bids. Up to four eligible EVM collections are queried per sync. Other collections can be manually priced. Vault checks read ERC-4626 standard functions only. Users must verify the underlying asset and price. Unsupported DeFi, NFT and LP positions remain manual.
- [PARTIAL] Wallet-level overlap is checked by exact network/address and manual symbol. Different aliases, wrapped tokens, underlying DeFi positions and off-chain cash entries cannot be reliably reconciled automatically. Review custody and token identity manually.
- [PARTIAL] Monthly recurring items feed forecasts. Post actual cash movements to the ledger. Weekly and monthly reports cover trailing 7 and 30 days. Historical valuations depend on captured observations, not a reconstruction of every past transfer. Foreign-denominated account reports use available rates.
- [PARTIAL] Dashboard actions are deterministic prompts. Editable allocations and return assumptions are planning models, not personalized investment recommendations. The risk engine does not model taxes, spreads, broker minimums, liquidity shocks or guaranteed outcomes.
- [UNVERIFIED] Live publication, scheduled production runs, actual notification delivery and long-term storage persistence require the destination GitHub repository or browser. No deployment or messaging was performed.

## Integration references
- [TSETMC market interface reference](https://github.com/BabakEslami/tse-market-data/blob/main/ENDPOINTS.md)
- [Routescan address API](https://docs.routescan.io/api/addresses)
- [Solana transaction metadata](https://solana.com/developers/docs/rpc/json-structures)
- [TON transactions](https://docs.ton.org/api/v3/blockchain-data/get-transactions) and [Jetton transfers](https://docs.ton.org/ecosystem/api/toncenter/v3/jettons/get-jetton-transfers)
- [Tokenized vault standard](https://eips.ethereum.org/EIPS/eip-4626) and [collection metadata](https://docs.coingecko.com/reference/nfts-id)
