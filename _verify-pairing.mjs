import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const {
  buildPairedAnalysis,
  buildRateSpreadRows,
} = require('./lib/perps.js');

const now = Date.now();
const hlState = {
  positions: [{ venue: 'hyperliquid', symbol: 'SKY', size: -601000, side: 'short', entryPx: 1, markPx: 1, notional: 601000, unrealizedPnl: 0, cumFundingSinceOpen: 0 }],
};
const nadoState = {
  positions: [
    { venue: 'nado', symbol: 'SKY', size: 301000, side: 'long', entryPx: 1, markPx: 1, notional: 301000, unrealizedPnl: 0, fundingSinceOpen: 0 },
    { venue: 'nado', symbol: 'MON', size: -183900, side: 'short', entryPx: 1, markPx: 1, notional: 183900, unrealizedPnl: 0, fundingSinceOpen: 0 },
  ],
};
const phoenixState = {
  positions: [{ venue: 'phoenix', symbol: 'MON', size: 1652170, side: 'long', entryPx: 1, markPx: 1, notional: 1652170, unrealizedPnl: 0, fundingSinceOpen: 0 }],
};
const hlFunding = { payments: [], totalFunding: 0 };
const nadoFunding = { payments: [], totalFunding: 0 };
const phoenixFunding = { payments: [], totalFunding: 0 };
const hlFills = { fills: [], totalFees: 0, totalRealized: 0 };
const nadoMatches = { matches: [], totalFees: 0, totalRealized: 0 };
const phoenixFills = { fills: [], totalFees: 0, totalRealized: 0 };
const spreadRows = buildRateSpreadRows(
  ['SKY', 'MON'],
  {}, {}, {}, {}, {}, {}, {},
);
const out = buildPairedAnalysis({
  hlState, nadoState, phoenixState,
  hlFunding, nadoFunding, phoenixFunding,
  hlFills, nadoMatches, phoenixFills,
  spreadRows, days: 30,
});
console.log('=== paired ===');
for (const p of out.paired) {
  const a = p.crossLegA ? `${p.crossLegA.venue}:${p.crossLegA.size}` : null;
  const b = p.crossLegB ? `${p.crossLegB.venue}:${p.crossLegB.size}` : null;
  console.log(`${p.symbol} ${p.pairType} mismatch=${p.sizeMismatchPct.toFixed(2)}% alerts=${(p.alerts||[]).join(',')} | ${a} vs ${b} | hl=${p.hlSize} nado=${p.nadoSize}`);
}
console.log('=== unhedged ===');
for (const u of out.unhedged) console.log(`${u.symbol} ${u.venue} size=${u.size} side=${u.side}`);
