// End-to-end: run perpsApplyPartialSlicePnlAttribution with the REAL funding
// functions against real prod data, then check MON nado_phoenix funding fields
// got prorated to the matched share (and SKY too), no double count.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import os from 'node:os';
import { join } from 'node:path';

const _logLines = [];
const _origLog = console.log;
console.log = (...a) => { const s = a.map(String).join(' '); _logLines.push(s); _origLog(...a); };
process.on('exit', () => { try { writeFileSync(join(os.tmpdir(), 'vfa_utf8.txt'), _logLines.join('\n'), 'utf8'); } catch (_) {} });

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

// All functions the attribution path needs (real implementations, no stubs).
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
];

const tmp = os.tmpdir();
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const payload = readJson(join(tmp, 'td1_perps.json'));
const aux = readJson(join(tmp, 'td1_aux.json'));

function pass(name) { console.log('PASS: ' + name); }
function fail(name, msg) { console.log('FAIL: ' + name + ' — ' + msg); process.exitCode = 1; }

const store = {};
const ctx = {
  Date, Number, String, Math, Boolean, Array, Object, JSON, Infinity, NaN,
  window: { VariationalHedge },
  _perpsBucharestDayFmt: { format: (d) => d.toISOString().slice(0, 10) },
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
  perpsLoadVariationalHedges: () => VariationalHedge.dedupeActiveVariationalHedges(aux.perpsVariationalHedges || []),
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

const monPair = data.paired.find((p) => p.symbol === 'MON' && p.pairType === 'nado_phoenix');
const monVar = data.paired.find((p) => p.symbol === 'MON' && VariationalHedge.isVariationalPair(p));
const skyPair = data.paired.find((p) => p.symbol === 'SKY' && p.pairType === 'hl_nado');

console.log('MON nado_phoenix: legAFundingSinceOpen=' + monPair.legAFundingSinceOpen + ' legBFundingSinceOpen=' + monPair.legBFundingSinceOpen + ' fundingSinceOpen=' + monPair.fundingSinceOpen);
console.log('  crossLegA(B).fundingSinceOpen=' + (monPair.crossLegA?.fundingSinceOpen) + ' crossLegB.fundingSinceOpen=' + (monPair.crossLegB?.fundingSinceOpen));
console.log('MON phoenix_variational: legAFundingSinceOpen=' + monVar.legAFundingSinceOpen + ' legBFundingSinceOpen=' + monVar.legBFundingSinceOpen + ' fundingSinceOpen=' + monVar.fundingSinceOpen);
const sliceEvents = Array.isArray(monVar._variationalSliceFundingEvents) ? monVar._variationalSliceFundingEvents : [];
const sliceSum = sliceEvents.reduce((s, ev) => s + (ev.usdc || 0), 0);
console.log('  _variationalSliceFundingEvents count=' + sliceEvents.length + ' sum=' + sliceSum + ' (enrichment will set legA to this)');
if (skyPair) console.log('SKY hl_nado: hlFundingSinceOpen=' + skyPair.hlFundingSinceOpen + ' nadoFundingSinceOpen=' + skyPair.nadoFundingSinceOpen + ' fundingSinceOpen=' + skyPair.fundingSinceOpen);

// Checks: MON nado_phoenix phoenix leg funding = matched share (not full 249.20)
const monPhoenixFunding = monPair.crossLegB?.fundingSinceOpen ?? monPair.legBFundingSinceOpen;
if (Math.abs(monPhoenixFunding - 2.4329) < 0.01) pass('MON nado_phoenix Phoenix funding prorated to matched share (2.4329, was 249.20)');
else fail('MON Phoenix matched funding', String(monPhoenixFunding));
if (Math.abs((monPair.legAFundingSinceOpen ?? 0) + 0.37210917081711886) < 0.001) pass('MON nado_phoenix Nado funding stays full (-0.3721)');
else fail('MON Nado funding', String(monPair.legAFundingSinceOpen));
// Card B: attribution stashes the slice events for enrichment (sum = slice share).
if (Math.abs(sliceSum - 246.7687) < 0.01) pass('MON phoenix_variational slice events = 246.77 (enrichment uses these, no double count)');
else fail('MON var slice events', String(sliceSum));
// Total across both cards for phoenix = full 249.20 (Card A matched + Card B slice).
const totalPhxAcross = monPhoenixFunding + sliceSum;
if (Math.abs(totalPhxAcross - 249.20160999999998) < 0.01) pass('phoenix funding across both cards = full 249.20 (no double count)');
else fail('total phoenix across cards', String(totalPhxAcross));

console.log('DONE');
