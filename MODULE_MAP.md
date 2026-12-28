# Module Map — For AI Coding Agents

## Entry Points
| File | Loaded by | Purpose |
|------|-----------|---------|
| `index.html` | Browser | Entire SPA |
| `api/aave-proxy.js` | Vercel → `/api/*` | Main proxy (~10 rewrites) |
| `api/sync.js` | Vercel → `/api/sync` | Cloud sync endpoint |

## index.html JS Sections (line ranges approximate)
| Lines | Section |
|-------|---------|
| 10,275-11,125 | State, constants, setup |
| 11,125-12,300 | Sync, localStorage helpers |
| 12,300-15,300 | Wallet management, portfolio loading |
| 15,300-18,400 | DeFi positions rendering |
| 18,400-20,000 | Prediction markets (Polymarket) |
| 20,000-20,800 | ETF & Stocks |
| 20,800-21,300 | Perps DEXs dashboard |
| 21,300-29,200 | Perps charting, detail panels |
| 29,200-31,400 | News Feed / Daily Brief |
| 31,400-31,900 | fetchDailyNews — entry point |
| 31,900-37,700 | Opportunity monitors, terminal, watcher (deprecated) |
| 37,700-40,000 | Snapshot history / misc |
| 40,000-42,708 | Boot, modals, event handlers |

## Tab Rendering Functions
| Function | Shows | Called From |
|----------|-------|-------------|
| `renderDashboard()` | Overview tab | `loadData` callback |
| `renderProtocols()` | DeFi positions | `switchTab('defi')` |
| `renderPrediction()` | Prediction markets | `switchTab('prediction')` |
| `renderPerps()` | Perps dashboard | `switchTab('perps')` |
| `renderLoops()` | Loops tab | `switchTab('loops')` |
| `renderEtf()` | ETF tab | `switchTab('etf')` |
| `fetchDailyNews()` | News Feed | `switchTab('news')` |
| `renderSnapshots()` | History tab | `switchTab('history')` |

## Polymarket Modules (active)
```
lib/pm.js → lib/polymarket-resolver.js
         → lib/polymarket-balance.js
         → lib/polymarket-profile.js
```

## Perps Modules (dependency chain)
```
api/aave-proxy.js
  → lib/perps.js (core)
    → lib/grvt-proxy.js
    → lib/phoenix-perps.js
    → lib/lighter-perps.js
    → lib/perpl.js
    → lib/variational-hedge.js
      → lib/closed-leg-reconstruct.js
      → lib/position-peak-window.js
      → lib/variational-funding-clock.js
```

## Loops Modules
```
lib/loop-rates.js
  → lib/loop-solana-rates.js
  → lib/loop-official-urls.js
  → lib/pendle.js
lib/loop-snapshots.js (KV persistence)
lib/loop-snapshot-apy.js (APY calculations)
```

## News Modules
```
api/news.js (server)
  → lib/kv.js
index.html (client — fetchDailyNews)
  → fetchGovernanceFeed() — Snapshot GQL (browser-side)
```

## Sync Flow
```
Browser mutation → sync.js POST → Vercel KV
Browser load → sync.js GET → localStorage
Cron → cron-runner.js → api/aave-proxy → KV
```

## Testing
| Command | What it tests |
|---------|---------------|
| `npm run test:perps` | All perps regression tests |
| `node tests/perps-regression.test.mjs` | Perps full suite (~3600 lines) |
| `node tests/defi-pnl.test.mjs` | DeFi PnL accounting |
| `node tests/etf-dca.test.mjs` | ETF DCA costing |
| `node tests/perps-wallet-persist.mjs` | Wallet persistence |