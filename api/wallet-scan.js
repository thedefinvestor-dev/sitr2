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

// Optional keys, read from env only — never hardcode.
// - BLOCKSCOUT_API_KEY: Blockscout Pro API gateway (api.blockscout.com), covers ALL
//   supported chains incl. ones without a public explorer instance (e.g. Arc, 5042).
// - ETHERSCAN_API_KEY: Etherscan V2. Free keys cover Ethereum+Arbitrum; Base/Arc need Pro.
const ETHERSCAN_API_KEY = process.env.ETHERSCAN_API_KEY || '';
const BLOCKSCOUT_API_KEY = process.env.BLOCKSCOUT_API_KEY || '';

// Chain ids for the Blockscout Pro gateway (api.blockscout.com/{chainId}/api/v2/...)
const BLOCKSCOUT_GATEWAY_CHAIN_IDS = { ethereum: 1, base: 8453, arbitrum: 42161, polygon: 137, arc: 5042, bsc: 56 };

const CHAINS = {
  ethereum: { label: 'Ethereum', host: 'https://eth.blockscout.com', coinSymbol: 'ETH' },
  base: { label: 'Base', host: 'https://base.blockscout.com', coinSymbol: 'ETH' },
  arbitrum: { label: 'Arbitrum', host: 'https://arbitrum.blockscout.com', coinSymbol: 'ETH' },
  polygon: { label: 'Polygon', host: 'https://polygon.blockscout.com', coinSymbol: 'MATIC' },
  arc: { label: 'Arc', host: 'https://explorer.arc.io', coinSymbol: 'USDC' },
  bsc: { label: 'BNB Chain', host: null, coinSymbol: 'BNB' },
};

const BROWSER_HEADERS = {
  accept: 'application/json',
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
};

// Minimum USD value for a token to be worth importing into holdings
const WALLET_SCAN_MIN_VALUE = 10;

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

// Etherscan V2 scanner fallback.
// Free tier: ethereum (chainid 1) + arbitrum (42161) [docs: supported-chains].
// Base (8453) is PAID-tier only — surfaced as a clear error.
// Free flow: tokentx discovers token contracts -> tokenbalance per contract -> CoinGecko price.
// Pro flow (paid key): addresstokenbalance returns all balances in one call.
const ETHERSCAN_CHAIN_IDS = { ethereum: 1, base: 8453, arbitrum: 42161, arc: 5042 };
const CG_PLATFORMS = { ethereum: 'ethereum', base: 'base', arbitrum: 'arbitrum-one' };
// Tokens without a Blockscout/Etherscan rate get a CoinGecko contract-price pass
// so unpriced-but-major tokens (PENDLE, MORPHO, …) are not silently dropped.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function priceTokensViaCoinGecko(chain, tokens, cap = 40) {
  const platform = CG_PLATFORMS[chain];
  if (!platform) return;
  const unpriced = tokens.filter((t) => t.price === 0 && t.contract);
  if (!unpriced.length) return;
  const list = unpriced.slice(0, cap);
  await Promise.all(list.map(async (t, idx) => {
    await sleep(idx * 150);
    try {
      const cg = await fetchJson(`https://api.coingecko.com/api/v3/coins/${platform}/contract/${t.contract}`, 10000);
      const usd = cg && cg.market_data && cg.market_data.current_price ? toNum(cg.market_data.current_price.usd) : 0;
      if (usd > 0) { t.price = usd; t.value = t.amount * usd; }
    } catch (e) { /* remains unpriced */ }
  }));
}

function etherscanFriendlyError(msg) {
  const m = String(msg || '');
  if (/Free API access is not supported for this chain/i.test(m)) {
    return 'Etherscan free plan does not cover this chain (Base requires a Pro plan)';
  }
  if (/Pro endpoint|upgrade/i.test(m)) {
    return 'Etherscan Pro endpoint — upgrade required';
  }
  if (/rate limit/i.test(m)) {
    return 'Etherscan rate limit reached';
  }
  return m.slice(0, 140);
}

// Pro endpoint: one call, all balances with usd_price.
async function etherscanProTokens(address, chainId) {
  const data = await fetchJson(`https://api.etherscan.io/v2/api?chainid=${chainId}&module=account&action=addresstokenbalance&address=${address}&page=1&offset=100&apikey=${ETHERSCAN_API_KEY}`, 15000);
  if (data.status !== '1' || !Array.isArray(data.result)) {
    const msg = typeof data.result === 'string' ? data.result : `status ${data.status}`;
    throw new Error(msg);
  }
  return data.result.map((t) => {
    const decimals = toNum(t.decimals);
    const amount = rawToAmount(t.balance, decimals);
    const price = toNum(t.usd_price);
    return {
      symbol: String(t.symbol || '').trim().toUpperCase() || String(t.contract || '').slice(0, 6).toUpperCase(),
      name: String(t.name || '').trim(),
      contract: String(t.contract || ''),
      decimals,
      amount,
      price,
      value: amount * price,
    };
  });
}

