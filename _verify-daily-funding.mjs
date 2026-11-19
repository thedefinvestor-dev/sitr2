// Verify daily funding collected is correct for 3-venue MON:
//  1. Sum of MON per-pair daily series (nado_phoenix + phoenix_variational) per
//     day == raw Phoenix + Nado daily funding (+ Var) — no double count, no miss.
//  2. Global dailyFundingSeries venue totals == raw venue payments in window.
// Runs the REAL index.html pipeline (attribution + enrich + variational merge).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import os from 'node:os';
import { join } from 'node:path';

const _logLines = [];
const _origLog = console.log;
console.log = (...a) => { const s = a.map(String).join(' '); _logLines.push(s); _origLog(...a); };
process.on('exit', () => { try { writeFileSync(join(os.tmpdir(), 'vfd_utf8.txt'), _logLines.join('\n'), 'utf8'); } catch (_) {} });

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
  'perpsFundingPaymentsForVenue',
  'perpsFillItemsForVenue',
  'perpsSymbolBase',
  'perpsFundingDayKeyForMs',
  'perpsCrossPartnerVenue',
  'perpsSplitTrackedFundingByMatchedSize',
  'perpsRebuildCrossPairSeriesWithMatchedFunding',
  'perpsBuildVariationalDailySeries',
  'perpsApplyPartialSlicePnlAttribution',
  'perpsCollectVariationalFundingEvents',
  'perpsEnsureDailyFundingBase',
  'perpsMergeVariationalIntoDailyFundingSeries',
  'perpsRecomputeDailySeriesCumulative',
];

const tmp = os.tmpdir();
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const payload = readJson(join(tmp, 'td1_perps.json'));
const aux = readJson(join(tmp, 'td1_aux.json'));

function pass(name) { console.log('PASS: ' + name); }
function fail(name, msg) { console.log('FAIL: ' + name + ' — ' + msg); process.exitCode = 1; }

