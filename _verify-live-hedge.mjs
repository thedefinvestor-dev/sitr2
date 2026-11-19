// Reproduce the LIVE MON/SKY hedge rendering with real production data.
// Reads: $TEMP/td1_perps.json (server payload) + $TEMP/td1_aux.json (hedges).
// Runs: node _verify-live-hedge.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import os from 'node:os';
import { join } from 'node:path';

const _logLines = [];
const _origLog = console.log;
console.log = (...a) => { const s = a.map(String).join(' '); _logLines.push(s); _origLog(...a); };

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const indexHtml = readFileSync(join(ROOT, 'index.html'), 'utf8');
const VariationalHedge = require('./lib/variational-hedge.js');
const tmp = os.tmpdir();
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const payload = readJson(join(tmp, 'td1_perps.json'));
const aux = readJson(join(tmp, 'td1_aux.json'));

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
  'perpsResolveVariationalHedge',
  'perpsPairHasSizeMismatch',
  'perpsPairSizeMismatchText',
  'perpsHedgeDismissalKey',
  'perpsLoadHedgeDismissals',
  'perpsIsHedgeDismissed',
  'perpsPartialHedgeButtonHtml',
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
  perpsLoadVariationalHedges: () => VariationalHedge.dedupeActiveVariationalHedges(aux.perpsVariationalHedges || []),
  perpsVenueShort: (v) => ({ hyperliquid: 'Hyperliquid', nado: 'Nado', grvt: 'GRVT', extended: 'Extended', phoenix: 'Phoenix', variational: 'Variational' }[v] || v),
  perpsFmtSize: (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }),
  perpsFmtUsd: (n) => `$${Number(n).toFixed(2)}`,
  dashEsc: (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])),
  perpsSplitTrackedFundingByMatchedSize: () => ({ slice: [], matched: [] }),
  perpsBuildVariationalDailySeries: () => [],
  perpsRebuildCrossPairSeriesWithMatchedFunding: () => [],
};
vm.createContext(ctx);
vm.runInNewContext(`"use strict";
${FUNCS.map((f) => extractBalancedFunction(indexHtml, f)).join('\n\n')}
`, ctx);

const hedges = aux.perpsVariationalHedges || [];
const variationalBySymbol = {
  ...(payload.variationalListings || {}),
};
const data = {
  ...payload,
  paired: payload.paired.map((p) => ({ ...p, crossLegA: p.crossLegA ? { ...p.crossLegA } : undefined, crossLegB: p.crossLegB ? { ...p.crossLegB } : undefined, hl: p.hl ? { ...p.hl } : undefined, nado: p.nado ? { ...p.nado } : undefined })),
  unhedged: (payload.unhedged || []).map((u) => ({ ...u })),
  closedPairs: [],
};
data._variationalSettlementsByHedge = {};

const result = VariationalHedge.applyVariationalHedges(data, hedges, variationalBySymbol);

console.log('DEBUG result.hedges MON entries:');
for (const h of result.hedges || []) {
  if (h.symbol !== 'MON') continue;
  console.log(`  id=${h.id} status=${h.status} trackedVenue=${h.trackedVenue} partial=${h.partialHedge} partialSize=${h.partialSize} trackedSize=${h.trackedSize} superseded=${h.supersededByLiveCross}`);
}
const debugSlices = new Map();
for (const h of result.hedges || []) {
  if (h?.status === 'closed' || !VariationalHedge.hedgeIsPartial?.(h)) continue;
  const sym = VariationalHedge.toBaseSymbol(h.symbol);
  const venue = VariationalHedge.normalizeTrackedVenue(h.trackedVenue);
  const key = `${sym}|${venue}`;
  const slice = Math.abs(Number(h.partialSize || 0)) || Math.abs(Number(h.trackedSize || 0));
  debugSlices.set(key, (debugSlices.get(key) || 0) + slice);
}
console.log('DEBUG attribution partial slices:', [...debugSlices.entries()].map(([k, v]) => `${k}=${v}`).join(' '));

// ---- debug: deduped hedges + attribution slice ----
const debugHedges = VariationalHedge.dedupeActiveVariationalHedges(hedges || []);
for (const h of debugHedges) {
  if (h.symbol !== 'MON' && h.symbol !== 'SKY') continue;
  if (h.status === 'closed' || !VariationalHedge.hedgeIsPartial(h)) continue;
  const slice = Math.abs(Number(h.partialSize || 0)) || Math.abs(Number(h.trackedSize || 0));
  console.log(`DEBUG deduped partial ${h.symbol} ${h.trackedVenue} partialSize=${h.partialSize} trackedSize=${h.trackedSize} slice=${slice} openedAt=${h.openedAt}`);
}
const monPhxPair = data.paired.find((p) => p.symbol === 'MON' && p.pairType === 'nado_phoenix');
if (monPhxPair) {
  console.log(`DEBUG MON nado_phoenix BEFORE attribution: phoenix size=${monPhxPair.crossLegB ? monPhxPair.crossLegB.size : 'n/a'} nado size=${monPhxPair.crossLegA ? monPhxPair.crossLegA.size : 'n/a'}`);
}

data.paired = result.paired;
data.unhedged = result.unhedged;
ctx.perpsApplyPartialSlicePnlAttribution(data, result.hedges || hedges);
ctx.perpsApplyPartialSlicePnlAttribution(data, result.hedges || hedges);

function legStr(p, side) {
  const leg = side === 'A' ? p.crossLegA : p.crossLegB;
  return leg ? `${leg.venue}:${leg.size}` : `${side === 'A' ? 'hl' : 'nado'}:${side === 'A' ? p.hlSize : p.nadoSize}`;
}

console.log('=== MON/SKY paired after client pipeline ===');
for (const p of data.paired) {
  if (p.symbol !== 'MON' && p.symbol !== 'SKY') continue;
  const mismatch = ctx.perpsPairHasSizeMismatch(p);
  const text = mismatch ? ctx.perpsPairSizeMismatchText(p) : '(no mismatch)';
  const button = ctx.perpsPartialHedgeButtonHtml(p);
  const hasButton = button.includes('Hedge partial with Variational');
  const hasDismiss = button.includes("Don't hedge");
  console.log(`${p.symbol} ${p.pairType} | A=${legStr(p, 'A')} B=${legStr(p, 'B')} | mismatch=${mismatch} | ${text} | partialBtn=${hasButton} dontHedge=${hasDismiss}`);
}
console.log('=== MON/SKY unhedged ===');
for (const u of data.unhedged) {
  if (u.symbol !== 'MON' && u.symbol !== 'SKY') continue;
  console.log(`${u.symbol} ${u.venue} size=${u.size} side=${u.side}`);
}

console.log('DEBUG result.paired after applyVariationalHedges:');
for (const p of result.paired) {
  if (p.symbol !== 'SKY' && p.symbol !== 'MON') continue;
  const a = p.crossLegA ? `${p.crossLegA.venue}:${p.crossLegA.size}` : '';
  const b = p.crossLegB ? `${p.crossLegB.venue}:${p.crossLegB.size}` : `hl:${p.hlSize} nado:${p.nadoSize}`;
  console.log(`  ${p.symbol} ${p.pairType} | ${a} vs ${b} | hedgeId=${p.variationalHedgeId || ''}`);
}

writeFileSync(join(os.tmpdir(), 'vh_utf8.txt'), _logLines.join('\n'), 'utf8');
