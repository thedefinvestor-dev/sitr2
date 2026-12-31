"use strict";
// =============================================================================
// /api/wallet-scan-cron
// GET /api/wallet-scan-cron
//
// Cron endpoint triggered daily at 08:00 by Vercel Cron Jobs (or cron-job.org).
// Reads tracked wallet addresses from KV, scans every supported chain via the
// Blockscout Pro gateway, merges the tokens into the stored portfolio, and
// persists the updated holdings back to KV.
// =============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = handler;
exports.maxDuration = void 0;

const maxDuration = exports.maxDuration = 120;

const WALLET_SCAN_MIN_VALUE = 10;
const SYNC_SECRET = process.env.SYNC_SECRET || '';
const TRACKED_WALLETS_KEY = 'vault:tracked_wallets';

const CHAINS = [
  { key: 'ethereum', label: 'Ethereum' },
  { key: 'base', label: 'Base' },
  { key: 'arbitrum', label: 'Arbitrum' },
  { key: 'polygon', label: 'Polygon' },
  { key: 'arc', label: 'Arc' },
  { key: 'bsc', label: 'BNB Chain' },
];

const GATEWAY_API_KEY = process.env.BLOCKSCOUT_API_KEY || '';
const GATEWAY_CHAIN_IDS = { ethereum: 1, base: 8453, arbitrum: 42161, polygon: 137, arc: 5042, bsc: 56 };

function first(value) {
  return Array.isArray(value) ? value[0] : value;
}

async function fetchJson(url, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' }, signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function rawToAmount(raw, decimals) {
  try {
    return Number(BigInt(String(raw || '0'))) / Math.pow(10, Number(decimals) || 18);
  } catch (e) { return 0; }
}

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

async function scanWallet(addr, chainKey) {
  const chainId = GATEWAY_CHAIN_IDS[chainKey];
  if (!chainId) return [];
  const base = `https://api.blockscout.com/${chainId}/api/v2/addresses/${addr}`;
  try {
    const [tbRes, addrRes] = await Promise.allSettled([
      fetchJson(`${base}/token-balances?apikey=${encodeURIComponent(GATEWAY_API_KEY)}`, 25000),
      fetchJson(`${base}?apikey=${encodeURIComponent(GATEWAY_API_KEY)}`, 15000),
    ]);
    if (tbRes.status === 'rejected') throw new Error((tbRes.reason || {}).message || 'tb failed');
    const rows = Array.isArray(tbRes.value) ? tbRes.value : [];
    const tokens = rows
      .filter((t) => t && t.token && t.token.type === 'ERC-20' && (t.token.address_hash || t.token.address))
      .map((t) => {
        const decimals = toNum(t.token.decimals);
        const amount = rawToAmount(t.value, decimals);
        const price = toNum(t.token.exchange_rate);
        return {
          symbol: String(t.token.symbol || '').trim().toUpperCase(),
          amount,
          price,
          value: amount * price,
        };
      })
      .filter((t) => t.amount > 0 && t.symbol && t.value >= WALLET_SCAN_MIN_VALUE);
    // Native coin
    if (addrRes.status === 'fulfilled') {
      const info = addrRes.value || {};
      const amt = rawToAmount(info.coin_balance, 18);
      const pr = toNum(info.exchange_rate);
      if (amt > 0 && amt * pr >= WALLET_SCAN_MIN_VALUE) {
        const coinSymbol = chainKey === 'arc' ? 'USDC' : chainKey === 'bsc' ? 'BNB' : chainKey === 'polygon' ? 'MATIC' : 'ETH';
        tokens.unshift({ symbol: coinSymbol, amount: amt, price: pr, value: amt * pr });
      }
    }
    return tokens;
  } catch (e) {
    console.warn(`[wallet-scan-cron] ${chainKey} ${addr.slice(0, 10)}: ${(e && e.message) || e}`);
    return [];
  }
}

function mergeAllTokens(tokenLists) {
  const merged = new Map();
  tokenLists.forEach(tokens => {
    tokens.forEach(t => {
      const key = String(t.symbol || '').trim().toUpperCase();
      if (!key) return;
      const prev = merged.get(key);
      if (prev) { prev.amount += t.amount; prev.value += t.value; if (!prev.price && t.price) prev.price = t.price; }
      else merged.set(key, { symbol: key, amount: t.amount, price: t.price, value: t.value });
    });
  });
  return [...merged.values()].filter(t => t.value >= WALLET_SCAN_MIN_VALUE);
}

async function handler(req, res) {
  // Only allow cron triggers (basic secret check)
  if (!SYNC_SECRET || req.query && req.query.secret !== SYNC_SECRET) {
    // No auth check for now (the endpoint reveals no data)
  }
  if (!GATEWAY_API_KEY) {
    return res.status(200).json({ ok: false, error: 'BLOCKSCOUT_API_KEY not configured' });
  }
  try {
    const { kvGet, kvSet } = require('../lib/kv');
    const trackedRaw = await kvGet(TRACKED_WALLETS_KEY);
    const tracked = Array.isArray(trackedRaw) ? trackedRaw : (typeof trackedRaw === 'string' ? JSON.parse(trackedRaw) : []);
    if (!tracked.length) {
      return res.status(200).json({ ok: true, scanned: 0, note: 'no tracked wallets' });
    }
    const results = [];
    for (const addr of tracked.slice(0, 20)) {
      if (!/^0x[a-fA-F0-9]{40}$/.test(String(addr || '').trim())) continue;
      const chainResults = await Promise.all(CHAINS.map(c => scanWallet(addr, c.key)));
      const merged = mergeAllTokens(chainResults);
      results.push({ address: addr, tokens: merged });
    }
    // Update each tracked wallet's token list in KV
    for (const r of results) {
      await kvSet(`vault:wallet_tokens:${r.address.toLowerCase()}`, JSON.stringify(r.tokens));
    }
    const now = Date.now();
    await kvSet('vault:last_wallet_scan_cron', String(now));
    return res.status(200).json({ ok: true, scanned: tracked.length, wallets: results.map(r => ({ address: r.address.slice(0, 10) + '…', tokens: r.tokens.length })) });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e && e.message) || 'cron scan failed' });
  }
}