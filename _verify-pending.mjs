// Verify pending-funding labeling for VVV Extended+Phoenix lagging venue.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import os from 'node:os';
import { join } from 'node:path';

const _logLines = [];
const _origLog = console.log;
console.log = (...a) => { const s = a.map(String).join(' '); _logLines.push(s); _origLog(...a); };
process.on('exit', () => { try { writeFileSync(join(os.tmpdir(), 'vpend_utf8.txt'), _logLines.join('\n'), 'utf8'); } catch (_) {} });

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
  'perpsFundingIntervalHoursForVenue',
  'perpsVenueNativeFundingRate',
  'perpsPairLegs',
  'perpsPairLegEntries',
  'perpsVenueWithSideHtml',
  'perpsRecentFundingHourBucket',
  'perpsPairVenueFundingFrontier',
  'perpsVenueFundingIsPending',
  'perpsRecentFundingRows',
  'perpsRecentFundingGroups',
  'perpsRenderRecentFundingPayments',
  'perpsFormatEventTime',
];
// Fresh production payload (not the stale temp snapshot) so the Phoenix lag is current.
const res = await fetch('https://testedefi1.vercel.app/api/perps?wallet=0x523c4fD04438aAB5e96CADCcDC92c855390Fb459&nado=0x523c4fD04438aAB5e96CADCcDC92c855390Fb459&grvt=4860249204328359&phoenix=CGaEruAqdYNMuALnfNQufKFVvpKUxFK196cFYrSeXwt4&days=52&force=1', { cache: 'no-store' });
const payload = await res.json();
function pass(name) { console.log('PASS: ' + name); }
function fail(name, msg) { console.log('FAIL: ' + name + ' — ' + msg); process.exitCode = 1; }

const store = {};
const bucharestFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' });
const rateSpreadRow = (payload.rateSpread || []).find(r => String(r.symbol).toUpperCase() === 'VVV') || null;
const ctx = {
  Date, Number, String, Math, Boolean, Array, Object, JSON, Infinity, NaN,
  window: { VariationalHedge },
  _perpsBucharestDayFmt: { format: (d) => bucharestFmt.format(d) },
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
  PERPS_RECENT_FUNDING_LOOKBACK_HOURS: 48,
  PERPS_RECENT_FUNDING_MAX_CARDS: 16,
  perpsVenueLabel: (v) => ({ hyperliquid: 'Hyperliquid', nado: 'Nado', grvt: 'GRVT', extended: 'Extended', phoenix: 'Phoenix', variational: 'Variational' }[v] || v),
  perpsVenueShort: (v) => v,
  perpsFmtSize: (n) => String(n),
  perpsFmtUsd: (n) => n == null ? '—' : '$' + Number(n).toFixed(2),
  perpsFmtEstUsd: (n) => n == null ? '—' : '~ $' + Number(n).toFixed(2),
  perpsSignedCls: (n) => (Number(n) >= 0 ? 'pos' : 'neg'),
  perpsRateSpreadRow: () => rateSpreadRow,
  dashEsc: (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])),
  perpsVenueShortSide: () => '',
  perpsVenueSideArrow: () => '',
  perpsSideBadgeHtml: () => '',
};
vm.createContext(ctx);
vm.runInNewContext(`"use strict";
${FUNCS.map((f) => extractBalancedFunction(indexHtml, f)).join('\n\n')}
`, ctx);

const now = Date.now();
// Synthetic pair modelling the VVV scenario: Extended is current (pays each hour),
// Phoenix funding-history lags ~7h (last reported at now-7h), position still open.
const hourMs = 3600000;
function mk(venue, size, latestOffsetHours) {
  return {
    venue, size,
    // entry/leg minimal for perpsPairLegEntries (falls back per venue)
    symbol: 'VVV', entryPx: 15, markPx: 15.9, unrealizedPnl: 1,
  };
}
const recent = [];
for (let h = 0; h < 20; h++) {
  recent.push({ venue: 'extended', time: now - h * hourMs, usdc: -0.79, symbol: 'VVV', intervalHours: 1 });
  // Phoenix history lags: it has NOT reported the newest 7 hours (h 0..6 missing).
  if (h >= 7) recent.push({ venue: 'phoenix', time: now - h * hourMs, usdc: 0.76, symbol: 'VVV', intervalHours: 1 });
}
const vvvPair = {
  symbol: 'VVV',
  pairType: 'extended_phoenix',
  crossLegA: { venue: 'extended', size: 3810, entryPx: 15, markPx: 15.9, unrealizedPnl: 1 },
  crossLegB: { venue: 'phoenix', size: -3810, entryPx: 15, markPx: 15.9, unrealizedPnl: 1 },
  recentFundingEvents: recent,
  dailyPerformanceSeries: [],
};

const frontier = ctx.perpsPairVenueFundingFrontier(vvvPair);
console.log('frontier: ext=' + new Date(frontier.extended.latestMs).toISOString() + ' phx=' + new Date(frontier.phoenix.latestMs).toISOString() + ' phx open=' + frontier.phoenix.open);
const phxF = frontier.phoenix;
const extF = frontier.extended;

// Hours after Phoenix's frontier (now-6h, -5h...) should be pending.
let pendingOk = true;
for (const backH of [6, 5, 4, 3, 2, 1]) {
  const h = now - backH * hourMs;
  if (!ctx.perpsVenueFundingIsPending(phxF, h)) { pendingOk = false; console.log('  not pending at now-' + backH + 'h'); }
}
if (pendingOk) pass('hours after Phoenix frontier flagged pending');
else fail('pending after frontier', '');

// A genuinely old missing hour (before any phoenix activity, e.g. 30h ago) should NOT be pending.
if (!ctx.perpsVenueFundingIsPending(phxF, now - 30 * hourMs)) pass('30h-old missing hour NOT pending');
else fail('old hour pending', '');

// Extended is never pending for hours it reported.
if (!ctx.perpsVenueFundingIsPending(extF, now - 3 * hourMs)) pass('Extended not pending for a reported hour');
else fail('Extended mis-pending', '');

// A closed leg should never be pending.
const closed = { ...phxF, open: false };
if (!ctx.perpsVenueFundingIsPending(closed, now - 2 * hourMs)) pass('closed leg not pending');
else fail('closed leg pending', '');

// Full render: the newest cards where Phoenix is lagging should contain "~ pending"
// for the Phoenix row, while older cards show the real value.
const html = ctx.perpsRenderRecentFundingPayments(vvvPair);
const pendingCount = (html.match(/~ pending/g) || []).length;
console.log('rendered pending markers=' + pendingCount);
if (pendingCount >= 3) pass('recent-funding cards render "~ pending" for lagging Phoenix hours');
else fail('render pending markers', 'count=' + pendingCount);

console.log('DONE');