// Free-tier flow: discover via tokentx, then per-contract tokenbalance.
async function etherscanFreeTokens(address, chainId, chain) {
  const tx = await fetchJson(`https://api.etherscan.io/v2/api?chainid=${chainId}&module=account&action=tokentx&address=${address}&page=1&offset=150&sort=desc&apikey=${ETHERSCAN_API_KEY}`, 18000);
  if (tx.status !== '1' || !Array.isArray(tx.result)) {
    throw new Error(typeof tx.result === 'string' ? tx.result : 'tokentx failed');
  }
  const seen = new Map();
  for (const row of tx.result) {
    const contract = String(row.contractAddress || '').toLowerCase();
    if (!contract || seen.has(contract)) continue;
    seen.set(contract, {
      symbol: String(row.tokenSymbol || '').trim().toUpperCase() || contract.slice(0, 6).toUpperCase(),
      name: String(row.tokenName || '').trim(),
      contract,
      decimals: toNum(row.tokenDecimal) || 18,
    });
  }
  const contracts = [...seen.keys()].slice(0, 25);
  const balances = await Promise.all(contracts.map(async (contract, idx) => {
    await sleep(idx * 220); // stay under ~4-5 req/s free limit
    try {
      const r = await fetchJson(`https://api.etherscan.io/v2/api?chainid=${chainId}&module=account&action=tokenbalance&contractaddress=${contract}&address=${address}&apikey=${ETHERSCAN_API_KEY}`, 12000);
      if (r.status !== '1') return null;
      return { contract, raw: String(r.result || '0') };
    } catch (e) { return null; }
  }));
  const priced = await Promise.all(balances.filter(Boolean).map(async (b) => {
    if (!b || !/^\d+$/.test(b.raw)) return null;
    const meta = seen.get(b.contract);
    const amount = rawToAmount(b.raw, meta.decimals);
    if (amount <= 0) return null;
    const token = {
      symbol: meta.symbol,
      name: meta.name,
      contract: b.contract,
      decimals: meta.decimals,
      amount,
      price: 0,
      value: 0,
    };
    try {
      const cg = await fetchJson(`https://api.coingecko.com/api/v3/coins/${CG_PLATFORMS[chain]}/contract/${b.contract}`, 10000);
      const usd = cg && cg.market_data && cg.market_data.current_price ? toNum(cg.market_data.current_price.usd) : 0;
      token.price = usd;
      token.value = amount * usd;
    } catch (e) { /* priced fetch failed -> zero value */ }
    return token;
  }));
  return priced.filter(Boolean).filter((t) => t.value >= WALLET_SCAN_MIN_VALUE).sort((a, b) => b.value - a.value);
}

async function fetchEtherscanTokens(address, chain) {
  if (!ETHERSCAN_API_KEY) throw new Error('no ETHERSCAN_API_KEY configured');
  const chainId = ETHERSCAN_CHAIN_IDS[chain];
  if (!chainId) throw new Error('unsupported chain for etherscan');
  if (chain === 'arc') {
    // Arc (5042) is paid-tier only on Etherscan (docs: supported-chains).
    // The free discovery flow cannot run here — Pro key required.
    if (!/^\S+$/.test(ETHERSCAN_API_KEY)) throw new Error('bad key');
    try {
      return await etherscanProTokens(address, chainId);
    } catch (proErr) {
      throw new Error(etherscanFriendlyError((proErr && proErr.message) || 'arc etherscan failed'));
    }
  }
  try {
    return await etherscanProTokens(address, chainId);
  } catch (proErr) {
    const msg = String(proErr && proErr.message || '');
    // Free keys hit Pro-only listing endpoints; fall back to the free flow.
    if (/Pro endpoint|upgrade|addresstokenbalance/i.test(msg) || /status -?\d+/.test(msg) || msg.startsWith('status ')) {
      return await etherscanFreeTokens(address, chainId, chain);
    }
    throw proErr;
  }
}

