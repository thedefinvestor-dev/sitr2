"use strict";
// =============================================================================
// /api/wallet-scan.js
// GET /api/wallet-scan?address=0x…&chain=ethereum|base|arbitrum
//
// Scans an EVM address for ERC-20 balances (+ native coin) using the free,
// keyless Blockscout V2 explorer instances. Returns a compact token list with
// USD value computed from the explorer's live exchange_rate.
// Response: { address, chain, tokens: [{ symbol, name, contract, amount, price, value }] }
// =============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = handler;
exports.maxDuration = void 0;

const maxDuration = exports.maxDuration = 30;

// Optional: set ETHERSCAN_API_KEY in Vercel env. Free keys are Ethereum-only;
// Pro keys unlock addresstokenbalance on every EVM chain (better reliability).
const ETHERSCAN_API_KEY = process.env.ETHERSCAN_API_KEY || '';

const CHAINS = {
  ethereum: { label: 'Ethereum', host: 'https://eth.blockscout.com', coinSymbol: 'ETH' },
  base: { label: 'Base', host: 'https://base.blockscout.com', coinSymbol: 'ETH' },
  arbitrum: { label: 'Arbitrum', host: 'https://arbitrum.blockscout.com', coinSymbol: 'ETH' },
};

const BROWSER_HEADERS = {
  accept: 'application/json',
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
};

function first(value) {
  return Array.isArray(value) ? value[0] : value;
}

