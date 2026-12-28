# Architecture Overview

## Stack
- **Frontend**: Vanilla JS SPA in `index.html` (~38K lines)
- **Backend**: Vercel serverless functions (`api/*.js`)
- **Lib**: Shared modules (`lib/*.js`) loaded server-side + client-side via `<script>` tags
- **Storage**: Vercel KV (Redis) for persistence + localStorage for client cache
- **Hosting**: Vercel, auto-deploys on `git push origin main`

## File Map

### `index.html` — Entire SPA
All HTML, CSS, and JS in one file. Architecture by sections:
- Lines 1-8,500: CSS/Tokens
- Lines 8,500-10,275: HTML (sidebar nav + tab panes)
- Lines 10,275-42,708: JS (app logic)

### Tabs (in order)
| Tab | Description | Nav Short |
|-----|-------------|-----------|
| `overview` | Dashboard — portfolio value, trend chart, protocol positions | Home |
| `defi` | DeFi positions — lending/borrowing/vesting | DeFi |
| `prediction` | Prediction markets — Polymarket positions & activity | Predict |
| `perps` | Perpetual DEXs — HL, Nado, GRVT, Phoenix, Lighter | Perps |
| `loops` | Yield loops — Aave, Morpho, Fluid, Kamino, Pendle | Loops |
| `etf` | ETF & Stocks — DCA tracking | ETF |
| `news` | News feed — RSS, Telegram, newsletters, governance | News |
| `history` | Weekly snapshots | History |

### `api/*.js` — Vercel Serverless Functions
| File | Route | Purpose |
|------|-------|---------|
| `aave-proxy.js` | `/api/perps`, `/api/loop-rates`, etc. | Main proxy — perps dashboard, loop snapshots, equity |
| `news.js` | `/api/news` | RSS aggregation + AI ranking for Daily Brief |
| `sync.js` | `/api/sync` | Cloud sync — wallet data, eVault, loops, polymarket |
| `tweets.js` | `/api/tweets` | Kobeissi Letter Telegram scraper |
| `tg-webhook.js` | `/api/tg-webhook` | Telegram bot webhook handler |
| `sync-alerts.js` | `/api/sync-alerts` | Alert state sync |
| `prices.js` | `/api/prices` | Price proxy via CoinGecko |
| `ask.js` | `/api/ask` | AI Q&A with portfolio context |
| `etf-update.js`, `ai.js`, `yahoo.js` | Internal cron | Stock/ETF data, AI helpers |

### `lib/*.js` — Shared Modules
Core business logic:

**Perps/Exchange**: `perps.js`, `closed-leg-reconstruct.js`, `variational-hedge.js`, `lighter-perps.js`, `phoenix-perps.js`, `grvt-proxy.js`, `perpl.js`

**Loops**: `loop-rates.js`, `loop-snapshots.js`, `loop-snapshot-apy.js`, `loop-solana-rates.js`, `loop-official-urls.js`, `loop-token-logos.js`, `pendle.js`

**News**: `news.js`, `news-feed-sync.js`, `news-sources.js`

**DeFi/Portfolio**: `defi-pnl.js`, `defi-export.js`, `defi-protocol-keys.js`, `protocol-apr.js`, `etf-dca.js`, `position-peak-window.js`

**Polymarket**: `polymarket-resolver.js` (active), `pm.js` (re-export shim), `polymarket-balance.js`, `polymarket-profile.js`

**Infrastructure**: `kv.js`, `coingecko-fetch.js`, `logo-resolver.js`, `cron-runner.js`, `sync-array-guard.js`, `event-log.js`, `activity.js`, `watcher-wallet-sync.js`, `check-alerts-run.js`, `variational-settlement-capture.js`, `variational-funding-clock.js`, `variational-equity.js`

**Price**: `price.js`, `price-answer.js`

### Key Dependencies
- **Native `fetch`** (Node.js 18+) — all HTTP
- **Chart.js** (CDN) — charts in dashboard
- **xlsx-js-style** (CDN) — Excel export
- **No build step** — raw HTML/JS deployed directly to Vercel

## Data Flow
1. `sync.js` (cron or browser push) → Vercel KV
2. Browser loads from KV via sync API on page load
3. Most operations render from `localStorage` cache
4. News fetched from `/api/news` (server-side RSS + Groq)
5. Governance proposals fetched browser-side from Snapshot GraphQL