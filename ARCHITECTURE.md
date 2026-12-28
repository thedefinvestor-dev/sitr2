# ARCHITECTURE

## File Structure

```
├── index.html            ~2,400 lines — HTML + inline scripts (Telegram, Aave, Alert sync)
├── public/styles.css     ~8,500 lines — All styles (extracted from index.html)
├── js/app.js             ~21,300 lines — All JavaScript (extracted from index.html)
├── lib/*.js              Shared modules loaded via <script> tags
├── api/*.js              Vercel serverless functions
├── tests/*.mjs           Test files
└── AGENTS.md             Working conventions
```

## Tab Index (in js/app.js)

| Lines    | Section | Description |
|----------|---------|-------------|
| 1-31     | Animated numbers | `animateValue()` count-up |
| 32-287   | Privacy mask | Double-tap to hide balances |
| 288-662  | Portfolio persistence | Save/load/hydrate from cloud |
| 663-723  | LogoEngine | Token/protocol image resolution |
| 724-981  | News Feed state sync | KV merge helpers |
| 982-1456 | Portfolio helpers + sync | Data + cloud sync |
| 1457-1770| loadData | Main boot sequence |
| 1771-2376| Portfolio painting | Render + sync |
| 2377-2607| Tab navigation | `switchTab()`, tab system |
| 2608-2677| Tab timers | Per-tab refresh timers |
| 2678-2953| Event Log | Activity rendering |
| 2954-3625| Dashboard | Overview tab rendering |
| 3626-3761| DeFi Positions | `defiTab` rendering |
| 3762-4013| Prediction Markets | `predictionTab` rendering |
| 4014-4435| Perps DEXs | `perpsTab` rendering |
| 4436-5064| ETF/Stocks | `etfTab` rendering |
| 5065-5326| Loops | `loopsTab` rendering |
| 5327-5386| History | Snapshots tab |
| 5387-5975| Modal management | Form modals |
| 5976-6362| Stablecoin monitors | Peg monitoring |
| 6363-7268| Wallet management | Wallet tools |
| 7269-21180| Watcher (dead) + Perps | ~14K lines of dead/legacy code |
| 21181+   | News Feed | `fetchDailyNews()` + render |

## Architecture Notes

- **Global scope**: All JS functions share a single global namespace. No modules.
- **Script load order**: lib/*.js → app.js → inline scripts (Telegram, Aave, Alerts)
- **Deprecated tabs**: Watcher and Alert Terminal are hidden (`display:none`) but their JS remains in app.js (dead code)