// Blockscout Pro API gateway: all chains in one endpoint, incl. Arc (5042).
// Shape identical to Blockscout V2 (/token-balances + /addresses).
// API key comes from env (BLOCKSCOUT_API_KEY) or ?apikey= (user-stored, browser-side).
async function fetchBlockscoutGatewayTokens(address, chain, apiKey) {
  if (!apiKey) throw new Error('no BLOCKSCOUT_API_KEY configured');
  const chainId = BLOCKSCOUT_GATEWAY_CHAIN_IDS[chain];
  if (!chainId) throw new Error('unsupported chain for blockscout gateway');
  const base = `https://api.blockscout.com/${chainId}/api/v2/addresses/${address}`;
  const results = await Promise.allSettled([
    fetchJson(`${base}/token-balances?apikey=${encodeURIComponent(apiKey)}`, 18000),
    fetchJson(`${base}?apikey=${encodeURIComponent(apiKey)}`, 12000),
  ]);
  if (results[0].status === 'rejected') {
    const err = results[0].reason || {};
    throw new Error(String(err.message || err) === 'HTTP 401' ? HTTP401_HINT : `gateway request failed: ${err.message || err}`);
  }
  const rows = Array.isArray(results[0].value) ? results[0].value : [];
  const erc20 = rows
      .filter((t) => t && t.token && t.token.type === 'ERC-20' && (t.token.address_hash || t.token.address))
    .map((t) => {
      const decimals = toNum(t.token.decimals);
      const amount = rawToAmount(t.value, decimals);
      const price = toNum(t.token.exchange_rate);
      return {
          symbol: String(t.token.symbol || '').trim().toUpperCase() || String(t.token.address_hash || t.token.address).slice(0, 6).toUpperCase(),
        name: String(t.token.name || '').trim(),
          contract: String(t.token.address_hash || t.token.address),
        decimals,
        amount,
        price,
        value: amount * price,
      };
    })
    .filter((t) => t.amount > 0 && t.symbol && (t.value >= WALLET_SCAN_MIN_VALUE || t.price === 0))
    .sort((a, b) => b.value - a.value)
    .slice(0, 90);
  await priceTokensViaCoinGecko(chain, erc20);
  const priced = erc20.filter((t) => t.value >= WALLET_SCAN_MIN_VALUE).slice(0, 60);
  let native = null;
  if (results[1].status === 'fulfilled') {
    const info = results[1].value || {};
    const amount = rawToAmount(info.coin_balance, 18);
    const price = toNum(info.exchange_rate);
    const value = amount * price;
    // Arc (5042) uses USDC as its native gas token
    const coinSymbol = chain === 'arc' ? 'USDC' : 'ETH';
    if (amount > 0 && value >= WALLET_SCAN_MIN_VALUE) {
      native = { symbol: coinSymbol, name: `${chain} native`, contract: '', decimals: 18, amount, price, value };
    }
  }
  return native ? [native].concat(priced) : priced;
}

const HTTP401_HINT = 'gateway request failed: 401 — check the Blockscout API key';

async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const address = String(first(req.query && req.query.address) || '').trim();
    const chain = String(first(req.query && req.query.chain) || 'ethereum').trim().toLowerCase();
    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
      return res.status(400).json({ error: 'A valid EVM address (0x…) is required' });
    }
    const cfg = CHAINS[chain];
    if (!cfg && !BLOCKSCOUT_GATEWAY_CHAIN_IDS[chain]) {
      return res.status(400).json({ error: 'Unsupported chain. Use ethereum, base, arbitrum or arc.' });
    }

    const gatewayKey = String(first(req.query && req.query.apikey) || '').trim() || BLOCKSCOUT_API_KEY;
    let gatewayError = null;
    if (gatewayKey) {
      try {
        const tokens = await fetchBlockscoutGatewayTokens(address, chain, gatewayKey);
        res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
        return res.status(200).json({ address, chain, tokens, source: 'blockscout-gateway' });
      } catch (e) {
        gatewayError = e.message || 'gateway failed';
        // fall through to public blockscout (if this chain has one) / etherscan below;
        // chains without a public instance (arc) have no other server-side option.
        if (!cfg) throw new Error(gatewayError);
      }
    }
    if (!cfg) throw new Error(gatewayError || 'no public scanner for this chain');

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
        fallbacks.push('etherscan: ' + etherscanFriendlyError(e.message || 'failed'));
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
      throw new Error(`Scanner blockscout failed (${reason || 'unreachable'}); ` + fallbacks.join(' | ') + (chain === 'base' ? ' — note: Base needs a scanner with paid-tier coverage (Blockscout direct-from-browser should still work)' : ''));
    }

    const rows = Array.isArray(results[0].value) ? results[0].value : [];
    let erc20 = rows
          .filter((t) => t && t.token && t.token.type === 'ERC-20' && (t.token.address_hash || t.token.address))
      .map((t) => {
        const decimals = toNum(t.token.decimals);
        const amount = rawToAmount(t.value, decimals);
        const price = toNum(t.token.exchange_rate);
        return {
              symbol: String(t.token.symbol || '').trim().toUpperCase() || String(t.token.address_hash || t.token.address).slice(0, 6).toUpperCase(),
          name: String(t.token.name || '').trim(),
              contract: String(t.token.address_hash || t.token.address),
          decimals,
          amount,
          price,
          value: amount * price,
        };
      })
      .filter((t) => t.amount > 0 && t.symbol && (t.value >= WALLET_SCAN_MIN_VALUE || t.price === 0))
      .sort((a, b) => b.value - a.value)
      .slice(0, 90);
    await priceTokensViaCoinGecko(chain, erc20);
    erc20 = erc20.filter((t) => t.value >= WALLET_SCAN_MIN_VALUE).slice(0, 60);

    let native = null;
    if (results[1].status === 'fulfilled') {
      const info = results[1].value || {};
      const amount = rawToAmount(info.coin_balance, 18);
      const price = toNum(info.exchange_rate);
      const value = amount * price;
      if (amount > 0 && value >= WALLET_SCAN_MIN_VALUE) {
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
