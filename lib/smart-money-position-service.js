/**
 * Smart Money Trades — position normalization, ranking, opening-time reconstruction,
 * and TP/SL order matching.
 */

window.SmartMoneyPositionService = (function () {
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
      tp: null,
      sl: null,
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

  function reconstructOpeningTime(fills, coin, currentSzi) {
    if (!fills || !fills.length) return null;

    var coinFills = [];
    for (var fi = 0; fi < fills.length; fi++) {
      if (fills[fi].coin === coin) coinFills.push(fills[fi]);
    }

    coinFills.sort(function (a, b) {
      var tDiff = Number(a.time) - Number(b.time);
      if (tDiff !== 0) return tDiff;
      return Number(a.tid) - Number(b.tid);
    });

    if (!coinFills.length) return null;

    var trackedSzi = 0;
    var openingTime = null;
    var hasCurrentPosition = false;

    for (var fi = 0; fi < coinFills.length; fi++) {
      var fill = coinFills[fi];
      var fillSz = parseFloat(fill.sz);
      var side = fill.side;
      var change = side === 'B' ? fillSz : -fillSz;
      var startPos = parseFloat(fill.startPosition || 0);
      var newPos = startPos + change;

      var wasFlat = Math.abs(startPos) < 1e-12;
      var didReverse = !wasFlat && (Math.sign(startPos) !== Math.sign(newPos) || Math.abs(newPos) < 1e-12);

      if (didReverse || wasFlat) {
        openingTime = Number(fill.time);
      }

      trackedSzi = newPos;

      if (Math.abs(trackedSzi - currentSzi) < 1e-12) {
        hasCurrentPosition = true;
        break;
      }
    }

    if (!hasCurrentPosition && Math.abs(trackedSzi - currentSzi) >= 1e-12) {
      return null;
    }

    return openingTime;
  }

  // ── TP/SL order matching ────────────────────────────────────────────────────

  function matchTpSlOrders(orders, coin, direction) {
    if (!orders || !orders.length) return { tp: null, sl: null };

    var coinOrders = [];
    for (var i = 0; i < orders.length; i++) {
      if (orders[i].coin === coin && orders[i].reduceOnly !== false) {
        coinOrders.push(orders[i]);
      }
    }

    var tp = null;
    var sl = null;

    for (var i = 0; i < coinOrders.length; i++) {
      var o = coinOrders[i];
      if (!o.isPositionTpsl) continue;

      var triggerPx = o.triggerPx ? parseFloat(o.triggerPx) : null;
      var limitPx = o.limitPx ? parseFloat(o.limitPx) : null;
      var isBuy = o.side === 'B';

      if (direction === 'long') {
        if (!isBuy && triggerPx) {
          if (o.triggerCondition === 2) {
            tp = { type: 'tp', triggerPx: triggerPx, limitPx: limitPx, oid: o.oid };
          } else if (o.triggerCondition === 1) {
            sl = { type: 'sl', triggerPx: triggerPx, limitPx: limitPx, oid: o.oid };
          }
        }
      } else {
        if (isBuy && triggerPx) {
          if (o.triggerCondition === 1) {
            tp = { type: 'tp', triggerPx: triggerPx, limitPx: limitPx, oid: o.oid };
          } else if (o.triggerCondition === 2) {
            sl = { type: 'sl', triggerPx: triggerPx, limitPx: limitPx, oid: o.oid };
          }
        }
      }
    }

    return { tp: tp, sl: sl };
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
    matchTpSlOrders: matchTpSlOrders,
    formatCompact: formatCompact,
    formatPrice: formatPrice,
    formatTimestamp: formatTimestamp,
  };
})();