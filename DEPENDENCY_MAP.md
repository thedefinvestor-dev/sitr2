# Dependency Map

## api/*.js → lib dependencies
```
api/aave-proxy.js → lib/perps.js, lib/variational-hedge.js, lib/kv.js,
                    lib/cron-runner.js, lib/loop-rates.js, lib/loop-snapshots.js,
                    lib/logo-resolver.js

api/news.js → lib/kv.js

api/sync.js → lib/kv.js, lib/loop-snapshots.js, lib/sync-array-guard.js,
              lib/news-feed-sync.js, lib/watcher-wallet-sync.js, lib/event-log.js,
              lib/polymarket-balance.js, lib/polymarket-profile.js,
              lib/logo-resolver.js, lib/variational-hedge.js,
              lib/check-alerts-run.js, lib/cron-runner.js

api/ask.js → lib/price-answer.js, lib/pm.js, lib/activity.js

api/tg-webhook.js → lib/kv.js, lib/price-answer.js, lib/polymarket-resolver.js,
                    api/ask.js, lib/price.js

api/sync-alerts.js → lib/kv.js, api/tg-webhook.js

api/prices.js → lib/coingecko-fetch.js

api/etf-update.js → lib/etf-update-run.js
```

## lib/*.js → lib dependencies
```
lib/perps.js → lib/grvt-proxy.js, lib/variational-hedge.js, lib/phoenix-perps.js,
               lib/kv.js, lib/closed-leg-reconstruct.js, lib/perpl.js,
               lib/lighter-perps.js

lib/variational-hedge.js → lib/variational-funding-clock.js,
                           lib/closed-leg-reconstruct.js, lib/position-peak-window.js

lib/cron-runner.js → lib/kv.js, lib/perps.js, lib/loop-rates.js, lib/loop-snapshots.js,
                     lib/logo-resolver.js, lib/etf-update-run.js

lib/loop-rates.js → lib/loop-solana-rates.js, lib/loop-official-urls.js, lib/pendle.js

lib/logo-resolver.js → lib/loop-token-logos.js, lib/coingecko-fetch.js

lib/pm.js → lib/polymarket-resolver.js

lib/polymarket-profile.js → lib/polymarket-balance.js

lib/etf-update-run.js → lib/kv.js, lib/etf-dca.js

lib/check-alerts-run.js → lib/kv.js, lib/price.js, lib/event-log.js

lib/event-log.js → lib/kv.js, lib/activity.js

lib/price-answer.js → lib/price.js

lib/activity.js → lib/kv.js

lib/variational-settlement-capture.js → lib/kv.js, lib/variational-hedge.js

lib/loop-snapshots.js → lib/loop-solana-rates.js
```

## index.html → CDN dependencies
- `https://cdn.jsdelivr.net/npm/chart.js` — Charts
- `https://cdn.jsdelivr.net/npm/xlsx-js-style` — Excel export

## index.html → lib dependencies (loaded via `<script type="module">`)
- `lib/defi-pnl.js` — PnL calculations
- `lib/etf-dca.js` — ETF cost basis
- `lib/loop-token-logos.js` — Token logo URLs
- `lib/defi-export.js` — Excel export builder
- `lib/protocol-apr.js` — Protocol APR computations
- `lib/defi-protocol-keys.js` — Position key helpers
- `lib/variational-funding-clock.js` — Funding clock helpers
- `lib/closed-leg-reconstruct.js` — Close leg reconstruct
- `lib/position-peak-window.js` — PnL peak window
- `lib/variational-hedge.js` — Manual hedge pairing

## Circular dependency note
`lib/variational-hedge.js` is loaded both server-side (by `api/aave-proxy.js`) 
and client-side (by `index.html`). Its exports are used via `module.exports` 
on the server and via the global API object on the client.

## Key standalone modules (no internal deps)
- `lib/kv.js` — KV store wrapper
- `lib/coingecko-fetch.js` — CoinGecko HTTP helper
- `lib/sync-array-guard.js` — Array dedupe/merge utility