async function fetchJson(url, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: BROWSER_HEADERS, signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function rawToAmount(raw, decimals) {
  try {
    return Number(BigInt(String(raw || '0'))) / Math.pow(10, Number(decimals) || 18);
  } catch (e) {
    return 0;
  }
}

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// Ethplorer free-API fallback for Ethereum mainnet (free key "freekey", rate-limited).
// Used when Blockscout rejects the request (e.g. datacenter IP blocks -> HTTP 403).
async function fetchEthplorerTokens(address) {
  const url = `https://api.ethplorer.io/getAddressInfo/${address}?apiKey=freekey`;
  const data = await fetchJson(url, 15000);
  const out = [];
  const ethRate = toNum(data && data.ethPrice ? data.ethPrice.rate : 0);
  const ethAmount = toNum(data && data.ETH ? data.ETH.balance : 0);
  if (ethAmount > 0 && ethRate * ethAmount >= 1) {
    out.push({ symbol: 'ETH', name: 'Ethereum native', contract: '', decimals: 18, amount: ethAmount, price: ethRate, value: ethAmount * ethRate });
  }
  for (const t of ((data && data.tokens) || [])) {
    const token = t.token || {};
    const tInfo = t.tokenInfo || token;
    const decimals = toNum(tInfo.decimals);
    const amount = toNum(t.balance) / Math.pow(10, decimals || 18);
    const price = toNum(tInfo.price ? tInfo.price.rate : 0);
    const value = amount * price;
    if (amount <= 0 || value < 1) continue;
    out.push({
      symbol: String(tInfo.symbol || '').trim().toUpperCase() || String(tInfo.address || '').slice(0, 6).toUpperCase(),
      name: String(tInfo.name || '').trim(),
      contract: String(tInfo.address || ''),
      decimals,
      amount,
      price,
      value,
    });
  }
  out.sort((a, b) => b.value - a.value);
  return out.slice(0, 60);
}

// Etherscan V2 scanner — needs ETHERSCAN_API_KEY. Free keys only cover
// Ethereum mainnet; Pro keys cover all chains via addresstokenbalance.
async function fetchEtherscanTokens(address, chain) {
  if (!ETHERSCAN_API_KEY) throw new Error('no ETHERSCAN_API_KEY configured');
  const chainId = chain === 'ethereum' ? 1 : chain === 'base' ? 8453 : chain === 'arbitrum' ? 42161 : 0;
  if (!chainId) throw new Error('unsupported chain for etherscan');
  const data = await fetchJson(`https://api.etherscan.io/v2/api?chainid=${chainId}&module=account&action=addresstokenbalance&address=${address}&page=1&offset=100&apikey=${ETHERSCAN_API_KEY}`, 15000);
  if (data.status !== '1' || !Array.isArray(data.result)) {
    const msg = typeof data.result === 'string' ? data.result : `status ${data.status}`;
    throw new Error(etherscanFriendlyError(msg));
  }
  return data.result.map((t) => {
    const decimals = toNum(t.decimals);
    const amount = rawToAmount(t.balance, decimals);
    const price = toNum(t.usd_price || t.tokenPriceUSD);
    return {
      symbol: String(t.symbol || '').trim().toUpperCase() || String(t.contract || '').slice(0, 6).toUpperCase(),
      name: String(t.name || '').trim(),
      contract: String(t.contract || ''),
      decimals,
      amount,
      price,
      value: amount * price,
    };
  }).filter((t) => t.amount > 0 && t.value >= 1)
    .sort((a, b) => b.value - a.value)
    .slice(0, 60);
}

function etherscanFriendlyError(msg) {
  if (/Free API access is not supported for this chain/i.test(msg)) {
    return 'Etherscan free plan does not cover this chain (Pro required)';
  }
  if (/Pro endpoint/i.test(msg)) {
    return 'Etherscan Pro endpoint — upgrade required';
  }
  if (/rate limit/i.test(msg)) {
    return 'Etherscan rate limit reached';
  }
  return msg.slice(0, 140);
}

async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const address = String(first(req.query && req.query.address) || '').trim();
    const chain = String(first(req.query && req.query.chain) || 'ethereum').trim().toLowerCase();
    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
      return res.status(400).json({ error: 'A valid EVM address (0x…) is required' });
    }
    const cfg = CHAINS[chain];
    if (!cfg) {
      return res.status(400).json({ error: 'Unsupported chain. Use ethereum, base or arbitrum.' });
    }

    const results = await Promise.allSettled([
      fetchJson(`${cfg.host}/api/v2/addresses/${address}/token-balances`, 18000),
      fetchJson(`${cfg.host}/api/v2/addresses/${address}`, 12000),
    ]);
    if (results[0].status === 'rejected') {
      const err = results[0].reason || {};
      const reason = String(err.message || err || '');
      const fallbacks = [];
      // 1) Etherscan V2 (if key configured) — Pro covers all chains, free covers ethereum
      try {
        const tokens = await fetchEtherscanTokens(address, chain);
        res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
        return res.status(200).json({ address, chain, tokens, source: 'etherscan' });
      } catch (e) {
        fallbacks.push('etherscan: ' + (e.message || 'failed'));
      }
      // 2) Ethplorer free API — Ethereum mainnet only
      if (chain === 'ethereum') {
        try {
          const tokens = await fetchEthplorerTokens(address);
          res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
          return res.status(200).json({ address, chain, tokens, source: 'ethplorer' });
        } catch (e) {
          fallbacks.push('ethplorer: ' + (e.message || 'failed'));
        }
      }
      throw new Error(`Scanner blockscout failed (${reason || 'unreachable'}); ` + fallbacks.join(' | '));
    }

    const rows = Array.isArray(results[0].value) ? results[0].value : [];
    const erc20 = rows
      .filter((t) => t && t.token && t.token.type === 'ERC-20' && t.token.address)
      .map((t) => {
        const decimals = toNum(t.token.decimals);
        const amount = rawToAmount(t.value, decimals);
        const price = toNum(t.token.exchange_rate);
        return {
          symbol: String(t.token.symbol || '').trim().toUpperCase() || String(t.token.address).slice(0, 6).toUpperCase(),
          name: String(t.token.name || '').trim(),
          contract: String(t.token.address),
          decimals,
          amount,
          price,
          value: amount * price,
        };
      })
      .filter((t) => t.amount > 0 && t.symbol && t.value >= 1)
      .sort((a, b) => b.value - a.value)
      .slice(0, 60);

    let native = null;
    if (results[1].status === 'fulfilled') {
      const info = results[1].value || {};
      const amount = rawToAmount(info.coin_balance, 18);
      const price = toNum(info.exchange_rate);
      const value = amount * price;
      if (amount > 0 && value >= 1) {
        native = { symbol: cfg.coinSymbol, name: cfg.label + ' native', contract: '', decimals: 18, amount, price, value };
      }
    }

    const tokens = native ? [native].concat(erc20) : erc20;
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
    return res.status(200).json({ address, chain, tokens });
  } catch (e) {
    return res.status(502).json({ error: (e && e.message) || 'Wallet scan failed' });
  }
}
