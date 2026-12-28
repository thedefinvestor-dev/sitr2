# MODULE MAP

## File Roles

| File | Type | Purpose | Entry Points |
|------|------|---------|--------------|
| `index.html` | HTML | App shell, sidebar, tab panes, modals | N/A |
| `public/styles.css` | CSS | All visual styles | Loaded via `<link>` |
| `js/app.js` | JS | All application logic | `loadData()`, `switchTab()`, `fetchDailyNews()` |
| `lib/defi-pnl.js` | Lib | DeFi position PnL FIFO engine | `computeProtocolSnapshotDeltaPnl()` |
| `lib/etf-dca.js` | Lib | ETF DCA cost-basis engine | `etfDca()` |
| `lib/loop-token-logos.js` | Lib | Token logo cache | `loopTokenLogoDataUrl()` |
| `lib/defi-export.js` | Lib | Excel export layout | `defiExportWorkbook()` |
| `lib/protocol-apr.js` | Lib | Protocol APY/APR helpers | `protocolAprDaysDiff()` |
| `lib/defi-protocol-keys.js` | Lib | Protocol position keys | `protocolPositionKey()` |
| `lib/variational-funding-clock.js` | Lib | Funding settlement timing | `variationalFundingClock()` |
| `lib/closed-leg-reconstruct.js` | Lib | Closed position PnL | `reconcileLegRealizedPnl()` |
| `lib/position-peak-window.js` | Lib | Position peak tracking | `positionPeakWindow()` |
| `lib/variational-hedge.js` | Lib | Variational hedge pairing | `VariationalHedge` class |
| `api/aave-proxy.js` | API | Perps + Loops + Snapshots proxy | GET endpoint |
| `api/news.js` | API | RSS aggregation + Groq ranking | GET endpoint |
| `api/sync.js` | API | KV persistence + wallet sync | GET + POST endpoints |
| `api/tg-webhook.js` | API | Telegram bot alerts | POST endpoint |
| `api/sync-alerts.js` | API | Alert persistence | POST endpoint |

## Inline Scripts (in index.html)

| Line | Purpose |
|------|---------|
| ~1821 | Telegram posts toggle (data-telegram attribute) |
| ~1854 | Aave Cap Monitor |
| ~2163 | Alert sync to server |
| ~2353 | beforeunload alert flush |

## Removed Modules (optimized out)

| File | Reason |
|------|--------|
| `lib/polymarket-odds.js` | Dead — superseded by `polymarket-resolver.js` |
| `lib/polymarket-strict.js` | Dead — test-only |
| `lib/polymarket-v2.js` | Dead — test-only |
| `lib/polymarket-v3.js` | Dead — unused |
| `lib/polymarket-v4.js` | Dead — unused |