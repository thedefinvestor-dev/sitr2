// Verify MON 3-venue funding split: latest Phoenix payment 3.30434 must split
// into nado_phoenix matched share + phoenix_variational slice share, total 3.30434.
// Runs the REAL index.html functions (split + rebuild) against real prod data.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import os from 'node:os';
import { join } from 'node:path';

const _logLines = [];
const _origLog = console.log;
console.log = (...a) => { const s = a.map(String).join(' '); _logLines.push(s); _origLog(...a); };
process.on('exit', () => { try { writeFileSync(join(os.tmpdir(), 'vff_utf8.txt'), _logLines.join('\n'), 'utf8'); } catch (_) {} });

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const indexHtml = readFileSync(join(ROOT, 'index.html'), 'utf8');
const VariationalHedge = require('./lib/variational-hedge.js');

function extractBalancedFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  // Skip the parameter list (may contain default values like `opts = {}`).
  let i = start + name.length + 8; // after "function name("
  let depth = 0;
  for (; i < source.length; i++) {
    const c = source[i];
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) { i++; break; } }
  }
  while (i < source.length && source[i] !== '{') i++; // body brace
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
];

const ctx = {
  Date, Number, String, Math, Boolean, Array, Object, JSON, Infinity, NaN,
  window: { VariationalHedge },
  _perpsBucharestDayFmt: { format: (d) => d.toISOString().slice(0, 10) },
};
vm.createContext(ctx);
vm.runInNewContext(`"use strict";
${FUNCS.map((f) => extractBalancedFunction(indexHtml, f)).join('\n\n')}
`, ctx);

const tmp = os.tmpdir();
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const payload = readJson(join(tmp, 'td1_perps.json'));

function pass(name) { console.log('PASS: ' + name); }
function fail(name, msg) { console.log('FAIL: ' + name + ' — ' + msg); process.exitCode = 1; }

const data = {
  ...payload,
  paired: payload.paired.map((p) => ({ ...p, crossLegA: p.crossLegA ? { ...p.crossLegA } : undefined, crossLegB: p.crossLegB ? { ...p.crossLegB } : undefined })),
};

const monPair = data.paired.find((p) => p.symbol === 'MON' && p.pairType === 'nado_phoenix');
if (!monPair) throw new Error('no MON nado_phoenix pair');

// Partial hedge: 1,468,270 Var short tracks Phoenix (the full slice).
const sliceSize = 1468270;

// 1. Split the Phoenix payments.
const split = ctx.perpsSplitTrackedFundingByMatchedSize(data, 'MON', 'phoenix', { sliceSize });

// Latest payment in the split (should be the 3.30434 one).
const latestMatched = [...split.matched].sort((a, b) => (b.time || 0) - (a.time || 0))[0];
const latestSlice = [...split.slice].sort((a, b) => (b.time || 0) - (a.time || 0))[0];
console.log('latest matched usdc=' + latestMatched?.usdc + ' size=' + latestMatched?.size);
console.log('latest slice usdc=' + latestSlice?.usdc + ' size=' + latestSlice?.size);
const totalLatest = (latestMatched?.usdc || 0) + (latestSlice?.usdc || 0);
console.log('latest matched+slice total=' + totalLatest + ' (expect 3.30434)');
if (Math.abs(totalLatest - 3.30434) < 0.005) pass('latest MON payment 3.30434 = matched + slice, no double count');
else fail('latest MON total', 'got ' + totalLatest);

// 2. Rebuild the Card A (nado_phoenix) series with matched funding; ensure the
//    Phoenix portion is only the matched share and Nado stays full.
const rebuilt = ctx.perpsRebuildCrossPairSeriesWithMatchedFunding(monPair, data, 'phoenix', split.matched);
const lastRow = rebuilt[rebuilt.length - 1];
console.log('Card A rebuilt last row: dailyFunding=' + lastRow.dailyFunding + ' byVenue=' + JSON.stringify(lastRow.byVenue));
const phxInCardA = lastRow.byVenue.phoenix || 0;
const naInCardA = lastRow.byVenue.nado || 0;
// Phoenix share should be ~ matched ratio of total phoenix payments (183900/1652170).
const totalPhx = split.matched.reduce((s, ev) => s + (ev.usdc || 0), 0);
console.log('Card A total Phoenix (matched sum)=' + totalPhx + ' Nado=' + naInCardA);
if (Math.abs(naInCardA + 0.37210917081711886) < 0.001) pass('Card A keeps full Nado funding (-0.3721)');
else fail('Card A Nado funding', naInCardA);

// 3. Slice sum belongs to Card B.
const sliceSum = split.slice.reduce((s, ev) => s + (ev.usdc || 0), 0);
const matchedSum = split.matched.reduce((s, ev) => s + (ev.usdc || 0), 0);
const fullSum = (payload.phoenix?.funding?.payments || []).filter(p => ctx.perpsSymbolBase(p.symbol) === 'MON').reduce((s, p) => s + (p.usdc || 0), 0);
console.log('matchedSum=' + matchedSum + ' sliceSum=' + sliceSum + ' fullSum=' + fullSum);
if (Math.abs(matchedSum + sliceSum - fullSum) < 0.01) pass('matched + slice = full Phoenix funding (no double count, no leak)');
else fail('sum check', `matched=${matchedSum} slice=${sliceSum} full=${fullSum}`);

console.log('DONE');
