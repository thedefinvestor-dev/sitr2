import fs from 'fs';

const jsPath = 'D:/sitr2/js/app.js';
let js = fs.readFileSync(jsPath, 'utf8');

// ── FIX 1: Single "Add + Auto-Track" button ────────────────────────────
// Replace the two-button block in fetchWalletHoldings
const oldBtnBlock = `      addBtn.style.display = '';
        if (addable) {
            addBtn.disabled = false;
            addBtn.textContent = 'Add ' + addable + ' token' + (addable > 1 ? 's' : '') + ' to Holdings';
        } else {
            addBtn.disabled = true;
            addBtn.textContent = 'Nothing priced to add';
        }
        const trackBtn = document.getElementById('holdingsWalletTrackBtn');
        if (trackBtn) {
            trackBtn.style.display = addable ? '' : 'none';
            trackBtn.textContent = 'Add ' + addable + ' & Auto-Track Daily';
        }`;

const newBtnBlock = `      addBtn.style.display = '';
        if (addable) {
            addBtn.disabled = false;
            addBtn.textContent = 'Add ' + addable + ' token' + (addable > 1 ? 's' : '') + ' to Holdings';
        } else {
            addBtn.disabled = true;
            addBtn.textContent = 'Nothing priced to add';
        }`;

js = js.split(oldBtnBlock).join(newBtnBlock);

// ── FIX 2: Remove BSC from browser chain list (gateway-only) ──────────
// The fix is that BSC should use server-only. Bug was cfg.host being null.
// Gateway-only chains now go straight to fetchWalletScanServer
const oldScanLoop = `            if (cfg.host) {
                try {
                    tokens = await fetchBlockscoutChainTokens(addr, chain);
                } catch (directErr) {
                    try {
                        tokens = await fetchWalletScanServer(addr, chain);
                    } catch (serverErr) {
                        failed.push(cfg.label + ': ' + (serverErr && serverErr.message ? serverErr.message : 'scan failed'));
                    }
                }
            } else if (cfg.needsGateway) {
                try {
                    tokens = await fetchWalletScanServer(addr, chain);
                } catch (serverErr) {
                    failed.push(cfg.label + ': ' + (serverErr && serverErr.message ? serverErr.message : 'scan failed'));
                }
            }`;

const newScanLoop = `            if (cfg && cfg.host) {
                try {
                    tokens = await fetchBlockscoutChainTokens(addr, chain);
                } catch (directErr) {
                    try {
                        tokens = await fetchWalletScanServer(addr, chain);
                    } catch (serverErr) {
                        failed.push(cfg.label + ': ' + (serverErr && serverErr.message ? serverErr.message : 'scan failed'));
                    }
                }
            } else {
                try {
                    tokens = await fetchWalletScanServer(addr, chain);
                } catch (serverErr) {
                    failed.push(cfg.label + ': ' + (serverErr && serverErr.message ? serverErr.message : 'scan failed'));
                }
            }`;

js = js.split(oldScanLoop).join(newScanLoop);

// ── FIX 3: Confirmation + dedup on wallet add ──────────────────────────
const oldAddWallet = `function addWalletHoldingsToPortfolio() {
    const addrInput = document.getElementById('holdingsWalletAddress');
    const walletAddr = (addrInput?.value || '').trim();
    const addable = _holdingsWalletTokens.filter(t => Number(t.value) > 0 && t.symbol);
    if (!addable.length) return;
    addable.forEach(t => mergeToken(String(t.symbol).toUpperCase(), Number(t.amount) || 0, Number(t.value) || 0,
        { source: { type: 'wallet', address: walletAddr, chain: t.chain } }));
    saveData(); updateUI(); closeModal('holdingsWallet');
    _holdingsWalletTokens = [];
}`;

const newAddWallet = `function addWalletHoldingsToPortfolio() {
    const addrInput = document.getElementById('holdingsWalletAddress');
    const walletAddr = (addrInput?.value || '').trim();
    const addable = _holdingsWalletTokens.filter(t => Number(t.value) > 0 && t.symbol);
    if (!addable.length) return;
    const totalValue = addable.reduce((s,t) => s + Number(t.value), 0);
    if (!confirm('Add ' + addable.length + ' token' + (addable.length > 1 ? 's' : '') + ' worth ~$' + Math.round(totalValue).toLocaleString('en-US') + ' to Holdings?\\nWallet will be auto-tracked daily.')) return;
    // Also track the wallet
    if (evmValidAddress(walletAddr)) {
        const list = loadTrackedWallets();
        if (!list.includes(walletAddr)) { list.push(walletAddr); saveTrackedWallets(list); }
    }
    addable.forEach(t => mergeToken(String(t.symbol).toUpperCase(), Number(t.amount) || 0, Number(t.value) || 0,
        { source: { type: 'wallet', address: walletAddr, chain: t.chain } }));
    saveData(); updateUI(); closeModal('holdingsWallet');
    _holdingsWalletTokens = [];
}`;

