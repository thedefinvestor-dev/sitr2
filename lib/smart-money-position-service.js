/**
 * Smart Money Trades — position normalization, ranking, and opening-time
 * reconstruction from Hyperliquid fill history.
 */

var SmartMoneyPositionService = (function () {
  'use strict';

  // ── Position normalization ─────────────────────────────────────────────────

  function normalizePosition(raw, walletAddress, walletLabel) {
    if (!raw || !raw.position) return null;
    var p = raw.position;
    var szi = parseFloat(p.szi);
    if (!szi || szi === 0) return null;

    var direction = szi > 0 ? 'long' : 'short';
    var size = Math.abs(szi);
    var entryPx = parseFloat(p.entryPx);
    var positionValue = Math.abs(parseFloat(p.positionValue));
    var unrealizedPnl = parseFloat(p.unrealizedPnl);
    var leverage = p.leverage && p.leverage.value != null ? p.leverage.value : null;
    var marginType = p.leverage && p.leverage.type ? p.leverage.type : null;
    var liquidationPx = p.liquidationPx ? parseFloat(p.liquidationPx) : null;
    var marginUsed = p.marginUsed ? parseFloat(p.marginUsed) : null;
    var returnOnEquity = p.returnOnEquity ? parseFloat(p.returnOnEquity) : null;

    return {
      walletAddress: walletAddress,
      walletLabel: walletLabel,
      coin: p.coin,
      direction: direction,
      size: size,
      entryPx: entryPx,
      positionValue: positionValue,
      unrealizedPnl: unrealizedPnl,
      leverage: leverage,
      marginType: marginType,
      liquidationPx: liquidationPx,
      marginUsed: marginUsed,
      returnOnEquity: returnOnEquity,
      openedAt: null,
      openedAtUnavailable: false,
    };
  }

  // ── Ranking ─────────────────────────────────────────────────────────────────

  function rankTopPositions(positions, n) {
    if (n == null) n = 4;
    var sorted = positions.slice().sort(function (a, b) {
      return b.positionValue - a.positionValue;
    });
    return sorted.slice(0, n);
  }

  // ── Opening-timestamp reconstruction ────────────────────────────────────────
  //
  // Hyperliquid fills carry the position size BEFORE the fill (startPosition),
  // so the position's opening trade is the fill whose start was flat (or on
  // the opposite side). We anchor on the newest fill whose resulting size
  // matches the live position, then walk backwards across the contiguous run
  // of fills that kept the position open. Multi-trade positions therefore get
  // the timestamp of their FIRST trade, without any running-sum drift.

  function _fillEndPosition(fill) {
    var start = parseFloat(fill.startPosition || 0);
    var sz = parseFloat(fill.sz);
    if (!isFinite(sz) || isNaN(sz)) return start;
    return fill.side === 'B' ? start + sz : start - sz;
  }

  function reconstructOpeningTime(fills, coin, currentSzi) {
    return openingEpochInfo(fills, coin, currentSzi).ts;
  }

  // Returns { ts, found }. `ts` is the best-known opening timestamp of the
  // current position epoch; `found` is false when ts is only the oldest
  // fill available (the epoch began before the fill window) or when no
  // fill matching the live position exists.
  function openingEpochInfo(fills, coin, currentSzi) {
    if (!fills || !fills.length || !currentSzi) return { ts: null, found: false };

    var coinFills = [];
    for (var fi = 0; fi < fills.length; fi++) {
      if (fills[fi].coin === coin) coinFills.push(fills[fi]);
    }
    if (!coinFills.length) return { ts: null, found: false };

    coinFills.sort(function (a, b) {
      var tDiff = Number(a.time) - Number(b.time);
      if (tDiff !== 0) return tDiff;
      return Number(a.tid) - Number(b.tid);
    });

    // Split fills of one order (e.g. TWAP legs) can share the same timestamp
    // and arrive unordered, which breaks the startPosition chain. Re-order
    // every same-timestamp group: sells arrive with descending startPosition,
    // buys with ascending.
    for (var gs = 0; gs < coinFills.length;) {
      var ge = gs;
      while (ge + 1 < coinFills.length && Number(coinFills[ge + 1].time) === Number(coinFills[gs].time)) ge++;
      if (ge > gs) {
        var group = coinFills.slice(gs, ge + 1);
        var allBuys = true;
        var allSells = true;
        for (var gm = 0; gm < group.length; gm++) {
          if (group[gm].side !== 'B') allBuys = false;
          if (group[gm].side !== 'A') allSells = false;
        }
        if (allBuys || allSells) {
          group.sort(function (a, b) {
            var d = parseFloat(b.startPosition || 0) - parseFloat(a.startPosition || 0);
            return allSells ? d : -d;
          });
          for (var gw = 0; gw < group.length; gw++) coinFills[gs + gw] = group[gw];
        }
      }
      gs = ge + 1;
    }

    var tol = Math.max(1e-9, Math.abs(currentSzi) * 1e-6);
    var isLong = currentSzi > 0;

    // Anchor: newest fill whose resulting position size matches the live one
    var anchorIdx = -1;
    for (var i = coinFills.length - 1; i >= 0; i--) {
      var endPos = _fillEndPosition(coinFills[i]);
      if (Math.abs(endPos - currentSzi) <= tol) {
        anchorIdx = i;
        break;
      }
    }
    if (anchorIdx === -1) return { ts: null, found: false }; // fill history does not reflect the live position

    // Walk backwards while the position persisted; stop at the fill that
    // entered the position from flat or the opposite side. Reaching the very
    // first stored fill while still "inside" the epoch means the opening
    // trade lies beyond the available history (found=false).
    var openIdx = anchorIdx;
    var boundary = false;
    for (var i = anchorIdx; i >= 0; i--) {
      var start = parseFloat(coinFills[i].startPosition || 0);
      var end = _fillEndPosition(coinFills[i]);
      var startInside = Math.abs(start) > tol && (start > 0) === isLong;
      var endInside = Math.abs(end) > tol && (end > 0) === isLong;
      if (startInside && endInside) {
        openIdx = i; // still inside the same position epoch
        if (i === 0) boundary = true;
      } else if (endInside) {
        openIdx = i; // this fill created the position
        break;
      } else {
        break; // history gap or a fill from a different epoch
      }
    }

    return { ts: Number(coinFills[openIdx].time), found: !boundary };
  }

  // ── Formatting helpers ──────────────────────────────────────────────────────

  function formatCompact(value) {
    var abs = Math.abs(value);
    var sign = value < 0 ? '-' : '';
    if (abs >= 1e9) return sign + '$' + (abs / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return sign + '$' + (abs / 1e3).toFixed(2) + 'K';
    return sign + '$' + abs.toFixed(2);
  }

  function formatPrice(price) {
    if (price == null || !isFinite(price)) return '\u2014';
    if (price >= 1000) return '$' + (price / 1000).toFixed(2) + 'K';
    if (price >= 1) return '$' + price.toFixed(2);
    if (price >= 0.01) return '$' + price.toFixed(4);
    return '$' + price.toFixed(6);
  }

  var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  function formatTimestamp(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    var month = MONTHS[d.getMonth()];
    var day = d.getDate();
    var hours = d.getHours();
    var minutes = d.getMinutes();
    var ampm = hours >= 12 ? 'PM' : 'AM';
    var h12 = hours % 12 || 12;
    var minStr = String(minutes).padStart(2, '0');
    var year = d.getFullYear();
    var currentYear = new Date().getFullYear();
    var yearStr = year !== currentYear ? ' \u00b7 ' + year : '';
    return month + ' ' + day + ' \u00b7 ' + h12 + ':' + minStr + ' ' + ampm + yearStr;
  }

  return {
    normalizePosition: normalizePosition,
    rankTopPositions: rankTopPositions,
    reconstructOpeningTime: reconstructOpeningTime,
    openingEpochInfo: openingEpochInfo,
    formatCompact: formatCompact,
    formatPrice: formatPrice,
    formatTimestamp: formatTimestamp,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = SmartMoneyPositionService;
} else if (typeof window !== 'undefined') {
  window.SmartMoneyPositionService = SmartMoneyPositionService;
}