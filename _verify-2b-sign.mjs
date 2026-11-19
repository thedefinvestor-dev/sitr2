// Reproduce: does step 2b drop the sign when the Var-tracked leg is SHORT?
// Scenario: Nado SHORT 1000 + Phoenix LONG 2000 (nado_phoenix pair), Var LONG 500 tracks Nado.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const _logLines = [];
const _origLog = console.log;
console.log = (...a) => { const s = a.map(String).join(' '); _logLines.push(s); _origLog(...a); };
process.on('exit', () => { try { writeFileSync(join(os.tmpdir(), 'vhb_utf8.txt'), _logLines.join('\n'), 'utf8'); } catch (_) {} });

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '.');
const indexHtml = readFileSync(join(ROOT, 'index.html'), 'utf8');
const { buildPairedAnalysis, buildRateSpreadRows } = require('./lib/perps.js');
const VariationalHedge = require('./lib/variational-hedge.js');

function extractBalancedFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  let brace = 0, started = false;
  for (let i = start; i < source.length; i++) {
    if (source[i] === '{') { brace++; started = true; }
    else if (source[i] === '}') { brace--; if (started && brace === 0) return source.slice(start, i + 1); }
  }
  throw new Error(`unclosed function ${name}`);
}

const FUNCS = ['perpsApplyPartialSlicePnlAttribution'];
const ctx = {
  Date, Number, String, Math, Boolean, Array, Object, JSON, Infinity, NaN,
  window: { VariationalHedge },
  perpsLoadVariationalHedges: () => hedges,
  perpsSplitTrackedFundingByMatchedSize: () => ({ slice: [], matched: [] }),
  perpsBuildVariationalDailySeries: () => [],
  perpsRebuildCrossPairSeriesWithMatchedFunding: () => [],
};
let hedges = [];
vm.createContext(ctx);
vm.runInNewContext(`"use strict";
${FUNCS.map((f) => extractBalancedFunction(indexHtml, f)).join('\n\n')}
`, ctx);

function emptyFunding() { return { payments: [], totalFunding: 0 }; }
function emptyFills() { return { fills: [], totalFees: 0, totalRealized: 0 }; }
function emptyMatches() { return { matches: [], totalFees: 0, totalRealized: 0 }; }
const now = Date.now();

// Scenario: Nado SHORT 1000 x Phoenix LONG 2000; Var LONG 500 tracks Nado (short side).
const serverOut = buildPairedAnalysis({
  hlState: { positions: [] },
  nadoState: { positions: [{ venue: 'nado', symbol: 'XYZ', size: -1000, side: 'short', entryPx: 2.0, markPx: 2.0, notional: 2000, unrealizedPnl: 10, fundingSinceOpen: 0 }] },
  grvtState: { positions: [] },
  extendedState: { positions: [] },
  phoenixState: { positions: [{ venue: 'phoenix', symbol: 'XYZ', size: 2000, side: 'long', entryPx: 2.0, markPx: 2.0, notional: 4000, unrealizedPnl: -20, fundingSinceOpen: 0 }] },
  perplState: { positions: [] },
  hlFunding: emptyFunding(), nadoFunding: emptyFunding(), grvtFunding: emptyFunding(), extendedFunding: emptyFunding(), phoenixFunding: emptyFunding(), perplFunding: emptyFunding(),
  hlFills: emptyFills(), nadoMatches: emptyMatches(), grvtMatches: emptyMatches(), extendedFills: emptyFills(), phoenixFills: emptyFills(), perplMatches: emptyMatches(),
  spreadRows: buildRateSpreadRows(['XYZ'], {}, {}, {}, {}, {}, {}, {}),
  days: 30,
});
const pair = serverOut.paired.find((p) => p.symbol === 'XYZ');
console.log('server pair:', pair.pairType, 'nadoSize=', pair.nadoSize, 'phx=', (pair.crossLegA.venue==='phoenix'?pair.crossLegA:pair.crossLegB).size);

hedges = [{
  id: 'h1', symbol: 'XYZ', trackedVenue: 'nado', status: 'open',
  partialHedge: true, partialSize: 500, trackedSize: -500, variationalSize: 500,
  openedAt: now - 86400000,
}];
const clone = JSON.parse(JSON.stringify(pair));
const data = { paired: [clone], rateSpread: [], unhedged: [] };
ctx.perpsApplyPartialSlicePnlAttribution(data, hedges);
const nadoLeg = clone.crossLegA.venue === 'nado' ? clone.crossLegA : clone.crossLegB;
const phxLeg = clone.crossLegA.venue === 'phoenix' ? clone.crossLegA : clone.crossLegB;
console.log('AFTER: nado.size =', nadoLeg.size, '(expect -500 — Nado is SHORT)', 'phoenix.size =', phxLeg.size, '(expect 2000)');
console.log(nadoLeg.size < 0 ? 'SIGN-OK' : 'SIGN-DROPPED-BUG');

