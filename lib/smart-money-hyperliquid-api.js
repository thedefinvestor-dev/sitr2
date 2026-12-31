/**
 * Smart Money Trades — Hyperliquid REST API service.
 * Read-only public endpoints; no API key or private key required.
 * @see https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint
 */

window.SmartMoneyHyperliquidApi = (function () {
  'use strict';

  var HL_INFO = 'https://api.hyperliquid.xyz/info';
  var FETCH_TIMEOUT_MS = 30000;

  async function hlPost(body) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, FETCH_TIMEOUT_MS);
    try {
      var r = await fetch(HL_INFO, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!r.ok) throw new Error('Hyperliquid HTTP ' + r.status);
      return r.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchOpenPositions(wallet) {
    var data = await hlPost({ type: 'clearinghouseState', user: wallet });
    return data && data.assetPositions ? data.assetPositions : [];
  }

  async function fetchFills(wallet, startTime, endTime) {
    startTime = startTime || 0;
    endTime = endTime || Date.now();
    return hlPost({
      type: 'userFillsByTime',
      user: wallet,
      startTime: startTime,
      endTime: endTime,
      aggregateByTime: false,
    });
  }

  async function fetchOpenOrders(wallet) {
    return hlPost({ type: 'frontendOpenOrders', user: wallet });
  }

  async function fetchMetaAndAssetCtxs() {
    var data = await hlPost({ type: 'metaAndAssetCtxs' });
    var universe = data && data[0] && data[0].universe ? data[0].universe : [];
    var assetCtxs = data && data[1] ? data[1] : [];
    return { universe: universe, assetCtxs: assetCtxs };
  }

  return {
    fetchOpenPositions: fetchOpenPositions,
    fetchFills: fetchFills,
    fetchOpenOrders: fetchOpenOrders,
    fetchMetaAndAssetCtxs: fetchMetaAndAssetCtxs,
  };
})();