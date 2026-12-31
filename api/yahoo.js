"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.default = handler;
// Vercel serverless function: proxy Yahoo Finance chart API server-side.
// Races query1 and query2 endpoints simultaneously — whichever wins.
// Falls back to IP-resolved HTTPS + CSV download when cert/DNS fails.
// Usage: /api/yahoo?s=GC%3DF   or   /api/yahoo?s=%5EGSPC
// Optional: &range=1mo&interval=1d for historical chart data.
const https = require('https');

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

async function fetchJsonViaResolvedIp(url, timeoutMs=15000) {
  const ip = await resolveHost(url.hostname);
  return new Promise((resolve, reject) => {
    const req = https.request({
        hostname: ip,
        servername: url.hostname,
        path: url.pathname + url.search,
        method: 'GET',
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'application/json, text/plain, */*',
          'Accept-Language': 'en-US,en;q=0.9',
          'Referer': 'https://finance.yahoo.com/',
          'Origin': 'https://finance.yahoo.com',
          'host': url.hostname,
        }
    }, response => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { body += chunk; });
        response.on('end', () => {
          if (response.statusCode < 200 || response.statusCode >= 300) {
            reject(new Error(`${url.hostname} returned HTTP ${response.statusCode}`));
            return;
          }
          try { resolve(JSON.parse(body)); }
          catch(e) { reject(new Error(`${url.hostname} returned invalid JSON`)); }
        });
    });
    req.on('timeout', () => req.destroy(new Error(`${url.hostname} timed out`)));
    req.on('error', reject);
    req.end();
  });
}

async function handler(req, res) {
  const symbol = req.query.s;
  if (!symbol) {
    return res.status(400).json({
      error: 'Missing symbol parameter ?s='
    });
  }
  const allowedRanges = new Set(['1d', '5d', '7d', '1mo', '3mo', '6mo', 'ytd', '1y', '5y', 'max']);
  const allowedIntervals = new Set(['1h', '1d', '1wk', '1mo']);
  const range = allowedRanges.has(String(req.query.range || '').toLowerCase()) ? String(req.query.range).toLowerCase() : '2d';
  const interval = allowedIntervals.has(String(req.query.interval || '').toLowerCase()) ? String(req.query.interval).toLowerCase() : '1d';
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Referer': 'https://finance.yahoo.com/',
    'Origin': 'https://finance.yahoo.com'
  };
  const makeUrl = (host, retry) => {
      const u = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;
      return retry ? u + '&_=' + Date.now() + retry : u;
    };
    const tryFetch = async (url) => {
        const timeout = 12000;
        const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
    if (!response.ok) throw new Error(`Yahoo proxy returned ${response.status}`);
    const data = await response.json();
      const result = data?.chart?.result?.[0];
      const hasTimestamps = Array.isArray(result?.timestamp) && result.timestamp.length > 0;
      const hasCloses = result?.indicators?.quote?.[0]?.close?.length > 0;
      if (!hasTimestamps || !hasCloses) {
          throw new Error(`Yahoo proxy returned no chart data`);
    }
    return data;
  };
  try {
        // Try query1/query2 with regular fetch, then IP-resolved fallback, then CSV
      let lastError = null;
      for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
              const data = await tryFetch(makeUrl(host, attempt));
            res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
            res.setHeader('Access-Control-Allow-Origin', '*');
            return res.status(200).json(data);
          } catch (err) {
            lastError = err;
            if (attempt < 2) await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
          }
        }
      }
        // Fallback 1: try IP-resolved HTTPS (bypasses DNS/SSL issues)
        try {
          for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
            const chartUrl = new URL(makeUrl(host));
            const data = await fetchJsonViaResolvedIp(chartUrl);
            const result = data?.chart?.result?.[0];
            if (Array.isArray(result?.timestamp) && result.timestamp.length > 0 &&
                result?.indicators?.quote?.[0]?.close?.length > 0) {
              res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
              res.setHeader('Access-Control-Allow-Origin', '*');
              return res.status(200).json(data);
            }
          }
        } catch(e) { lastError = e; }
        // Fallback 2: Yahoo Finance CSV download endpoint
        try {
          const csvUrl = `https://query1.finance.yahoo.com/v7/finance/download/${encodeURIComponent(symbol)}?interval=${interval === '1h' ? '1h' : '1d'}&events=history`;
          const csvRes = await fetch(csvUrl, { headers, signal: AbortSignal.timeout(10000) });
          if (csvRes.ok) {
            const csv = await csvRes.text();
            const lines = csv.trim().split('\n').slice(1).filter(l => l).reverse();
            const timestamps = [];
            const closes = [];
            for (const line of lines) {
              const cols = line.split(',');
              if (cols.length < 5) continue;
              const ts = new Date(cols[0]).getTime() / 1000;
              const close = parseFloat(cols[4]);
              if (Number.isFinite(ts) && Number.isFinite(close) && close > 0) {
                timestamps.push(ts);
                closes.push(close);
              }
            }
            if (timestamps.length >= 2) {
              const data = { chart: { result: [{ timestamp: timestamps, indicators: { quote: [{ close: closes }] } }] } };
              res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
              res.setHeader('Access-Control-Allow-Origin', '*');
              return res.status(200).json(data);
            }
          }
        } catch(e) { lastError = e; }
      throw lastError || new Error('Yahoo Finance unreachable');
  } catch (err) {
    return res.status(500).json({
      error: err.message
    });
  }
}
//# sourceMappingURL=yahoo.js.map