// Scenario 2: HL SHORT 3000 + Phoenix LONG 5000; Var LONG 1000 tracks HL (short side).
const s2 = buildPairedAnalysis({
  hlState: { positions: [{ venue: 'hyperliquid', symbol: 'ABC', size: -3000, side: 'short', entryPx: 5.0, markPx: 5.0, notional: 15000, unrealizedPnl: 30, cumFundingSinceOpen: 0 }] },
  nadoState: { positions: [] }, grvtState: { positions: [] }, extendedState: { positions: [] },
  phoenixState: { positions: [{ venue: 'phoenix', symbol: 'ABC', size: 5000, side: 'long', entryPx: 5.0, markPx: 5.0, notional: 25000, unrealizedPnl: -50, fundingSinceOpen: 0 }] },
  perplState: { positions: [] },
  hlFunding: emptyFunding(), nadoFunding: emptyFunding(), grvtFunding: emptyFunding(), extendedFunding: emptyFunding(), phoenixFunding: emptyFunding(), perplFunding: emptyFunding(),
  hlFills: emptyFills(), nadoMatches: emptyMatches(), grvtMatches: emptyMatches(), extendedFills: emptyFills(), phoenixFills: emptyFills(), perplMatches: emptyMatches(),
  spreadRows: buildRateSpreadRows(['ABC'], {}, {}, {}, {}, {}, {}, {}),
  days: 30,
});
const p2 = s2.paired.find((p) => p.symbol === 'ABC');
console.log('server pair2:', p2.pairType, 'hlSize=', p2.hlSize, 'phx=', (p2.crossLegA.venue==='phoenix'?p2.crossLegA:p2.crossLegB).size);
hedges = [{
  id: 'h2', symbol: 'ABC', trackedVenue: 'hyperliquid', status: 'open',
  partialHedge: true, partialSize: 1000, trackedSize: -1000, variationalSize: 1000,
  openedAt: now - 86400000,
}];
const c2 = JSON.parse(JSON.stringify(p2));
ctx.perpsApplyPartialSlicePnlAttribution({ paired: [c2], rateSpread: [], unhedged: [] }, hedges);
const hlLeg = c2.crossLegA.venue === 'hyperliquid' ? c2.crossLegA : c2.crossLegB;
const phx2 = c2.crossLegA.venue === 'phoenix' ? c2.crossLegA : c2.crossLegB;
console.log('AFTER2: hl.size =', hlLeg.size, '(expect -2000 — HL is SHORT)', 'phoenix.size =', phx2.size, '(expect 5000)');
console.log(hlLeg.size < 0 ? 'SIGN-OK' : 'SIGN-DROPPED-BUG');

// Scenario 3: hl_nado where Var tracks the SHORT Nado leg. HL LONG 3000 + Nado SHORT 5000;
// Var LONG 2000 tracks Nado. Nado residual = 3000, must stay NEGATIVE (short).
const s3 = buildPairedAnalysis({
  hlState: { positions: [{ venue: 'hyperliquid', symbol: 'QRS', size: 3000, side: 'long', entryPx: 4.0, markPx: 4.0, notional: 12000, unrealizedPnl: 30, cumFundingSinceOpen: 0 }] },
  nadoState: { positions: [{ venue: 'nado', symbol: 'QRS', size: -5000, side: 'short', entryPx: 4.0, markPx: 4.0, notional: 20000, unrealizedPnl: -50, fundingSinceOpen: 0 }] },
  grvtState: { positions: [] }, extendedState: { positions: [] },
  phoenixState: { positions: [] }, perplState: { positions: [] },
  hlFunding: emptyFunding(), nadoFunding: emptyFunding(), grvtFunding: emptyFunding(), extendedFunding: emptyFunding(), phoenixFunding: emptyFunding(), perplFunding: emptyFunding(),
  hlFills: emptyFills(), nadoMatches: emptyMatches(), grvtMatches: emptyMatches(), extendedFills: emptyFills(), phoenixFills: emptyFills(), perplMatches: emptyMatches(),
  spreadRows: buildRateSpreadRows(['QRS'], {}, {}, {}, {}, {}, {}, {}),
  days: 30,
});
const p3 = s3.paired.find((p) => p.symbol === 'QRS');
console.log('server pair3:', p3.pairType, 'hlSize=', p3.hlSize, 'nadoSize=', p3.nadoSize);
hedges = [{
  id: 'h3', symbol: 'QRS', trackedVenue: 'nado', status: 'open',
  partialHedge: true, partialSize: 2000, trackedSize: -2000, variationalSize: 2000,
  openedAt: now - 86400000,
}];
const c3 = JSON.parse(JSON.stringify(p3));
ctx.perpsApplyPartialSlicePnlAttribution({ paired: [c3], rateSpread: [], unhedged: [] }, hedges);
console.log('AFTER3: nadoSize =', c3.nadoSize, '(expect -3000 — Nado is SHORT)');
console.log(c3.nadoSize < 0 ? 'SIGN-OK' : 'SIGN-DROPPED-BUG');
console.log('DONE');
