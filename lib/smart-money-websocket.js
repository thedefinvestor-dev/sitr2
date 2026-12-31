/**
 * Smart Money Trades — Hyperliquid WebSocket service.
 * Handles subscriptions, reconnection, and message dispatch for position updates.
 *
 * Rate limits: max 10 unique user subscriptions per IP for user-specific streams.
 * Beyond that, fall back to REST polling.
 */

window.SmartMoneyWebSocket = (function () {
  'use strict';

  var HL_WS = 'wss://api.hyperliquid.xyz/ws';
  var RECONNECT_DELAY_MS = 3000;
  var MAX_RECONNECT_ATTEMPTS = 10;
  var POLL_INTERVAL_MS = 15000;

  function SmartMoneyWebSocket() {
    this._ws = null;
    this._subscriptions = {}; // key -> callback
    this._reconnectAttempts = 0;
    this._shouldReconnect = true;
    this._pollTimers = {};
    this._pollFallbackAddresses = {};
  }

  SmartMoneyWebSocket.prototype.subscribe = function (walletAddress, subscriptionType, callback) {
    var key = walletAddress + ':' + subscriptionType;
    if (this._subscriptions[key]) {
      this._subscriptions[key] = callback;
      return;
    }
    this._subscriptions[key] = callback;

    if (this._countWsSubscriptions() >= 10) {
      this._startPollFallback(walletAddress, subscriptionType, callback);
    } else {
      this._ensureConnected();
      this._sendSubscribe(walletAddress, subscriptionType);
    }
  };

  SmartMoneyWebSocket.prototype.unsubscribe = function (walletAddress, subscriptionType) {
    var key = walletAddress + ':' + subscriptionType;
    delete this._subscriptions[key];
    this._clearPollTimer(key);
    this._sendUnsubscribe(walletAddress, subscriptionType);
  };

  SmartMoneyWebSocket.prototype.disconnect = function () {
    this._shouldReconnect = false;
    this._subscriptions = {};
    for (var k in this._pollTimers) {
      if (this._pollTimers.hasOwnProperty(k)) {
        clearInterval(this._pollTimers[k]);
      }
    }
    this._pollTimers = {};
    if (this._ws) {
      this._ws.close();
      this._ws = null;
    }
  };

  // ── Private ──

  SmartMoneyWebSocket.prototype._countWsSubscriptions = function () {
    var addrs = {};
    for (var key in this._subscriptions) {
      if (this._subscriptions.hasOwnProperty(key)) {
        var addr = key.split(':')[0];
        if (!this._pollFallbackAddresses[addr]) {
          addrs[addr] = true;
        }
      }
    }
    var count = 0;
    for (var a in addrs) { if (addrs.hasOwnProperty(a)) count++; }
    return count;
  };

  SmartMoneyWebSocket.prototype._ensureConnected = function () {
    if (this._ws && (this._ws.readyState === WebSocket.OPEN || this._ws.readyState === WebSocket.CONNECTING)) return;

    var self = this;
    this._ws = new WebSocket(HL_WS);

    this._ws.onopen = function () {
      self._reconnectAttempts = 0;
      for (var key in self._subscriptions) {
        if (self._subscriptions.hasOwnProperty(key)) {
          var parts = key.split(':');
          var addr = parts[0];
          var type = parts[1];
          if (!self._pollFallbackAddresses[addr]) {
            self._sendSubscribe(addr, type);
          }
        }
      }
    };

    this._ws.onmessage = function (event) {
      try {
        var msg = JSON.parse(event.data);
        self._handleMessage(msg);
      } catch (e) {
        console.warn('[SmartMoney WS] parse error:', e);
      }
    };

    this._ws.onclose = function () {
      if (self._shouldReconnect && self._reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        self._reconnectAttempts++;
        var delay = RECONNECT_DELAY_MS * Math.min(self._reconnectAttempts, 5);
        setTimeout(function () { self._ensureConnected(); }, delay);
      }
    };
  };

  SmartMoneyWebSocket.prototype._sendSubscribe = function (wallet, type) {
    if (!this._ws || this._ws.readyState !== WebSocket.OPEN) return;
    var sub = { type: type, user: wallet, dex: '' };
    this._ws.send(JSON.stringify({ method: 'subscribe', subscription: sub }));
  };

  SmartMoneyWebSocket.prototype._sendUnsubscribe = function (wallet, type) {
    if (!this._ws || this._ws.readyState !== WebSocket.OPEN) return;
    var sub = { type: type, user: wallet };
    this._ws.send(JSON.stringify({ method: 'unsubscribe', subscription: sub }));
  };

  SmartMoneyWebSocket.prototype._handleMessage = function (msg) {
    if (msg.type === 'pong' || msg.type === 'info' || msg.type === 'error') return;
    var channel = msg.channel;
    if (!channel) return;

    var wallet = null;
    if (msg.data && msg.data.user) wallet = msg.data.user;
    if (!wallet) return;

    var data = msg.data;
    var isSnapshot = data && data.isSnapshot === true;

    var subType = null;
    if (channel === 'clearinghouseState') subType = 'clearinghouseState';
    else if (channel === 'orderUpdates') subType = 'orderUpdates';
    else if (channel === 'userFills') subType = 'userFills';
    else return;

    var key = wallet + ':' + subType;
    var cb = this._subscriptions[key];
    if (cb) {
      cb(null, { data: data, isSnapshot: isSnapshot });
    }
  };

  SmartMoneyWebSocket.prototype._startPollFallback = function (wallet, subscriptionType, callback) {
    this._pollFallbackAddresses[wallet] = true;
    var key = wallet + ':' + subscriptionType;
    var self = this;

    this._pollSingle(wallet, subscriptionType, callback);

    var timer = setInterval(function () {
      self._pollSingle(wallet, subscriptionType, callback);
    }, POLL_INTERVAL_MS);

    this._pollTimers[key] = timer;
  };

  SmartMoneyWebSocket.prototype._pollSingle = function (wallet, subscriptionType, callback) {
    var api = window.SmartMoneyHyperliquidApi;
    if (!api) return;

    if (subscriptionType === 'clearinghouseState') {
      api.fetchOpenPositions(wallet).then(function (positions) {
        callback(null, { data: { assetPositions: positions }, isSnapshot: true });
      }).catch(function (err) { callback(err, null); });
    } else if (subscriptionType === 'orderUpdates') {
      api.fetchOpenOrders(wallet).then(function (orders) {
        callback(null, { data: orders, isSnapshot: true });
      }).catch(function (err) { callback(err, null); });
    } else if (subscriptionType === 'userFills') {
      api.fetchFills(wallet).then(function (fills) {
        callback(null, { data: fills, isSnapshot: true });
      }).catch(function (err) { callback(err, null); });
    }
  };

  SmartMoneyWebSocket.prototype._clearPollTimer = function (key) {
    if (this._pollTimers[key]) {
      clearInterval(this._pollTimers[key]);
      delete this._pollTimers[key];
    }
  };

  var _instance = null;
  function getInstance() {
    if (!_instance) _instance = new SmartMoneyWebSocket();
    return _instance;
  }

  return {
    SmartMoneyWebSocket: SmartMoneyWebSocket,
    getInstance: getInstance,
  };
})();