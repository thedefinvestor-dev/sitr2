// Verify SKY daily funding conservation (hl_nado + hyperliquid_variational).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import os from 'node:os';
import { join } from 'node:path';

const _logLines = [];
const _origLog = console.log;
console.log = (...a) => { const s = a.map(String).join(' '); _logLines.push(s); _origLog(...a); };
process.on('exit', () => { try { writeFileSync(join(os.tmpdir(), 'vsky_utf8.txt'), _logLines.join('\n'), 'utf8'); } catch (_) {} });

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const indexHtml = readFileSync(join(ROOT, 'index.html'), 'utf8');
const VariationalHedge = require('./lib/variational-hedge.js');

function extractBalancedFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  let i = start + name.length + 8;
  let depth = 0;
  for (; i < source.length; i++) {
    const c = source[i];
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) { i++; break; } }
  }
  while (i < source.length && source[i] !== '{') i++;
  let brace = 0, started = false;
  for (let j = i; j < source.length; j++) {
    if (source[j] === '{') { brace++; started = true; }
    else if (source[j] === '}') { brace--; if (started && brace === 0) return source.slice(start, j + 1); }
  }
  throw new Error(`unclosed function ${name}`);
}

const FUNCS = [
  'perpsFundingPaymentsForVenue', 'perpsFillItemsForVenue', 'perpsSymbolBase',
  'perpsFundingDayKeyForMs', 'perpsCrossPartnerVenue', 'perpsSplitTrackedFundingByMatchedSize',
  'perpsRebuildCrossPairSeriesWithMatchedFunding', 'perpsBuildVariationalDailySeries',
  'perpsApplyPartialSlicePnlAttribution', 'perpsCollectVariationalFundingEvents',
  'perpsEnsureDailyFundingBase', 'perpsMergeVariationalIntoDailyFundingSeries',
  'perpsRecomputeDailySeriesCumulative',
];

const tmp = os.tmpdir();
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const payload = readJson(join(tmp, 'td1_perps.json'));
const aux = readJson(join(tmp, 'td1_aux.json'));
function pass(name) { console.log('PASS: ' + name); }
function fail(name, msg) { console.log('FAIL: ' + name + ' — ' + msg); process.exitCode = 1; }

const store = {};
const bucharestFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' });
const ctx = {
  Date, Number, String, Math, Boolean, Array, Object, JSON, Infinity, NaN,
  window: { VariationalHedge },
  _perpsBucharestDayFmt: { format: (d) => bucharestFmt.format(d) },
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
  perpsLoadVariationalHedges: () => VariationalHedge.dedupeActiveVariationalHedges(aux.perpsVariationalHedges || []),
  perpsLoadVariationalSettlementsRaw: () => ({}),
  perpsLoadVariationalRateSamplesRaw: () => ({}),
  perpsVariationalBySymbolFromSpread: () => ({}),
  perpsVenueShort: (v) => v, perpsFmtSize: (n) => String(n), perpsFmtUsd: (n) => String(n), dashEsc: (v) => String(v ?? ''),
};
vm.createContext(ctx);
vm.runInNewContext(`"use strict";
${FUNCS.map((f) => extractBalancedFunction(indexHtml, f)).join('\n\n')}
`, ctx);

const hedges = aux.perpsVariationalHedges || [];
const data = {
  ...payload,
  paired: payload.paired.map((p) => ({ ...p, crossLegA: p.crossLegA ? { ...p.crossLegA } : undefined, crossLegB: p.crossLegB ? { ...p.crossLegB } : undefined, hl: p.hl ? { ...p.hl } : undefined, nado: p.nado ? { ...p.nado } : undefined })),
  unhedged: (payload.unhedged || []).map((u) => ({ ...u })),
  closedPairs: [],
};
const result = VariationalHedge.applyVariationalHedges(data, hedges, payload.variationalListings || {});
data.paired = result.paired;
data.unhedged = result.unhedged;
ctx.perpsApplyPartialSlicePnlAttribution(data, result.hedges || hedges);
ctx.perpsApplyPartialSlicePnlAttribution(data, result.hedges || hedges);

const isSKY = (s) => String(s || '').trim().toUpperCase().replace(/-PERP$/i, '') === 'SKY';
const skyPairs = data.paired.filter(p => isSKY(p.symbol));
console.log('SKY pairs: ' + skyPairs.map(p => p.pairType).join(', '));

// Sum SKY cards' hyperliquid+nado per day vs raw SKY hyperliquid+nado
const skyByDay = {};
for (const p of skyPairs) {
  for (const row of p.dailyPerformanceSeries || []) {
    if (!skyByDay[row.day]) skyByDay[row.day] = { hl: 0, nado: 0 };
    skyByDay[row.day].hl += row.byVenue?.hyperliquid || 0;
    skyByDay[row.day].nado += row.byVenue?.nado || 0;
  }
}
const rawByDay = {};
const addRaw = (arr, venue) => {
  for (const p of arr) {
    if (!isSKY(p.symbol)) continue;
    const day = ctx.perpsFundingDayKeyForMs(p.time);
    if (!day) continue;
    if (!rawByDay[day]) rawByDay[day] = { hl: 0, nado: 0 };
    rawByDay[day][venue] += p.usdc || 0;
  }
};
addRaw(data.hyperliquid?.funding?.payments || [], 'hl');
addRaw(data.nado?.funding?.payments || [], 'nado');

let ok = true;
const allDays = new Set([...Object.keys(skyByDay), ...Object.keys(rawByDay)]);
for (const day of [...allDays].sort()) {
  const cardsHlNa = (skyByDay[day]?.hl || 0) + (skyByDay[day]?.nado || 0);
  const rawHlNa = (rawByDay[day]?.hl || 0) + (rawByDay[day]?.nado || 0);
  if (Math.abs(cardsHlNa - rawHlNa) > 0.02) { ok = false; fail(`SKY day ${day}`, `cards hl+nado=${cardsHlNa.toFixed(4)} raw=${rawHlNa.toFixed(4)}`); }
}
if (ok) pass('SKY per-day: cards (hyperliquid+nado) == raw hyperliquid+nado, split conserves total');

console.log('DONE');
