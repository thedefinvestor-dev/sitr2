// Verify Lighter venue integration: state → buildPairedAnalysis → rate spread.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { buildPairedAnalysis, buildRateSpreadRows } = require('./lib/perps.js');
const L = require('./lib/lighter-perps.js');

const out = [];
function pass(name) { out.push('PASS: ' + name); }
function fail(name, msg) { out.push('FAIL: ' + name + ' — ' + msg); process.exitCode = 1; }

function emptyFunding() { return { payments: [], totalFunding: 0 }; }
function emptyFills() { return { fills: [], totalFees: 0, totalRealized: 0 }; }
function emptyMatches() { return { matches: [], totalFees: 0, totalRealized: 0 }; }

// Synthetic: HL short 500 VVV vs Lighter long 500 VVV → hl_lighter pair.
const serverOut = buildPairedAnalysis({
  hlState: { positions: [{ venue: 'hyperliquid', symbol: 'VVV', size: -500, side: 'short', entryPx: 15, markPx: 16, notional: 8000, unrealizedPnl: -500, cumFundingSinceOpen: 0 }] },
  nadoState: { positions: [] },
  grvtState: { positions: [] },
  extendedState: { positions: [] },
  phoenixState: { positions: [] },
  perplState: { positions: [] },
  lighterState: { positions: [{ venue: 'lighter', symbol: 'VVV', size: 500, side: 'long', entryPx: 15.1, markPx: 16, notional: 8000, unrealizedPnl: 450, fundingSinceOpen: -12.5, liquidationPx: 8 }] },
  hlFunding: emptyFunding(), nadoFunding: emptyFunding(), grvtFunding: emptyFunding(),
  extendedFunding: emptyFunding(), phoenixFunding: emptyFunding(), perplFunding: emptyFunding(), lighterFunding: emptyFunding(),
  hlFills: emptyFills(), nadoMatches: emptyMatches(), grvtFills: emptyFills(),
  extendedFills: emptyFills(), phoenixFills: emptyFills(), perplFills: emptyFills(),
  spreadRows: buildRateSpreadRows(['VVV'], {
    VVV: { symbol: 'VVV', fundingRateHourly: 0.0000125, fundingRate8h: 0.0001, markPx: 16 },
  }, {}, {}, {}, {}, {}, {}, {
    VVV: { symbol: 'VVV', fundingRateHourly: 0.000456, fundingRate8h: 0.003648 },
  }),
  days: 30,
});
const pair = serverOut.paired.find(p => p.symbol === 'VVV');
if (!pair) fail('hl_lighter pairing', 'no VVV pair; unhedged=' + JSON.stringify(serverOut.unhedged));
else if (pair.pairType === 'hl_lighter') {
  pass('hl_lighter pair created (HL short 500 × Lighter long 500)');
  if (pair.crossLegA?.venue === 'lighter' || pair.crossLegB?.venue === 'lighter') pass('Lighter leg present in cross pair');
  else fail('Lighter leg', JSON.stringify({ A: pair.crossLegA, B: pair.crossLegB }));
} else fail('pairType', pair.pairType);
if (serverOut.unhedged.length === 0) pass('no unhedged legs');
else fail('unhedged', JSON.stringify(serverOut.unhedged));

// Unhedged path: Lighter-only position → unhedged with lighter venue.
const solo = buildPairedAnalysis({
  hlState: { positions: [] },
  nadoState: { positions: [] },
  grvtState: { positions: [] },
  extendedState: { positions: [] },
  phoenixState: { positions: [] },
  perplState: { positions: [] },
  lighterState: { positions: [{ venue: 'lighter', symbol: 'BTC', size: 1, side: 'long', entryPx: 60000, markPx: 61000, notional: 61000, unrealizedPnl: 1000, fundingSinceOpen: 0 }] },
  hlFunding: emptyFunding(), nadoFunding: emptyFunding(), grvtFunding: emptyFunding(),
  extendedFunding: emptyFunding(), phoenixFunding: emptyFunding(), perplFunding: emptyFunding(), lighterFunding: emptyFunding(),
  hlFills: emptyFills(), nadoMatches: emptyMatches(), grvtFills: emptyFills(),
  extendedFills: emptyFills(), phoenixFills: emptyFills(), perplFills: emptyFills(),
  spreadRows: buildRateSpreadRows(['BTC'], {}, {}, {}, {}, {}, {}, {}, {
    BTC: { symbol: 'BTC', fundingRateHourly: 0.000096, fundingRate8h: 0.000768 },
  }),
  days: 30,
});
const unh = solo.unhedged.find(u => u.venue === 'lighter');
if (unh) pass('Lighter-only position lands in unhedged with venue=lighter');
else fail('unhedged lighter', JSON.stringify(solo.unhedged));

// Live API smoke (state + rates)
try {
  const state = await L.fetchLighterState('0x523c4fD04438aAB5e96CADCcDC92c855390Fb459');
  if (state.error) out.push('WARN live state error: ' + state.error);
  else {
    pass(`live Lighter state: accountValue=$${Math.round(state.accountValue)} positions=${state.positions.length}`);
  }
  const rates = await L.fetchLighterRates(['VVV']);
  if (rates.length && rates[0].fundingRateHourly != null) pass('live Lighter rates: VVV hourly=' + rates[0].fundingRateHourly);
  else out.push('WARN no live VVV rate');
} catch (e) {
  out.push('WARN live smoke failed: ' + e.message);
}

writeFileSync('D:/sitr2/_lighter_verify.txt', out.join('\n'), 'utf8');
console.log('wrote');
