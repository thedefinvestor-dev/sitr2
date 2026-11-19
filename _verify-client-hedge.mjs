// Harness: verify the MON/SKY residual-hedge UX against the REAL index.html functions.
// Runs: node _verify-client-hedge.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const _logLines = [];
const _origLog = console.log;
console.log = (...a) => { const s = a.map(String).join(' '); _logLines.push(s); _origLog(...a); };
process.on('exit', () => { try { writeFileSync(join(os.tmpdir(), 'vhc_utf8.txt'), _logLines.join('\n'), 'utf8'); } catch (_) {} });

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '.');
const indexHtml = readFileSync(join(ROOT, 'index.html'), 'utf8');
const {
  buildPairedAnalysis,
  buildRateSpreadRows,
} = require('./lib/perps.js');
const VariationalHedge = require('./lib/variational-hedge.js');

function extractBalancedFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  let brace = 0;
  let started = false;
  for (let i = start; i < source.length; i++) {
    if (source[i] === '{') { brace++; started = true; }
    else if (source[i] === '}') { brace--; if (started && brace === 0) return source.slice(start, i + 1); }
  }
  throw new Error(`unclosed function ${name}`);
}

const FUNCS = [
  'perpsPairLegs',
  'perpsPartialHedgeInfo',
  'perpsActivePartialHedgeFor',
  'perpsEffectiveMismatchResidual',
  'perpsPairHasSizeMismatch',
  'perpsPairSizeMismatchText',
  'perpsPartialHedgeButtonHtml',
  'perpsHedgeDismissalKey',
  'perpsLoadHedgeDismissals',
  'perpsIsHedgeDismissed',
  'perpsSetHedgeDismissed',
  'perpsApplyPartialSlicePnlAttribution',
];

const store = {};
const ctx = {
  Date, Number, String, Math, Boolean, Array, Object, JSON, Infinity, NaN,
  window: { VariationalHedge },
  PERPS_HEDGE_DISMISS_KEY: 'vault-perps-hedge-dismissals',
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = v; },
  },
  perpsLoadVariationalHedges: () => hedges,
  perpsVenueShort: (v) => ({ hyperliquid: 'Hyperliquid', nado: 'Nado', grvt: 'GRVT', extended: 'Extended', phoenix: 'Phoenix', variational: 'Variational' }[v] || v),
  perpsFmtSize: (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }),
  perpsFmtUsd: (n) => `$${Number(n).toFixed(2)}`,
  dashEsc: (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])),
  // Step-3 funding helpers — not the target of this test.
  perpsSplitTrackedFundingByMatchedSize: () => ({ slice: [], matched: [] }),
  perpsBuildVariationalDailySeries: () => [],
  perpsRebuildCrossPairSeriesWithMatchedFunding: () => [],
};
let hedges = [];
vm.createContext(ctx);
vm.runInNewContext(`"use strict";
${FUNCS.map((f) => extractBalancedFunction(indexHtml, f)).join('\n\n')}
`, ctx);

function pass(name) { console.log(`PASS: ${name}`); }
function fail(name, msg) { console.log(`FAIL: ${name} — ${msg}`); process.exitCode = 1; }

const now = Date.now();
function emptyFunding() { return { payments: [], totalFunding: 0 }; }
function emptyFills() { return { fills: [], totalFees: 0, totalRealized: 0 }; }
function emptyMatches() { return { matches: [], totalFees: 0, totalRealized: 0 }; }

// ---- Server pairs with real numbers ----
const serverOut = buildPairedAnalysis({
  hlState: { positions: [{ venue: 'hyperliquid', symbol: 'SKY', size: -601000, side: 'short', entryPx: 0.066, markPx: 0.066, notional: 39666, unrealizedPnl: -472.2, cumFundingSinceOpen: 0 }] },
  nadoState: { positions: [
    { venue: 'nado', symbol: 'SKY', size: 301000, side: 'long', entryPx: 0.066, markPx: 0.066, notional: 19866, unrealizedPnl: 414.55, fundingSinceOpen: 0 },
    { venue: 'nado', symbol: 'MON', size: -183900, side: 'short', entryPx: 0.026, markPx: 0.026, notional: 4781.4, unrealizedPnl: 122.19, fundingSinceOpen: 0 },
  ] },
  phoenixState: { positions: [{ venue: 'phoenix', symbol: 'MON', size: 1652170, side: 'long', entryPx: 0.026, markPx: 0.026, notional: 42956.42, unrealizedPnl: -2471.4, fundingSinceOpen: 0 }] },
  hlFunding: emptyFunding(), nadoFunding: emptyFunding(), phoenixFunding: emptyFunding(),
  hlFills: emptyFills(), nadoMatches: emptyMatches(), phoenixFills: emptyFills(),
  spreadRows: buildRateSpreadRows(['SKY', 'MON'], {}, {}, {}, {}, {}, {}, {}),
  days: 30,
});
const skyPair = serverOut.paired.find((p) => p.symbol === 'SKY');
const monPair = serverOut.paired.find((p) => p.symbol === 'MON');
if (!skyPair || !monPair) throw new Error('server did not pair SKY and MON');
if (serverOut.unhedged.length !== 0) throw new Error('server left legs unhedged: ' + JSON.stringify(serverOut.unhedged.map(u => `${u.symbol}:${u.venue}`)));
pass('server pairs MON (nado_phoenix) and SKY (hl_nado), no unhedged');

