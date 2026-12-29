import fs from 'fs';
const f = 'D:\\sitr2\\index.html';
let c = fs.readFileSync(f, 'utf8');
const marker = 'container.appendChild(embed);\n});\n</script>\n\n\n\n\n\n</script>';
const idx = c.indexOf(marker);
if (idx === -1) { console.log('MARKER NOT FOUND'); process.exit(1); }
const bodyEnd = c.indexOf('</body>', idx);
if (bodyEnd === -1) { console.log('BODY END NOT FOUND'); process.exit(1); }
const replacement = 'container.appendChild(embed);\n});\n</script>\n<script>\n// Background portfolio sync — periodically saves local data to server\nasync function syncPortfolioToServer() {\n  try {\n    const get = (k, fb) => { try { return JSON.parse(localStorage.getItem(k) || fb); } catch(e) { return JSON.parse(fb); } };\n    const payload = {\n      portfolio: get("portfolio-data-pro", "null"),\n      polymarketWallets: (get("portfolio-data-pro", "{}")?.polymarketWallets || []),\n      watchlist: get("wl-data", "[]"),\n      snapshots: get("portfolio-snapshots", "{}"),\n      customTokens: get("vault-custom-tokens", "{}"),\n      watcherWallets: get("vault-watcher-wallets", "[]"),\n      watcherLinks: get("watcher-links", "[]"),\n      opinionWallets: get("opinion-config", "{}")?.wallets || [],\n      tgChannels: get("vault_tg_channels", "[]"),\n    };\n    if (!payload.portfolio) return;\n    await fetch("/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });\n  } catch(e) { console.warn("[VaultSync]", e.message); }\n}\nsetTimeout(syncPortfolioToServer, 3000);\nsetInterval(syncPortfolioToServer, 5 * 60 * 1000);\n</script>\n</body>';
c = c.substring(0, idx) + replacement;
fs.writeFileSync(f, c, 'utf8');
console.log('OK');