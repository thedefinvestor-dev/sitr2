/**
 * Smart Money Trades — main widget component.
 *
 * Renders in the empty center panel (v5-kpi-empty) of the overview dashboard.
 * Shows the four largest Hyperliquid positions across a user-managed watchlist.
 */

// ── Widget state ────────────────────────────────────────────────────────────
var _smState = {
  wallets: [],
  positions: [],
  filteredPositions: [],
  activeFilter: 'All',
  lastUpdateTime: null,
  stale: false,
  loading: true,
  error: null,
  fillsCache: {},
};

// ── Rendering ───────────────────────────────────────────────────────────────

function _getSvc() {
  return window.SmartMoneyPositionService;
}

function renderSmartMoneyTrades() {
  var el = document.getElementById('smartMoneyTrades');
  if (!el) return;

  var svc = _getSvc();
  var st = _smState;
  var wallets = st.wallets;
  var loading = st.loading;
  var error = st.error;
  var stale = st.stale;
  var lastUpdateTime = st.lastUpdateTime;

  // Title + header
  var html = '' +
    '<div class="sm-header">' +
      '<div class="sm-header-left">' +
        '<div class="sm-title-row">' +
          '<span class="sm-title">SMART MONEY TRADES</span>' +
        '</div>' +
      '</div>' +
      '<button class="sm-add-btn" onclick="smartMoneyOpenAddWallet()" title="Add Smart Money Wallet">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>' +
      '</button>' +
    '</div>';

  // Filter chips
  var chips = _getFilterChips();
  html += '<div class="sm-filters">';
  for (var ci = 0; ci < chips.length; ci++) {
    var f = chips[ci];
    html += '<button class="sm-filter-chip' + (f.active ? ' active' : '') + '" onclick="smartMoneySetFilter(\'' + f.label.replace(/'/g, '') + '\')">' + f.label + '</button>';
  }
  html += '</div>';

  // Body
  if (loading) {
      html += '<div class="sm-loading"><div class="sm-spinner"></div></div>';
  } else if (error) {
    html += '<div class="sm-empty">' +
      '<div class="sm-empty-title">Unable to refresh positions</div>' +
      '<div class="sm-empty-sub">' + error + '</div>' +
    '</div>';
  } else if (wallets.length === 0) {
    html += '<div class="sm-empty">' +
      '<div class="sm-empty-title">No wallets tracked yet.</div>' +
      '<div class="sm-empty-sub">Add Hyperliquid wallets to monitor their largest open positions.</div>' +
      '<button class="sm-empty-btn" onclick="smartMoneyOpenAddWallet()">+ Add Wallet</button>' +
    '</div>';
  } else if (st.filteredPositions.length === 0) {
    html += '<div class="sm-empty">' +
      '<div class="sm-empty-title">No active positions for this wallet.</div>' +
    '</div>';
  } else {
    html += '<div class="sm-positions">';
    for (var pi = 0; pi < st.filteredPositions.length; pi++) {
      html += _renderPositionRow(st.filteredPositions[pi]);
    }
    html += '</div>';
  }


  el.innerHTML = html;
}

function _renderPositionRow(pos) {
  var isLong = pos.direction === 'long';
  var pnlPos = pos.unrealizedPnl >= 0;
  var pnlStr = _formatPnlValue(pos.unrealizedPnl);
  var pnlPct = pos.returnOnEquity != null ? '(' + (pos.returnOnEquity * 100).toFixed(1) + '%)' : '';

  var openedStr = '';
  if (pos.openedAt) {
    openedStr = 'Opened ' + _formatOpenedAt(pos.openedAt);
    if (pos.leverage) openedStr += ' &middot; ' + pos.leverage + 'x';
  } else if (pos.openedAtUnavailable) {
    openedStr = '<span title="Hyperliquid historical fill data is insufficient to verify this position&#39;s opening time.">Opened date unavailable</span>';
  }

  var upperCoin = String(pos.coin || '').toUpperCase();
  var tokenIcon = _renderTokenIcon(upperCoin);

  var desc = '<span class="sm-desc-label">' + pos.walletLabel + '</span> ' +
    '<span class="sm-desc-dir sm-dir-' + pos.direction + '">' + (isLong ? 'longed' : 'shorted') + '</span> ' +
    _formatUsdAmount(pos.positionValue) + ' <span class="sm-desc-coin">' + pos.coin + '</span> at a ' +
    '<span class="sm-desc-entry">' + _formatUsdAmount(pos.entryPx) + '</span> avg price';

  var safeId = (pos.walletAddress + ':' + pos.coin).replace(/[^a-zA-Z0-9:]/g, '');

  var detail = '<div class="sm-pos-detail" id="sm-detail-' + safeId + '" style="display:none">' +
    _renderDetailContent(pos) + '</div>';

  return '' +
    '<div class="sm-position-row" onclick="smartMoneyToggleDetail(\'' + safeId + '\')">' +
      '<div class="sm-pos-left">' + tokenIcon + '</div>' +
      '<div class="sm-pos-center">' +
        '<div class="sm-pos-desc">' + desc + '</div>' +
        '<div class="sm-pos-meta">' +
          openedStr +
        '</div>' +
      '</div>' +
      '<div class="sm-pos-right">' +
        '<div class="sm-pnl-badge ' + (pnlPos ? 'sm-pnl-pos' : 'sm-pnl-neg') + '">' +
          '<div class="sm-pos-pnl">' + pnlStr + '</div>' +
          (pnlPct ? '<div class="sm-pos-pnl-pct">' + pnlPct + '</div>' : '') +
        '</div>' +
      '</div>' +
    '</div>' +
    detail;
}

// ── Fill history loading for opening-time reconstruction ────────────────────

var SM_FILL_MAX_PAGES = 30; // anchor page + up to 29 backfills (HL caps pages at 2000 fills)

function _smPosSzi(pos) {
  return pos.direction === 'long' ? pos.size : -pos.size;
}

// Coins whose opening trade is not (yet) contained in `fills`
function _smMissingOpeningCoins(fills, positions) {
  var svc = _getSvc();
  var need = [];
  for (var i = 0; i < positions.length; i++) {
    var pos = positions[i];
    if (pos.openedAt) continue;
    var info = svc.openingEpochInfo(fills, pos.coin, _smPosSzi(pos));
    if (!info.found && need.indexOf(pos.coin) === -1) need.push(pos.coin);
  }
  return need;
}

function _smFillsOldestTime(fills) {
  var oldest = Date.now();
  for (var i = 0; i < fills.length; i++) {
    var t = Number(fills[i].time);
    if (t && t < oldest) oldest = t;
  }
  return oldest;
}

function _smMergeFills(dest, additions) {
  var seen = {};
  for (var i = 0; i < dest.length; i++) {
    if (dest[i].tid != null) seen[dest[i].tid] = true;
  }
  var added = 0;
  for (var j = 0; j < additions.length; j++) {
    var f = additions[j];
    if (!f) continue;
    if (f.tid != null && seen[f.tid]) continue;
    dest.push(f);
    if (f.tid != null) seen[f.tid] = true;
    added++;
  }
  return added;
}

function _smFillEndPos(fill) {
  var start = parseFloat(fill.startPosition || 0);
  var sz = parseFloat(fill.sz);
  if (!isFinite(sz) || isNaN(sz)) return start;
  return fill.side === 'B' ? start + sz : start - sz;
}

// Bounded binary search over fill time for the fill that opened (or
// re-opened) `coin` from flat/opposite side into the live position.
// Works because userFillsByTime returns the EARLIEST fills of a window:
// the first coin fill of {startTime: mid} tells whether the epoch opener
// lies later (pre-epoch fill), exactly at mid-fill (found), or earlier
// (mid-epoch fill). Returns { ts, found } or null.
async function _smBinarySearchOpening(api, addr, coin, szi, hiTime, tol) {
  var isLong = szi > 0;
  var lo = 0;
  var hi = hiTime; // opening fill time ∈ (lo, hi]
  for (var probe = 0; probe < 20 && hi - lo > 5000; probe++) {
    var mid = Math.floor((lo + hi) / 2);
    var page;
    try {
      page = await api.fetchFills(addr, mid, hi + 1);
    } catch (e) {
      return null;
    }
    var coinFills = [];
    for (var i = 0; i < page.length; i++) {
      if (page[i] && page[i].coin === coin) coinFills.push(page[i]);
    }
    if (!coinFills.length) { hi = mid; continue; } // no coin fills that late — opener is earlier
    var first = coinFills[0];
    var start = parseFloat(first.startPosition || 0);
    var end = _smFillEndPos(first);
    var endInside = Math.abs(end) > tol && (end > 0) === isLong;
    var startInside = Math.abs(start) > tol && (start > 0) === isLong;
    if (endInside && !startInside) {
      // Candidate opener — verify the epoch actually survives within hi:
      // if a later coin fill exits the position again, this opener belongs
      // to an older epoch and the real one lies after that exit.
      var lastExitTime = null;
      var stale = false;
      for (var c = 1; c < coinFills.length; c++) {
        var nEnd = _smFillEndPos(coinFills[c]);
        var nInside = Math.abs(nEnd) > tol && (nEnd > 0) === isLong;
        if (!nInside) {
          stale = true;
          lastExitTime = Math.max(lastExitTime || 0, Number(coinFills[c].time));
        }
      }
      if (!stale) return { ts: Number(first.time), found: true };
      lo = Math.max(lo, lastExitTime != null ? lastExitTime : Number(first.time));
      continue;
    }
    if (endInside && startInside) { hi = Number(first.time); continue; } // inside epoch — opener earlier
    lo = Math.max(lo, Number(first.time)); // pre-epoch fill — opener later
  }
  return null;
}

async function _smLoadWalletFills(addr, positions) {
  var api = window.SmartMoneyHyperliquidApi;
  var st = _smState;
  var fills = st.fillsCache[addr];
  if (!fills || !fills.length) {
    // Anchor on the NEWEST fills first (userFills) — the live position's
    // latest change must be in the data for reconstruction to anchor at all.
    try {
      fills = await api.fetchRecentFills(addr);
    } catch (e1) {
      try {
        fills = await api.fetchRecentFills(addr); // one retry for transient HL hiccups
      } catch (e2) {
        return []; // reconstruction will report "Opened date unavailable"
      }
    }
  }
  // userFillsByTime pages oldest-first, so history BEFORE the anchor window
  // can be reached with {startTime: 0, endTime: anchorStart-1} (the wallet's
  // first 2000 fills). For dense accounts whose epochs sit in between, a
  // bounded binary search over fill time locates each missing epoch's
  // opening fill, whose page is then merged in so reconstruction verifies.
  var need = _smMissingOpeningCoins(fills, positions);
  var pages = 0;
  while (need.length && pages < SM_FILL_MAX_PAGES) {
    var older;
    try {
      older = await api.fetchFills(addr, 0, _smFillsOldestTime(fills) - 1);
    } catch (e) {
      break;
    }
    if (!older || !older.length) break; // anchor window already reaches the wallet's first fill
    if (!_smMergeFills(fills, older)) break; // API keeps returning duplicates
    pages++;
    need = _smMissingOpeningCoins(fills, positions);
  }
  if (need.length && positions.length) {
    var anchorOldest = _smFillsOldestTime(fills);
    for (var mi = 0; mi < need.length; mi++) {
      var coin = need[mi];
      var pos0 = null;
      for (var zi = 0; zi < positions.length; zi++) {
        if (positions[zi].coin === coin) { pos0 = positions[zi]; break; }
      }
      if (!pos0) continue;
      var tol = Math.max(1e-9, Math.abs(_smPosSzi(pos0)) * 1e-6);
      var opening = await _smBinarySearchOpening(api, addr, coin, _smPosSzi(pos0), anchorOldest, tol);
      if (opening && opening.found) {
        try {
          var around = await api.fetchFills(addr, opening.ts - 1, opening.ts + 1);
          if (around && around.length) _smMergeFills(fills, around);
        } catch (e2) { /* keep search result as-is */ }
      }
    }
  }
  st.fillsCache[addr] = fills;
  return fills;
}

function _formatPnlValue(value) {
  var v = Number(value) || 0;
  var abs = Math.abs(v);
  var body = abs >= 1000 ? Math.round(abs).toLocaleString('en-US') : abs.toFixed(2);
  return (v < 0 ? '-$' : '+$') + body;
}

function _formatUsdAmount(value) {
  var v = Number(value);
  if (!isFinite(v) || isNaN(v)) return '\u2014';
  var abs = Math.abs(v);
  var sign = v < 0 ? '-' : '';
  if (abs >= 1000) return sign + '$' + Math.round(abs).toLocaleString('en-US');
  if (abs >= 1) return sign + '$' + abs.toFixed(2);
  if (abs >= 0.01) return sign + '$' + abs.toFixed(4);
  return sign + '$' + abs.toFixed(6);
}

function _formatOpenedAt(ts) {
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var d = new Date(ts);
  var hours = d.getHours();
  var ampm = hours >= 12 ? 'PM' : 'AM';
  var h12 = hours % 12 || 12;
  var minStr = String(d.getMinutes()).padStart(2, '0');
  return MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + h12 + ':' + minStr + ' ' + ampm;
}

function _renderTokenIcon(upperCoin) {
  var hasEngine = typeof LogoEngine !== 'undefined' && LogoEngine.makeSvgFallback;
  if (hasEngine) {
    var attr = upperCoin.replace(/"/g, '');
    var peek = LogoEngine._peekTokenImage ? LogoEngine._peekTokenImage(upperCoin) : null;
    var src = peek || LogoEngine.makeSvgFallback(upperCoin.substring(0, 4), upperCoin);
    return '<div class="sm-token-icon">' +
      '<img data-logo-symbol="' + attr + '" data-logo-type="token" src="' + src + '" alt="' + attr + '">' +
    '</div>';
  }
  return '<div class="sm-token-icon" style="background:var(--teal);display:flex;align-items:center;justify-content:center;font:700 0.6rem var(--ff-mono);color:#000">' + upperCoin.charAt(0) + '</div>';
}

function _renderDetailContent(pos) {
  var svc = _getSvc();
  var addrShort = pos.walletAddress.slice(0, 6) + '&hellip;' + pos.walletAddress.slice(-4);
  var isLong = pos.direction === 'long';
  var dirColor = isLong ? 'var(--green)' : 'var(--red)';
  var dirLabel = isLong ? '&uarr; Long' : '&darr; Short';

  var rows = [
    ['Wallet', pos.walletLabel + ' (' + addrShort + ')' +
      ' <span onclick="navigator.clipboard.writeText(\'' + pos.walletAddress + '\');event.stopPropagation();" style="cursor:pointer" title="Copy address">&#x1F4CB;</span>'],
    ['Asset', pos.coin],
    ['Direction', '<span style="color:' + dirColor + '">' + dirLabel + '</span>'],
    ['Size', svc.formatCompact(pos.size)],
    ['Notional Exposure', svc.formatCompact(pos.positionValue)],
    ['Avg Entry', svc.formatPrice(pos.entryPx)],
    ['Unrealized P&amp;L', '<span style="color:' + (pos.unrealizedPnl >= 0 ? 'var(--green)' : 'var(--red)') + '">' + svc.formatCompact(pos.unrealizedPnl) + '</span>'],
    ['Return on Equity', pos.returnOnEquity != null ? (pos.returnOnEquity * 100).toFixed(2) + '%' : '&mdash;'],
    ['Leverage', pos.leverage ? pos.leverage + 'x' : '&mdash;'],
    ['Margin Type', pos.marginType || '&mdash;'],
    ['Liquidation Price', pos.liquidationPx ? svc.formatPrice(pos.liquidationPx) : '&mdash;'],
    ['Margin Used', pos.marginUsed ? svc.formatCompact(pos.marginUsed) : '&mdash;'],
    ['Opened', pos.openedAt ? svc.formatTimestamp(pos.openedAt) : 'Date unavailable'],
  ];

  var table = '<table class="sm-detail-table">';
  for (var i = 0; i < rows.length; i++) {
    table += '<tr><td class="sm-detail-label">' + rows[i][0] + '</td><td class="sm-detail-value">' + rows[i][1] + '</td></tr>';
  }
  table += '</table>';
  return table;
}

function _getFilterChips() {
  var st = _smState;
  var chips = [];
  chips.push({ label: 'All', active: st.activeFilter === 'All' });
  for (var i = 0; i < st.wallets.length; i++) {
    chips.push({ label: st.wallets[i].label, active: st.activeFilter === st.wallets[i].label });
  }
  return chips;
}

// ── Data fetching ───────────────────────────────────────────────────────────

function refreshSmartMoneyTrades() {
  var api = window.SmartMoneyHyperliquidApi;
  var walletSvc = window.SmartMoneyWalletService;
  var posSvc = window.SmartMoneyPositionService;

  _smState.loading = true;
  _smState.error = null;
  renderSmartMoneyTrades();

  var st = _smState;
  var wallets = walletSvc.loadWallets();
  _smState.wallets = wallets;

  if (wallets.length === 0) {
    _smState.loading = false;
    _smState.positions = [];
    _smState.filteredPositions = [];
    renderSmartMoneyTrades();
    return;
  }

  // Filter to active wallets
  var activeWallets = [];
  if (st.activeFilter === 'All') {
    activeWallets = wallets;
  } else {
    for (var wi = 0; wi < wallets.length; wi++) {
      if (wallets[wi].label === st.activeFilter) activeWallets.push(wallets[wi]);
    }
  }

  // Step 1: fetch positions for all active wallets (auto-detects default vs xyz DEX)
  var posPromises = [];
  for (var wi = 0; wi < activeWallets.length; wi++) {
    (function (w) {
      posPromises.push(
          api.fetchOpenPositions(w.address).then(function (positions) {
            return { wallet: w, assetPositions: positions, failed: false };
        }).catch(function () {
            return { wallet: w, assetPositions: [], failed: true };
        })
      );
    })(activeWallets[wi]);
  }

  Promise.all(posPromises).then(function (positionResults) {
    var anyFailed = false;
    for (var ci = 0; ci < positionResults.length; ci++) {
      if (positionResults[ci].failed) anyFailed = true;
    }
    if (anyFailed) {
      // Fetch failed — do not poison the cache or the 30-minute timer.
      // Keep any previously loaded data visible and mark it stale.
      _smState.stale = true;
      _smState.loading = false;
      if (_smState.filteredPositions.length === 0) {
          _smState.error = 'Unable to refresh positions';
      }
      renderSmartMoneyTrades();
      return;
    }
    var allPositions = [];
    var walletsWithPosSet = {};
    var walletPositionsByAddr = {};

    for (var ri = 0; ri < positionResults.length; ri++) {
      var r = positionResults[ri];
          for (var pi = 0; pi < r.assetPositions.length; pi++) {
            var pos = posSvc.normalizePosition(r.assetPositions[pi], r.wallet.address, r.wallet.label);
        if (pos) {
          allPositions.push(pos);
          walletsWithPosSet[r.wallet.address] = true;
          (walletPositionsByAddr[r.wallet.address] = walletPositionsByAddr[r.wallet.address] || []).push(pos);
        }
      }
    }

    var walletsWithPositions = Object.keys(walletsWithPosSet);

    // Step 2: fetch fills for opening-time reconstruction. The initial
    // userFillsByTime page caps at 2000 entries, which for active traders
    // only covers the last hours — paginate backwards until every open
    // position's opening trade is in hand (or a page cap is reached).
    var fillPromises = [];
    for (var fi = 0; fi < walletsWithPositions.length; fi++) {
      (function (addr) {
        fillPromises.push(
          _smLoadWalletFills(addr, walletPositionsByAddr[addr] || []).then(function (fills) {
            return { address: addr, fills: fills };
          })
        );
      })(walletsWithPositions[fi]);
    }

    return Promise.all(fillPromises).then(function (fillResults) {
      var fillsByWallet = {};
      for (var fi = 0; fi < fillResults.length; fi++) {
        if (fillResults[fi]) fillsByWallet[fillResults[fi].address] = fillResults[fi].fills || [];
      }

      for (var pi = 0; pi < allPositions.length; pi++) {
        var pos = allPositions[pi];
        var fills = fillsByWallet[pos.walletAddress] || [];
        var currentSzi = pos.direction === 'long' ? pos.size : -pos.size;
        var openedAt = posSvc.reconstructOpeningTime(fills, pos.coin, currentSzi);
        if (openedAt) {
          pos.openedAt = openedAt;
        } else {
          pos.openedAtUnavailable = true;
        }
      }

      st.positions = allPositions;
      st.filteredPositions = posSvc.rankTopPositions(allPositions, 4);
      st.lastUpdateTime = Date.now();
      st.stale = false;
      st.loading = false;
      _smTouchRefresh();
      _smSaveCache();
      renderSmartMoneyTrades();
    });
  }).catch(function (err) {
    console.error('[SmartMoney] Refresh failed:', err);
    _smState.error = err && err.message ? err.message : 'Failed to load positions.';
    _smState.stale = true;
    _smState.loading = false;
    renderSmartMoneyTrades();
  });
}

// ── Filter change ───────────────────────────────────────────────────────────

function smartMoneySetFilter(label) {
  _smState.activeFilter = label;
  refreshSmartMoneyTrades();
}

// ── Detail toggle ───────────────────────────────────────────────────────────

function smartMoneyToggleDetail(id) {
  var el = document.getElementById('sm-detail-' + id);
  if (!el) return;
  el.style.display = el.style.display !== 'none' ? 'none' : 'block';
}

// ── Wallet management modal ─────────────────────────────────────────────────

function smartMoneyOpenAddWallet() {
  var existingModal = document.getElementById('smartMoneyWalletModal');
  if (!existingModal) {
    _createWalletModal();
  }
  document.getElementById('smartMoneyWalletModal').classList.add('active');
  _renderWalletList();
}

function _createWalletModal() {
  var modal = document.createElement('div');
  modal.className = 'modal';
  modal.id = 'smartMoneyWalletModal';
  modal.onclick = function (e) { if (e.target === this) smartMoneyCloseWalletModal(); };
  modal.innerHTML = '' +
    '<div class="modal-content" style="max-width:420px" onclick="event.stopPropagation()">' +
      '<div class="modal-header">Add Smart Money Wallet</div>' +
      '<div class="sm-modal-field">' +
        '<label>Wallet label</label>' +
        '<input type="text" id="smWalletLabel" placeholder="e.g. S" maxlength="4" style="text-transform:uppercase">' +
      '</div>' +
      '<div class="sm-modal-field">' +
        '<label>Hyperliquid address</label>' +
        '<input type="text" id="smWalletAddress" placeholder="0x1234..." maxlength="42">' +
      '</div>' +
      '<div class="sm-modal-error" id="smWalletError"></div>' +
      '<button class="sm-modal-add-btn" onclick="smartMoneyAddWallet()">Add Wallet</button>' +
      '<div class="sm-modal-divider"></div>' +
      '<div class="sm-modal-list-label">Tracked Wallets</div>' +
      '<div class="sm-modal-list" id="smWalletList"></div>' +
    '</div>';
  document.body.appendChild(modal);
}

function smartMoneyCloseWalletModal() {
  var modal = document.getElementById('smartMoneyWalletModal');
  if (modal) modal.classList.remove('active');
}

function smartMoneyAddWallet() {
  var walletSvc = window.SmartMoneyWalletService;
  var label = document.getElementById('smWalletLabel').value.trim();
  var address = document.getElementById('smWalletAddress').value.trim();
  var errorEl = document.getElementById('smWalletError');

    var result = walletSvc.addWallet(label, address);
  if (!result.ok) {
    errorEl.textContent = result.error;
    return;
  }

  errorEl.textContent = '';
  document.getElementById('smWalletLabel').value = '';
  document.getElementById('smWalletAddress').value = '';
  
  _renderWalletList();
  refreshSmartMoneyTrades();
}

function _renderWalletList() {
  var walletSvc = window.SmartMoneyWalletService;
  var wallets = walletSvc.loadWallets();
  var list = document.getElementById('smWalletList');
  if (!list) return;

  if (wallets.length === 0) {
    list.innerHTML = '<div class="sm-modal-empty">No wallets tracked.</div>';
    return;
  }

  var html = '';
  for (var i = 0; i < wallets.length; i++) {
    var w = wallets[i];
    html += '' +
      '<div class="sm-modal-wallet-item">' +
        '<span class="sm-modal-wallet-label">' + w.label + '</span>' +
        '<span class="sm-modal-wallet-addr">' + w.address.slice(0, 6) + '&hellip;' + w.address.slice(-4) + '</span>' +
        '<button class="sm-modal-remove-btn" onclick="smartMoneyRemoveWallet(\'' + w.address.replace(/'/g, '') + '\')" title="Remove">' +
          '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">' +
            '<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>' +
          '</svg>' +
        '</button>' +
      '</div>';
  }
  list.innerHTML = html;
}

function smartMoneyRemoveWallet(address) {
  var walletSvc = window.SmartMoneyWalletService;
  walletSvc.removeWallet(address);
  _renderWalletList();
  refreshSmartMoneyTrades();
}

// ── Initialization ──────────────────────────────────────────────────────────

var SM_REFRESH_MS = 30 * 60 * 1000; // 30 minutes
var SM_STORAGE_KEY = 'vault-smart-money-last-refresh';

/**
 * Returns true if enough time has passed to warrant a refresh.
 */
function _smShouldRefresh() {
  try {
    var last = parseInt(localStorage.getItem(SM_STORAGE_KEY)) || 0;
    return Date.now() - last > SM_REFRESH_MS;
  } catch (e) {
    return true;
  }
}

var SM_CACHE_KEY = 'vault-smart-money-cache-v2'; // v2: row text/opening-time format change

function _smSaveCache() {
  if (_smState.stale) return; // never cache failed/partial fetches
  try {
    var cache = {
      ts: Date.now(),
      wallets: _smState.wallets,
      filteredPositions: _smState.filteredPositions,
      activeFilter: _smState.activeFilter,
    };
    localStorage.setItem(SM_CACHE_KEY, JSON.stringify(cache));
  } catch (e) {}
}

function _smLoadCache() {
  try {
    var raw = localStorage.getItem(SM_CACHE_KEY);
    if (!raw) return false;
    var cache = JSON.parse(raw);
    if (!cache || !cache.filteredPositions) return false;
    // Only restore wallets from cache if we don't already have them from the wallet service
    if (_smState.wallets.length === 0 && cache.wallets) {
      _smState.wallets = cache.wallets;
    }
    _smState.filteredPositions = cache.filteredPositions;
    _smState.activeFilter = cache.activeFilter || 'All';
    _smState.loading = false;
    _smState.lastUpdateTime = cache.ts;
    return true;
  } catch (e) {
    return false;
  }
}

function _smTouchRefresh() {
  try { localStorage.setItem(SM_STORAGE_KEY, String(Date.now())); } catch (e) {}
}

function initSmartMoneyTrades() {
  // Always sync wallets from wallet service (they persist independently)
  var walletSvc = window.SmartMoneyWalletService;
  _smState.wallets = walletSvc.loadWallets();

  var loaded = _smLoadCache();

  // If we have a valid cached positions to show, render now (instant paint)
  if (loaded && _smState.filteredPositions.length > 0) {
    _smState.loading = false;
    renderSmartMoneyTrades();
  }

  // If wallets exist and positions are stale/missing/empty, always fetch fresh data
  if (_smState.wallets.length > 0 && _smState.filteredPositions.length === 0) {
    // Clear any stale cache that might suppress the fetch
    try { localStorage.removeItem(SM_CACHE_KEY); } catch (e) {}
    try { localStorage.removeItem(SM_STORAGE_KEY); } catch (e) {}
    refreshSmartMoneyTrades();
    } else if (_smState.wallets.length === 0) {
      // No wallets — render the empty state immediately
      _smState.loading = false;
      renderSmartMoneyTrades();
  } else if (_smShouldRefresh()) {
    refreshSmartMoneyTrades();
  }

  // Periodic check every 60s
  setInterval(function () {
    if (_smShouldRefresh()) {
      refreshSmartMoneyTrades();
    }
  }, 60000);
}

// ── Expose globally ─────────────────────────────────────────────────────────
if (typeof window !== 'undefined') {
  window.smartMoneyOpenAddWallet = smartMoneyOpenAddWallet;
  window.smartMoneyCloseWalletModal = smartMoneyCloseWalletModal;
  window.smartMoneyAddWallet = smartMoneyAddWallet;
  window.smartMoneySetFilter = smartMoneySetFilter;
  window.smartMoneyToggleDetail = smartMoneyToggleDetail;
  window.smartMoneyRemoveWallet = smartMoneyRemoveWallet;
  window.initSmartMoneyTrades = initSmartMoneyTrades;
  window.refreshSmartMoneyTrades = refreshSmartMoneyTrades;
}

// Node unit-test surface (no-op in the browser)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    _smBinarySearchOpening: _smBinarySearchOpening,
    _smFillEndPos: _smFillEndPos,
    _smMergeFills: _smMergeFills,
  };
}