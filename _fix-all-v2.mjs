import fs from 'fs';

const jsPath = 'D:/sitr2/js/app.js';
let js = fs.readFileSync(jsPath, 'utf8');

// FIX 1: Single "Add + Auto-Track" button (merge into one)
js = js.replace(
  "trackBtn.style.display = addable ? '' : 'none';\n            trackBtn.textContent = 'Add ' + addable + ' & Auto-Track Daily';",
  ''
);
// Remove trackBtn var from fetchWalletHoldings
js = js.replace(
  /const trackBtn = document\.getElementById\('holdingsWalletTrackBtn'\);\n/g,
  ''
);
// Remove the trackBtn.show from the init section of fetchWalletHoldings
js = js.replace(
  /if \(trackBtn\) trackBtn\.style\.display = 'none';\n/g,
  ''
);

// FIX 2: BSC fix — all chains without host go straight to server
js = js.replace(
  "} else if (cfg.needsGateway) {",
  "} else {"
);

// FIX 3: Confirmation + track wallet in addWalletHoldingsToPortfolio
js = js.replace(
  "function addWalletHoldingsToPortfolio() {\n    const addrInput = document.getElementById('holdingsWalletAddress');\n    const walletAddr = (addrInput?.value || '').trim();\n    const addable = _holdingsWalletTokens.filter(t => Number(t.value) > 0 && t.symbol);\n    if (!addable.length) return;",
  "function addWalletHoldingsToPortfolio() {\n    const addrInput = document.getElementById('holdingsWalletAddress');\n    const walletAddr = (addrInput?.value || '').trim();\n    const addable = _holdingsWalletTokens.filter(t => Number(t.value) > 0 && t.symbol);\n    if (!addable.length) return;\n    const totalValue = addable.reduce(function(s,t){return s+Number(t.value)},0);\n    if (!confirm('Add ' + addable.length + ' token' + (addable.length > 1 ? 's' : '') + ' worth ~$' + Math.round(totalValue).toLocaleString('en-US') + ' to Holdings?\\nWallet will be auto-tracked daily.')) return;\n    if (evmValidAddress(walletAddr)) {\n        var list = loadTrackedWallets();\n        if (list.indexOf(walletAddr) < 0) { list.push(walletAddr); saveTrackedWallets(list); }\n    }"
);

// FIX 4: Make expandable work for ANY source > 0, add toggle click
// Find the holdings-row class generation and add onclick
var holdRowMatch = js.match(/<div class="holdings-row\$\{sources\.length >= 1 \? 'expandable' : ''\}"[^>]*>/);
if (holdRowMatch) {
    // already fixed
} else {
    // Fix the expandable condition: use >= 1 instead of > 1
    js = js.replace(
      "holdings-row${sources.length > 1",
      "holdings-row${sources.length >= 1"
    );
    // Add onclick to the holdings-row div that has expandable
    js = js.replace(
      "holdings-row${sources.length >= 1 ? ' expandable' : ''}\">",
      "holdings-row${sources.length >= 1 ? ' expandable' : ''}\" onclick=\"${sources.length >= 1 ? \"this.classList.toggle('expanded')\" : ''}\">"
    );
}

// FIX 5: Simplified addToken with auto-price
js = js.replace(
  "function addToken() {\n    const sym = document.getElementById('tokenSymbol').value;\n    const amt = parseFloat(document.getElementById('tokenAmount').value);\n    const val = parseFloat(document.getElementById('tokenValue').value);\n    if (sym && !isNaN(val)) {\n        mergeToken(sym, amt||0, val);\n        saveData(); updateUI(); closeModal('token');\n        ['tokenSymbol','tokenAmount','tokenValue'].forEach(id => document.getElementById(id).value = '');\n    }\n}",
  "function addToken() {\n    var sym = (document.getElementById('tokenSymbol').value || '').trim().toUpperCase();\n    var amt = parseFloat(document.getElementById('tokenAmount').value);\n    if (!sym || !Number.isFinite(amt) || amt <= 0) { alert('Enter a symbol and amount.'); return; }\n    (async () => {\n        var price = 0;\n        try {\n            var r = await fetch('/api/prices?ids=' + encodeURIComponent(sym), { signal: AbortSignal.timeout(10000) });\n            if (r.ok) {\n                var j = await r.json();\n                price = Number(j?.[sym]?.usd || 0);\n            }\n        } catch(e) { price = 0; }\n        if (price > 0) {\n            var value = amt * price;\n            if (confirm(sym + ': $' + price.toFixed(price >= 100 ? 0 : 4) + ' per token\\n' + amt.toFixed(4) + ' tokens = ~$' + Math.round(value).toLocaleString('en-US') + '\\n\\nAdd to holdings?')) {\n                mergeToken(sym, amt, value, { source: { type: 'manual' } });\n                saveData(); updateUI(); closeModal('token');\n                document.getElementById('tokenSymbol').value = '';\n                document.getElementById('tokenAmount').value = '';\n            }\n        } else {\n            alert('Could not fetch price for ' + sym + '. Try a different symbol or add from the tokens tab.');\n        }\n    })();\n}"
);

fs.writeFileSync(jsPath, js, 'utf8');
console.log('app.js fixes applied');

// HTML fixes
var htmlPath = 'D:/sitr2/index.html';
var html = fs.readFileSync(htmlPath, 'utf8');

// Remove the standalone track button from wallet modal
html = html.replace(
  /<button class="btn btn-primary" id="holdingsWalletTrackBtn"[^>]*>[^<]*<\/button>\s*/g,
  ''
);

// Remove USD Value field from token form
html = html.replace(
  /<div class="form-group">\s*<label class="form-label">USD Value<\/label>\s*<input[^>]*>\s*<\/div>/g,
  ''
);

// Remove Avg Price and Current Price from ETF form
html = html.replace(
  /<div class="form-group">\s*<label class="form-label">Avg Price<\/label>\s*<input[^>]*>\s*<\/div>/g,
  ''
);
html = html.replace(
  /<div class="form-group">\s*<label class="form-label">Current Price<\/label>\s*<input[^>]*>\s*<\/div>/g,
  ''
);

fs.writeFileSync(htmlPath, html, 'utf8');
console.log('HTML fixes applied');

// Append CSS
fs.appendFileSync('D:/sitr2/public/styles.css', '\n#overviewTab .holdings-row.expandable:hover { background:rgba(143,149,208,0.04); }\n#overviewTab .holdings-row.expandable.expanded { background:rgba(143,149,208,0.06); border-bottom:1px solid transparent; }\n');
console.log('CSS appended');