// ---- MON: partial Var hedge covers the full Phoenix residual ----
hedges = [{
  id: 'mon-hedge-1', symbol: 'MON', trackedVenue: 'phoenix', status: 'open',
  partialHedge: true, partialSize: 1468270, trackedSize: 1468270, variationalSize: -1468270,
  openedAt: now - 86400000,
}];
const monMismatch = ctx.perpsPairHasSizeMismatch(monPair);
const monButton = ctx.perpsPartialHedgeButtonHtml(monPair);
if (monMismatch !== false) fail('MON nado_phoenix must NOT flag size mismatch (residual fully Var-covered)', `got ${monMismatch}`);
else pass('MON nado_phoenix does not flag mismatch (residual covered by Var hedge)');
if (monButton !== '') fail('MON must show no hedge button (residual already covered)', monButton || '(empty)');
else pass('MON shows no hedge button (residual already covered)');

// ---- SKY: hl_nado residual 300k uncovered → both buttons ----
hedges = [{
  id: 'sky-hedge-1', symbol: 'SKY', trackedVenue: 'hyperliquid', status: 'open',
  trackedSize: -601000, variationalSize: 1010000,
  openedAt: now - 2 * 86400000,
}];
const skyMismatch = ctx.perpsPairHasSizeMismatch(skyPair);
const skyWarn = ctx.perpsPairSizeMismatchText(skyPair);
const skyButton = ctx.perpsPartialHedgeButtonHtml(skyPair);
if (skyMismatch !== true) fail('SKY hl_nado must flag size mismatch (300k uncovered)', `got ${skyMismatch}`);
else pass('SKY hl_nado flags size mismatch');
if (!/300,000 HL uncovered vs 301,000 Nado/.test(skyWarn)) fail('SKY mismatch text', skyWarn);
else pass('SKY mismatch text: ' + skyWarn);
if (!skyButton.includes('Hedge partial with Variational') || !skyButton.includes("Don't hedge")) {
  fail('SKY must show both buttons', skyButton || '(empty)');
} else pass('SKY shows "Hedge partial with Variational" + "Don\'t hedge"');

// ---- Don't hedge persists dismissal → button hidden, undo offered ----
ctx.perpsSetHedgeDismissed('SKY', 'hyperliquid', true);
let afterDismiss = ctx.perpsPartialHedgeButtonHtml(skyPair);
if (!afterDismiss.includes('Show hedge option') || afterDismiss.includes('Hedge partial with Variational')) {
  fail('dismissed SKY must hide hedge button and show undo', afterDismiss || '(empty)');
} else pass("Don't hedge persists: button hidden, 'Show hedge option' undo shown");
if (!ctx.perpsIsHedgeDismissed('SKY', 'hyperliquid')) fail('dismissal must persist in localStorage');
else pass('dismissal persisted per SKY|hyperliquid');

// Undo restores
ctx.perpsSetHedgeDismissed('SKY', 'hyperliquid', false);
let afterUndo = ctx.perpsPartialHedgeButtonHtml(skyPair);
if (!afterUndo.includes('Hedge partial with Variational')) fail('undo must restore hedge button', afterUndo || '(empty)');
else pass('undo restores the hedge button');

// ---- Covered residual → "Hedge partial" button must be hidden (no error) ----
{
  // SKY with an EXISTING partial Var hedge that already covers the residual:
  // the button must not be offered (extending it would exceed the full leg).
  hedges = [{
    id: 'sky-hedge-partial', symbol: 'SKY', trackedVenue: 'hyperliquid', status: 'open',
    partialHedge: true, partialSize: 1010000, trackedSize: -1010000, variationalSize: 1010000,
    openedAt: now - 3 * 86400000,
  }];
  const btnCovered = ctx.perpsPartialHedgeButtonHtml(skyPair);
  if (btnCovered.includes('Hedge partial with Variational')) {
    fail('covered SKY residual must NOT offer "Hedge partial with Variational"', btnCovered || '(empty)');
  } else pass('covered SKY residual hides the "Hedge partial with Variational" button');
}

