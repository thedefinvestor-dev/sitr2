import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { phoenixTpslFromPositionRow } = require('./lib/phoenix-perps.js');
const out = [];
// VVV: market tickSize 10 but real divisor 1000 → SL $23, TP $10.89 (not $2300/$1089)
const tpsl = phoenixTpslFromPositionRow({
  entryPriceTicks: '14631', entryPriceUsd: '14.631',
  takeProfitTriggers: [{ status: 'active', trigger: { triggerPriceTicks: '10890' } }],
  stopLossTriggers: [{ status: 'active', trigger: { triggerPriceTicks: '23000' } }],
}, 10);
out.push(`VVV sl=${tpsl.slPx} tp=${tpsl.tpPx} (expect ~23 / ~10.89)`);
// MON: tickSize 1 but divisor 1,000,000 → TP $0.049 (not 49000)
const mon = phoenixTpslFromPositionRow({
  entryPriceTicks: '28404', entryPriceUsd: '0.028404',
  takeProfitTriggers: [{ status: 'active', trigger: { triggerPriceTicks: '49000' } }],
  stopLossTriggers: [],
}, 1);
out.push(`MON tp=${mon.tpPx} (expect ~0.049)`);
// SOL sanity: tickSize 100 matches divisor 100 → $160 (unchanged)
const sol = phoenixTpslFromPositionRow({
  entryPriceTicks: '15000', entryPriceUsd: '150',
  takeProfitTriggers: [{ status: 'active', trigger: { triggerPriceTicks: '16000' } }],
  stopLossTriggers: [],
}, 100);
out.push(`SOL tp=${sol.tpPx} (expect 160)`);
// Old test fixture (tickSize 100 = divisor): tp 80, sl 60
const fixture = phoenixTpslFromPositionRow({
  entryPriceTicks: '7000', entryPriceUsd: '70',
  takeProfitTriggers: [{ status: 'active', trigger: { triggerPriceTicks: '8000' } }],
  stopLossTriggers: [{ status: 'active', trigger: { triggerPriceTicks: '6000' } }],
}, 100);
out.push(`fixture tp=${fixture.tpPx} sl=${fixture.slPx} (expect 80 / 60)`);
writeFileSync(join(tmpdir(), 'phx_check.txt'), out.join('\n'), 'utf8');
