const { kvGet } = require('./kv');
const https = require('https');

const PM_WALLETS_KEY = 'vault:pm_wallets';
const PORTFOLIO_KEY = 'vault:portfolio';
const FALLBACK_WALLET = '0x2Ec0aa99D26b703585f58bdEd217a640d09e976b';
const PM_AUTH_HEADERS = {};

function normalizeWalletList(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return [...new Set(list
    .map((w) => String(w || '').trim())
    .filter((w) => /^0x[a-fA-F0-9]{40}$/.test(w))
    .map((w) => w.toLowerCase()))];
}

async function getWallets() {
  try {
    const [stored, portfolioRaw] = await Promise.all([
      kvGet(PM_WALLETS_KEY),
      kvGet(PORTFOLIO_KEY),
    ]);
    const fromPm = (() => {
      if (!stored) return [];
      try { return typeof stored === 'string' ? JSON.parse(stored) : stored; }
      catch { return []; }
    })();
    const fromPortfolio = (() => {
      if (!portfolioRaw) return [];
      try {
        const p = typeof portfolioRaw === 'string' ? JSON.parse(portfolioRaw) : portfolioRaw;
        return p?.polymarketWallets || [];
      } catch { return []; }
    })();
    const merged = normalizeWalletList([...fromPm, ...fromPortfolio]);
    return merged.length ? merged : [FALLBACK_WALLET];
  } catch (e) {
    return [FALLBACK_WALLET];
  }
}