// ---- Var size follows the live exchange leg (user: reduce HL → Var matches) ----
{
  const VH = VariationalHedge;
  // SKY: stored partial 1,010,000 but live HL now 601,000 → Var must be 601,000.
  const skyHedge = { partialHedge: true, partialSize: 1010000, trackedSize: -1010000, variationalSize: 1010000 };
  assert.equal(VH.hedgeIsPartial(skyHedge), true);
  assert.equal(VH.resolveVariationalFundingSize(skyHedge, { size: -601000 }), 601000, 'SKY Var must shrink to live HL 601,000');
  // MON: partial 1,468,270, live Phoenix 1,652,170 → Var stays 1,468,270 (residual model).
  const monHedge = { partialHedge: true, partialSize: 1468270, trackedSize: 1468270, variationalSize: -1468270 };
  assert.equal(VH.resolveVariationalFundingSize(monHedge, { size: 1652170 }), -1468270, 'MON Var stays the residual slice 1,468,270');
  pass('Var size caps at the live exchange leg');
}

// ---- Proration: MON nado_phoenix Phoenix leg must drop to the residual slice ----
hedges = [{
  id: 'mon-hedge-1', symbol: 'MON', trackedVenue: 'phoenix', status: 'open',
  partialHedge: true, partialSize: 1468270, trackedSize: 1468270, variationalSize: -1468270,
  openedAt: now - 86400000,
}];
// Deep-clone the server MON pair (attribution mutates legs).
const monPairClone = JSON.parse(JSON.stringify(monPair));
const monData = { paired: [monPairClone], rateSpread: [], unhedged: [] };
ctx.perpsApplyPartialSlicePnlAttribution(monData, hedges);
const phxLeg = monPairClone.crossLegA.venue === 'phoenix' ? monPairClone.crossLegA : monPairClone.crossLegB;
const nadoLeg = monPairClone.crossLegA.venue === 'nado' ? monPairClone.crossLegA : monPairClone.crossLegB;
if (Math.abs(Math.abs(phxLeg.size) - 183900) > 1) {
  fail('MON Phoenix leg must prorate to 183,900 (full 1,652,170 − 1,468,270 Var slice)', `phoenix=${phxLeg.size}`);
} else pass('MON Phoenix leg prorated to 183,900 residual');
if (Math.abs(Math.abs(nadoLeg.size) - 183900) > 1) {
  fail('MON Nado leg must stay 183,900', `nado=${nadoLeg.size}`);
} else pass('MON Nado leg stays 183,900 (matched)');
if (ctx.perpsPairHasSizeMismatch(monPairClone) !== false) {
  fail('prorated MON pair must not flag mismatch', `got ${ctx.perpsPairHasSizeMismatch(monPairClone)}`);
} else pass('prorated MON pair: no mismatch (183,900 vs 183,900)');

// ---- Step 2b sign: a SHORT tracked leg prorated by a Var slice keeps its sign ----
// nado_phoenix where the Var hedge tracks the SHORT Nado leg (residual 500 of -1000).
{
  const sOut = buildPairedAnalysis({
    hlState: { positions: [] },
    nadoState: { positions: [{ venue: 'nado', symbol: 'XYZ', size: -1000, side: 'short', entryPx: 2.0, markPx: 2.0, notional: 2000, unrealizedPnl: 10, fundingSinceOpen: 0 }] },
    grvtState: { positions: [] }, extendedState: { positions: [] },
    phoenixState: { positions: [{ venue: 'phoenix', symbol: 'XYZ', size: 2000, side: 'long', entryPx: 2.0, markPx: 2.0, notional: 4000, unrealizedPnl: -20, fundingSinceOpen: 0 }] },
    perplState: { positions: [] },
    hlFunding: emptyFunding(), nadoFunding: emptyFunding(), grvtFunding: emptyFunding(), extendedFunding: emptyFunding(), phoenixFunding: emptyFunding(), perplFunding: emptyFunding(),
    hlFills: emptyFills(), nadoMatches: emptyMatches(), grvtMatches: emptyMatches(), extendedFills: emptyFills(), phoenixFills: emptyFills(), perplMatches: emptyMatches(),
    spreadRows: buildRateSpreadRows(['XYZ'], {}, {}, {}, {}, {}, {}, {}),
    days: 30,
  });
  const xyz = sOut.paired.find((p) => p.symbol === 'XYZ');
  if (!xyz) throw new Error('server did not pair XYZ');
  hedges = [{
    id: 'xyz-hedge', symbol: 'XYZ', trackedVenue: 'nado', status: 'open',
    partialHedge: true, partialSize: 500, trackedSize: -500, variationalSize: 500,
    openedAt: now - 86400000,
  }];
  const xyzClone = JSON.parse(JSON.stringify(xyz));
  ctx.perpsApplyPartialSlicePnlAttribution({ paired: [xyzClone], rateSpread: [], unhedged: [] }, hedges);
  const xNado = xyzClone.crossLegA.venue === 'nado' ? xyzClone.crossLegA : xyzClone.crossLegB;
  if (xNado.size !== -500) fail('step 2b must keep SHORT sign on prorated Nado leg', `nado.size=${xNado.size}`);
  else pass('step 2b keeps SHORT sign on prorated Nado leg (-500)');
}

console.log('DONE');
