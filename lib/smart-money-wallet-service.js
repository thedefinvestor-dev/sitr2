/**
 * Smart Money Trades — wallet watchlist service.
 * Persists labeled wallet addresses using the app's localStorage pattern.
 */

window.SmartMoneyWalletService = (function () {
  'use strict';

  var WALLETS_KEY = 'vault-smart-money-wallets';

  function loadWallets() {
    try {
      var raw = localStorage.getItem(WALLETS_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (w) { return w && w.label && w.address; });
    } catch (e) {
      console.warn('[SmartMoney] Failed to load wallets:', e);
      return [];
    }
  }

  function saveWallets(wallets) {
    try {
      localStorage.setItem(WALLETS_KEY, JSON.stringify(wallets));
    } catch (e) {
      console.warn('[SmartMoney] Failed to save wallets:', e);
    }
  }

  function isValidAddress(address) {
    return /^0x[a-fA-F0-9]{40}$/.test(String(address).trim());
  }

  function addWallet(label, address) {
    var trimmedLabel = String(label).trim();
    var trimmedAddr = String(address).trim().toLowerCase();

    if (!trimmedLabel) return { ok: false, error: 'Label is required.' };
    if (!isValidAddress(trimmedAddr)) return { ok: false, error: 'Invalid address. Must be a 42-character 0x-prefixed EVM address.' };

    var wallets = loadWallets();
    for (var i = 0; i < wallets.length; i++) {
      if (wallets[i].address.toLowerCase() === trimmedAddr) {
        return { ok: false, error: 'Wallet address already tracked.' };
      }
    }

      wallets.push({ label: trimmedLabel, address: trimmedAddr });
    saveWallets(wallets);
    return { ok: true };
  }

  function removeWallet(address) {
    var trimmedAddr = String(address).trim().toLowerCase();
    var wallets = loadWallets().filter(function (w) { return w.address.toLowerCase() !== trimmedAddr; });
    saveWallets(wallets);
  }

  function updateWalletLabel(address, newLabel) {
    var trimmedAddr = String(address).trim().toLowerCase();
    var trimmedLabel = String(newLabel).trim();
    if (!trimmedLabel) return { ok: false, error: 'Label is required.' };

    var wallets = loadWallets();
    for (var i = 0; i < wallets.length; i++) {
      if (wallets[i].address.toLowerCase() === trimmedAddr) {
        wallets[i].label = trimmedLabel;
        saveWallets(wallets);
        return { ok: true };
      }
    }
    return { ok: false, error: 'Wallet not found.' };
  }

  return {
    loadWallets: loadWallets,
    saveWallets: saveWallets,
    addWallet: addWallet,
    removeWallet: removeWallet,
    updateWalletLabel: updateWalletLabel,
    isValidAddress: isValidAddress,
  };
})();