// DNS resolution via Cloudflare DoH — matches sync.js pattern
async function resolveHost(hostname) {
  const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`, {
    headers: { accept: 'application/dns-json' }
  });
  if (!response.ok) throw new Error(`DNS fallback returned HTTP ${response.status}`);
  const payload = await response.json();
  const ip = (payload.Answer || []).map(answer => answer.data).find(data => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(data));
  if (!ip) throw new Error(`Could not resolve ${hostname}`);
  return ip;
}

// IP-based HTTPS fetch (bypasses cert issues by resolving DNS manually)
async function fetchJsonViaResolvedIp(url, timeoutMs=15000) {
  const ip = await resolveHost(url.hostname);
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: ip,
      servername: url.hostname,
      path: url.pathname + url.search,
      method: 'GET',
      timeout: timeoutMs,
      headers: { ...PM_AUTH_HEADERS, host: url.hostname, accept: 'application/json' }
    }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(`Polymarket API returned HTTP ${response.statusCode}`));
          return;
        }
        try { resolve(JSON.parse(body)); }
        catch(e) { reject(new Error('Polymarket API returned invalid JSON')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Polymarket API timed out')));
    req.on('error', reject);
    req.end();
  });
}

async function pmFetch(url) {
  // Try regular fetch first, fall back to IP-resolved HTTPS on failure
  try {
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; VaultBot/1.0)',
        'Accept': 'application/json',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) {
    // SSL / DNS failure — try via resolved IP (matches sync.js pattern)
    try {
      const parsed = new URL(url);
      return await fetchJsonViaResolvedIp(parsed);
    } catch (ipErr) {
      console.warn('[activity] Polymarket fetch failed for', url.slice(0,80)+'...', ipErr.message);
      return null;
    }
  }
}

/**
 * Fetch positions with >5% price change in the last 24h across all wallets.
 * Returns array sorted by absolute % change descending.
 */
async function fetchMovers() {
  const wallets = await getWallets();
  const since24h = Math.floor(Date.now() / 1000) - 86400;
  const allPositions = [];

  for (const wallet of wallets) {
    let cursor = null;
    while (true) {
      let url = `https://data-api.polymarket.com/v2/positions?user=${encodeURIComponent(wallet)}&status=OPEN&limit=200`;
      if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;
      let page;
      try { page = await pmFetch(url); } catch (e) { break; }
      if (!page) break;
      // v2 response: { data: [...], cursor: '...' }
      const items = Array.isArray(page) ? page : (page.data || []);
      if (!items.length) break;
      allPositions.push(...items.map(p => ({ ...p, _wallet: wallet })));
      cursor = page.cursor || null;
      if (!cursor) break;
    }
  }

  if (allPositions.length === 0) return [];

  // De-dupe by token_id (v2) or asset
  const seen = new Set();
  const unique = allPositions.filter(p => {
    const key = p.token_id || p.asset || '';
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const movers = [];

  await Promise.all(unique.map(async pos => {
    const tokenId = pos.token_id || pos.asset || '';
    if (!tokenId) return;
    const hist = await pmFetch(
      `https://data-api.polymarket.com/v2/prices-history?token_id=${encodeURIComponent(tokenId)}&interval=max&fidelity=1h`
    );

    const size = parseFloat(pos.current_size || pos.size || 0);
        const curPrice = size > 0 ? parseFloat(pos.current_price || (pos.current_value || pos.currentValue || 0) / size) : 0;
    // v2 prices-history: { data: [...{ t, o, h, l, c, v }] }  (c = close price)
    const history = (hist?.data || hist?.history || []);
        // Find price point closest to 24h ago
        const target = (Date.now() / 1000) - 86400;
        let closest = null;
        let closestDist = Infinity;
        for (const h of history) {
          const ts = Number(h.t || h.timestamp || 0);
          const dist = Math.abs(ts - target);
          if (dist < closestDist) { closestDist = dist; closest = h; }
        }
        const price24hAgo = Number(closest?.c ?? closest?.p ?? closest?.price ?? 0);

    if (!price24hAgo || price24hAgo === 0 || curPrice === 0) return;

    const pctChange = ((curPrice - price24hAgo) / price24hAgo) * 100;
    if (Math.abs(pctChange) < 5) return;

    const allHolding = allPositions.filter(p2 => (p2.token_id || p2.asset) === tokenId);
    movers.push({
      title: pos.title || pos.market_name || 'Unknown Market',
      outcome: pos.outcome || '',
      asset: tokenId,
      slug: pos.slug || pos.marketSlug || pos.market_slug || '',
      eventSlug: pos.eventSlug || pos.event_slug || '',
      marketUrl: pos.marketUrl || pos.url || '',
      pctChange,
      curPrice,
      price24hAgo,
      value: allHolding.reduce((s, p2) => s + parseFloat(p2.current_value || p2.currentValue || 0), 0),
      size: allHolding.reduce((s, p2) => s + parseFloat(p2.size || 0), 0),
    });
  }));

  return movers.sort((a, b) => Math.abs(b.pctChange) - Math.abs(a.pctChange));
}

/**
 * Fetch trades filled in the last 48h across all wallets.
 * Returns array sorted newest first.
 */
async function fetchTrades() {
  const wallets = await getWallets();
  const since = Math.floor(Date.now() / 1000) - (48 * 3600);
  const trades = [];

  for (const wallet of wallets) {
    let cursor = null;
    while (true) {
      let url = `https://data-api.polymarket.com/v2/trades?user=${encodeURIComponent(wallet)}&limit=200&taker_only=false`;
      if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;
      let page;
      try {
        page = await pmFetch(url);
      } catch (e) { break; }
      if (!page) break;
      const items = Array.isArray(page) ? page : (page.data || []);
      if (!items.length) break;
      const recent = items.filter(t => (t.timestamp || 0) >= since);
      // Map v2 trade fields → v1-style fields expected by event-log.js
      for (const t of recent) {
        t._wallet = wallet;
        t.title = t.market?.title || t.title || 'Unknown market';
        t.outcome = t.market?.outcome || t.outcome || '';
        t.slug = t.market?.slug || t.slug || '';
        t.eventSlug = t.market?.eventSlug || t.market?.event_slug || '';
        if (t.token_id && !t.asset) t.asset = t.token_id;
        if (t.price && !t.avgPrice) t.avgPrice = parseFloat(t.price);
        if (t.size && !t.count) t.count = parseFloat(t.size);
      }
      trades.push(...recent);
      cursor = page.cursor || null;
      if (!cursor) break;
    }
  }

  return trades.sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * Format movers + trades into a compact text block for AI prompts.
 */
function formatActivityForPrompt(movers, trades) {
  const lines = ['POLYMARKET PORTFOLIO ACTIVITY (last 48h):'];

  if (movers.length) {
    lines.push('\nPositions with >5% price move:');
    movers.forEach(m => {
      const dir = m.pctChange >= 0 ? '↑' : '↓';
      const sign = m.pctChange >= 0 ? '+' : '';
      lines.push(
        `  ${dir} ${sign}${m.pctChange.toFixed(1)}%  "${m.title}" [${m.outcome}]` +
        `  ${(m.price24hAgo * 100).toFixed(0)}¢→${(m.curPrice * 100).toFixed(0)}¢` +
        `  value $${m.value.toFixed(2)}`
      );
    });
  } else {
    lines.push('\nNo positions moved more than 5% in the last 24h.');
  }

  if (trades.length) {
    lines.push('\nTrades filled today:');
    // Group by market+outcome+side for brevity
    const grouped = new Map();
    for (const t of trades) {
      const key = `${t.title}||${t.outcome}||${t.side}`;
      if (!grouped.has(key)) grouped.set(key, { ...t, totalShares: 0, totalCost: 0, count: 0 });
      const g = grouped.get(key);
      const sz = parseFloat(t.size || 0);
      const pr = parseFloat(t.price || 0);
      g.totalShares += sz;
      g.totalCost += sz * pr;
      g.count++;
    }
    [...grouped.values()].slice(0, 15).forEach(g => {
      const avg = g.totalShares > 0 ? (g.totalCost / g.totalShares * 100).toFixed(0) : '?';
      lines.push(
        `  ${g.side} ${g.totalShares.toFixed(0)} shares  "${g.title}" [${g.outcome}]  avg ${avg}¢` +
        (g.count > 1 ? ` (${g.count} orders)` : '')
      );
    });
  } else {
    lines.push('\nNo trades in the last 48h.');
  }

  return lines.join('\n');
}

module.exports = { fetchMovers, fetchTrades, formatActivityForPrompt, getWallets };
