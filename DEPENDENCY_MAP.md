# DEPENDENCY MAP

## Script Load Order (index.html)

```
Chart.js (CDN)
xlsx-js-style (CDN)
lib/defi-pnl.js
lib/etf-dca.js
lib/loop-token-logos.js
lib/defi-export.js
lib/protocol-apr.js
lib/defi-protocol-keys.js
lib/variational-funding-clock.js
lib/closed-leg-reconstruct.js
lib/position-peak-window.js
lib/variational-hedge.js
  │
  └──→ js/app.js (depends on all of the above globals)
          │
          ├── Telegram posts (inline script)
          ├── Aave Cap Monitor (inline script)
          ├── Alert sync (inline script)
          └── beforeunload flush (inline script)
```

## API → Lib Dependencies

```
api/aave-proxy.js → lib/perps.js, lib/variational-hedge.js, lib/kv.js, lib/cron-runner.js, lib/loop-rates.js, lib/loop-snapshots.js, lib/logo-resolver.js
api/news.js      → lib/kv.js
api/sync.js      → lib/kv.js, lib/loop-snapshots.js, lib/sync-array-guard.js, lib/news-feed-sync.js, lib/watcher-wallet-sync.js, lib/event-log.js, lib/polymarket-balance.js, lib/polymarket-profile.js, lib/logo-resolver.js, lib/check-alerts-run.js, lib/cron-runner.js
api/tg-webhook.js → lib/kv.js, lib/price-answer.js, lib/polymarket-resolver.js, api/ask.js
api/sync-alerts.js → lib/kv.js
```

## Lib → Lib Dependencies

```
lib/logo-resolver.js      → lib/loop-token-logos.js, lib/coingecko-fetch.js
lib/loop-rates.js         → lib/loop-solana-rates.js, lib/loop-official-urls.js, lib/pendle.js
lib/loop-snapshots.js     → zlib, lib/loop-solana-rates.js
lib/perps.js              → lib/grvt-proxy.js, lib/variational-hedge.js, lib/phoenix-perps.js, lib/kv.js, lib/closed-leg-reconstruct.js, lib/perpl.js, lib/lighter-perps.js
lib/variational-hedge.js  → lib/variational-funding-clock.js, lib/closed-leg-reconstruct.js, lib/position-peak-window.js
lib/check-alerts-run.js   → lib/kv.js, lib/price.js, lib/event-log.js
lib/event-log.js          → lib/kv.js, lib/activity.js
lib/cron-runner.js        → lib/kv.js, lib/perps.js, lib/loop-rates.js, lib/loop-snapshots.js, lib/logo-resolver.js, lib/etf-update-run.js
lib/etf-update-run.js     → lib/kv.js, lib/etf-dca.js
lib/polymarket-profile.js → lib/polymarket-balance.js
lib/price.js              → lib/polymarket-resolver.js
lib/price-answer.js       → lib/price.js
lib/pm.js                 → lib/polymarket-resolver.js (re-export shim)
```