js = js.split(oldAddWallet).join(newAddWallet);

// ── FIX 4: Expand button for wallet-sourced tokens ────────────────────
// Make singles-source expand work for wallet tokens, and add click handler
const oldRowRender = '            <div class="holdings-row' + (sources.length > 1 ? ' expandable' : '') + '">';

const newRowRender = `            <div class="holdings-row${sources.length >= 1 ? ' expandable' : ''}" onclick="${sources.length >= 1 ? "this.classList.toggle('expanded')" : ''}">`;

js = js.split(oldRowRender).join(newRowRender);

// ── FIX 5: Simplified add token/stock forms ──────────────────────────
// Update addToken to fetch price from API
const oldAddToken = `function addToken() {
    const sym = document.getElementById('tokenSymbol').value;
    const amt = parseFloat(document.getElementById('tokenAmount').value);
    const val = parseFloat(document.getElementById('tokenValue').value);
    if (sym && !isNaN(val)) {
        mergeToken(sym, amt||0, val);
        saveData(); updateUI(); closeModal('token');
        ['tokenSymbol','tokenAmount','tokenValue'].forEach(id => document.getElementById(id).value = '');
    }
}`;

const newAddToken = `function addToken() {
    const sym = document.getElementById('tokenSymbol').value.trim().toUpperCase();
    const amt = parseFloat(document.getElementById('tokenAmount').value);
    if (!sym || !Number.isFinite(amt) || amt <= 0) { alert('Enter a symbol and amount.'); return; }
    // Fetch current price via CoinGecko
    (async () => {
        const valEl = document.getElementById('tokenValue');
        const curr = valEl ? parseFloat(valEl.value) : 0;
        let price = 0;
        if (!curr || curr <= 0) {
            try {
                const r = await fetch('/api/prices?ids=' + encodeURIComponent(sym), { signal: AbortSignal.timeout(10000) });
                if (r.ok) {
                    const j = await r.json();
                    price = Number(j?.[sym]?.usd || 0);
                }
            } catch(e) { price = 0; }
        } else {
            price = curr / amt;
        }
        const value = price > 0 ? amt * price : (curr || 0);
        if (price > 0 && confirm(sym + ': $' + price.toFixed(price >= 100 ? 0 : 4) + ' per token\\n' + amt.toFixed(4) + ' tokens = ~$' + Math.round(value).toLocaleString('en-US'))) {
            mergeToken(sym, amt, value, { source: { type: 'manual' } });
            saveData(); updateUI(); closeModal('token');
            ['tokenSymbol','tokenAmount','tokenValue'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
        } else if (price <= 0) {
            alert('Could not fetch price for ' + sym + '. Add token from its tab.');
        }
    })();
}`;

js = js.split(oldAddToken).join(newAddToken);

fs.writeFileSync(jsPath, js, 'utf8');

// ── Update HTML: remove old wallet-add track button, simplify token form ──
let htmlPath = 'D:/sitr2/index.html';
let html = fs.readFileSync(htmlPath, 'utf8');

// Remove the track button from wallet modal
html = html.replace(
  /<button class="btn btn-primary" id="holdingsWalletTrackBtn"[^>]*>[^<]*<\/button>/g,
  ''
);

// Simplify token form: remove value field
html = html.replace(
  /<div class="form-group">\s*<label class="form-label">USD Value<\/label>\s*<input[^>]*><\/div>/g,
  ''
);

// Simplify ETF form: remove avg/current price fields  
html = html.replace(
  /<div class="form-group">\s*<label class="form-label">Avg Price<\/label>\s*<input[^>]*><\/div>/g,
  ''
);
html = html.replace(
  /<div class="form-group">\s*<label class="form-label">Current Price<\/label>\s*<input[^>]*><\/div>/g,
  ''
);

fs.writeFileSync(htmlPath, html, 'utf8');

// ── Update styles.css: add expandable hover effect ─────────────────────
const cssPath = 'D:/sitr2/public/styles.css';
let css = fs.readFileSync(cssPath, 'utf8');
css += '\n#overviewTab .holdings-row.expandable:hover { background:rgba(143,149,208,0.04); }\n';
css += '#overviewTab .holdings-row.expandable.expanded { background:rgba(143,149,208,0.06); }\n';
fs.writeFileSync(cssPath, css, 'utf8');

console.log('All fixes applied');