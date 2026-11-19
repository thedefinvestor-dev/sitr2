import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('./lib/lighter-perps.js');
const out = [];
// Real cumulative from state
const state = await L.fetchLighterState('0x523c4fD04438aAB5e96CADCcDC92c855390Fb459');
for (const p of state.positions) {
  out.push(`REAL: ${p.symbol} size=${p.size} fundingSinceOpen=${p.fundingSinceOpen}`);
}
// Estimated payments (fixed)
const est = await L.fetchLighterFundingEstimated('0x523c4fD04438aAB5e96CADCcDC92c855390Fb459', 30);
out.push('estimated payments=' + est.payments.length + ' total=' + (est.totalFunding?.toFixed(2)));
for (const p of est.payments.slice(0, 3)) out.push('  ' + JSON.stringify({ t: new Date(p.time).toISOString().slice(5, 16), usdc: p.usdc.toFixed(4), rate: p.fundingRate }));
// Recent 24h estimate vs any real anchor: position opened when? total -2.29.
// If position opened ~2 days ago, estimate since then should be ~-2.29
const opened = Date.now() - 2.2 * 86400000;
const since = est.payments.filter(p => p.time >= opened).reduce((s, p) => s + p.usdc, 0);
out.push('estimate since ~2.2d ago (position age): ' + since.toFixed(2) + ' (real total -2.29)');
writeFileSync('D:/sitr2/_unit_probe2.txt', out.join('\n'), 'utf8');
console.log('wrote');