const store = {};
const bucharestFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit',
});
const ctx = {
  Date, Number, String, Math, Boolean, Array, Object, JSON, Infinity, NaN,
  window: { VariationalHedge },
  _perpsBucharestDayFmt: { format: (d) => bucharestFmt.format(d) },
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
  perpsLoadVariationalHedges: () => VariationalHedge.dedupeActiveVariationalHedges(aux.perpsVariationalHedges || []),
  perpsLoadVariationalSettlementsRaw: () => ({}),
  perpsLoadVariationalRateSamplesRaw: () => ({}),
  perpsVariationalBySymbolFromSpread: () => ({}),
  perpsVenueShort: (v) => v,
  perpsFmtSize: (n) => String(n),
  perpsFmtUsd: (n) => String(n),
  dashEsc: (v) => String(v ?? ''),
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

// ---- Global daily chart: is it double-counted by the per-card split? ----
// The chart is built server-side from RAW venue payments (full amounts, once
// per venue). The per-card split only rewrites pair.dailyPerformanceSeries,
// never data.dailyFundingSeries. So chart should still equal raw venue sums.
{
  const series = data.dailyFundingSeries || [];
  const chartByVenue = {};
  for (const r of series) for (const [v, usdc] of Object.entries(r.byVenue || {})) chartByVenue[v] = (chartByVenue[v] || 0) + usdc;
  // Raw payments within the series' day window.
  const daySet = new Set(series.map(r => r.day));
  const payInWindow = (v) => (data[v]?.funding?.payments || [])
    .filter(p => daySet.has(ctx.perpsFundingDayKeyForMs(p.time)))
    .reduce((s, p) => s + (p.usdc || 0), 0);
  let allOk = true;
  for (const v of ['hyperliquid', 'nado', 'grvt', 'extended', 'phoenix', 'perpl']) {
    const chartVal = chartByVenue[v] || 0;
    const rawVal = payInWindow(v);
    // The global chart is built server-side from the FULL payment list (all
    // symbols incl. now-closed), while the slimmed payload carries only
    // active-symbol payments — so chart >= payload-in-window is the invariant
    // (any remainder is funding from closed positions, correctly still shown).
    const diff = rawVal - chartVal;
    if (diff > 0.01) { allOk = false; fail(`global chart venue ${v}`, `chart=${chartVal.toFixed(4)} raw(active, in-window)=${rawVal.toFixed(4)}`); }
  }
  if (allOk) pass('global daily chart includes all active-venue payments (no miss; closed-symbol remainder expected)');
}

// ---- MON per-day: sum across both cards must equal raw Phoenix+Nado+Var ----
const isMON = (s) => String(s || '').toUpperCase().includes('MON');
const monPairs = data.paired.filter(p => isMON(p.symbol));
console.log('MON pairs: ' + monPairs.map(p => p.pairType).join(', '));
const monByDay = {};
for (const p of monPairs) {
  for (const row of p.dailyPerformanceSeries || []) {
    const day = row.day;
    if (!monByDay[day]) monByDay[day] = { funding: 0, byVenue: {} };
    monByDay[day].funding += row.dailyFunding || 0;
    for (const [v, usdc] of Object.entries(row.byVenue || {})) {
      monByDay[day].byVenue[v] = (monByDay[day].byVenue[v] || 0) + usdc;
    }
  }
}
// Raw MON payments by day
const rawByDay = {};
const addRaw = (arr, venue) => {
  for (const p of arr) {
    if (!isMON(p.symbol)) continue;
    const day = ctx.perpsFundingDayKeyForMs(p.time);
    if (!day) continue;
    if (!rawByDay[day]) rawByDay[day] = { phoenix: 0, nado: 0, other: 0 };
    if (venue === 'phoenix') rawByDay[day].phoenix += p.usdc || 0;
    else if (venue === 'nado') rawByDay[day].nado += p.usdc || 0;
    else rawByDay[day].other += p.usdc || 0;
  }
};
addRaw(data.phoenix?.funding?.payments || [], 'phoenix');
addRaw(data.nado?.funding?.payments || [], 'nado');

// Compare per day
let monOk = true;
const allDays = new Set([...Object.keys(monByDay), ...Object.keys(rawByDay)]);
for (const day of [...allDays].sort()) {
  const cards = monByDay[day]?.funding || 0;
  const rawPhx = rawByDay[day]?.phoenix || 0;
  const rawNa = rawByDay[day]?.nado || 0;
  // Card A keeps matched phoenix + full nado; Card B keeps slice phoenix + var.
  // So cards sum = full phoenix + full nado + var. Var is separate; compare
  // cards' phoenix+nado share to raw phoenix+nado.
  const cardPhxNa = (monByDay[day]?.byVenue.phoenix || 0) + (monByDay[day]?.byVenue.nado || 0);
  const rawPhxNa = rawPhx + rawNa;
  const diff = Math.abs(cardPhxNa - rawPhxNa);
  if (diff > 0.02) {
    monOk = false;
    fail(`MON day ${day}`, `cards phx+nado=${cardPhxNa.toFixed(4)} raw=${rawPhxNa.toFixed(4)}`);
  }
}
if (monOk) pass('MON per-day: cards (phoenix+nado) == raw phoenix+nado, split conserves total');
else console.log('MON per-day details: ' + JSON.stringify(monByDay));

// ---- Variational merge into the global chart: only variational-venue events ----
// perpsCollectVariationalFundingEvents must NOT pick up the phoenix/nado slice
// events that Card B's series contains (they're already in the server chart as
// full venue payments) — otherwise the chart would double count them.
{
  const events = ctx.perpsCollectVariationalFundingEvents(data);
  const nonVar = events.filter(e => e.venue !== 'variational');
  const dup = new Set();
  let dupCount = 0;
  for (const e of events) {
    const k = String(e.symbol || '').toUpperCase() + '|' + e.time;
    if (dup.has(k)) dupCount++;
    dup.add(k);
  }
  console.log('variational merge events=' + events.length + ' nonVariational=' + nonVar.length + ' dupKeys=' + dupCount);
  if (nonVar.length === 0) pass('variational merge only adds variational-venue events (no phoenix/nado slice leak)');
  else fail('variational merge venue leak', JSON.stringify(nonVar[0]));
  if (dupCount === 0) pass('variational merge events deduped (no double count by symbol|time)');
  else fail('variational merge dedup', 'dupCount=' + dupCount);
  const monVarEvents = events.filter(e => String(e.symbol || '').toUpperCase().includes('MON'));
  console.log('MON variational events count=' + monVarEvents.length + ' sum=' + monVarEvents.reduce((s, e) => s + (e.usdc || 0), 0).toFixed(4));
}

console.log('DONE');
