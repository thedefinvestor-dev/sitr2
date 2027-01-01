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

        function _buildPayload(type, wallet, extra) {
          var payload = { type: type, user: wallet };
          if (extra && extra.dex) payload.dex = extra.dex;
          return payload;
        }

        async function fetchOpenPositions(wallet) {
          var allPositions = [];
          var okCalls = 0;

          // Query the default (first) perp DEX
          try {
            var data = await hlPost({ type: 'clearinghouseState', user: wallet });
            okCalls++;
            if (data && data.assetPositions && data.assetPositions.length > 0) {
              allPositions = allPositions.concat(data.assetPositions);
            }
          } catch (e) { /* counted below */ }

          // Also query the xyz perp DEX (HIP-3) — wallet may have positions on both
          try {
            var data2 = await hlPost({ type: 'clearinghouseState', user: wallet, dex: 'xyz' });
            okCalls++;
            if (data2 && data2.assetPositions && data2.assetPositions.length > 0) {
              allPositions = allPositions.concat(data2.assetPositions);
            }
          } catch (e) { /* counted below */ }

          // Both DEX calls failed — treat as a fetch error, not "no positions"
          if (okCalls === 0) throw new Error('Hyperliquid unreachable');
          return allPositions;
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

        // userFills has no time params and returns the NEWEST fills; use it to
        // anchor live positions, then page forward with userFillsByTime.
        function fetchRecentFills(wallet) {
          return hlPost({ type: 'userFills', user: wallet });
  }

        async function fetchOpenOrders(wallet) {
          var allOrders = [];

          try {
            var orders = await hlPost({ type: 'frontendOpenOrders', user: wallet });
            if (Array.isArray(orders)) allOrders = allOrders.concat(orders);
          } catch (e) { /* ignore */ }

          // Also fetch orders from the xyz DEX
          try {
            var orders2 = await hlPost({ type: 'frontendOpenOrders', user: wallet, dex: 'xyz' });
            if (Array.isArray(orders2)) allOrders = allOrders.concat(orders2);
          } catch (e) { /* ignore */ }

          return allOrders;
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
    fetchRecentFills: fetchRecentFills,
    fetchOpenOrders: fetchOpenOrders,
    fetchMetaAndAssetCtxs: fetchMetaAndAssetCtxs,
  };
})();