import assert from 'node:assert/strict';
import svc from '../lib/smart-money-position-service.js';

const { reconstructOpeningTime, normalizePosition } = svc;

const T0 = 1700000000000;
const T1 = 1790000000000;
let tid = 1;
// fill(offsetMs, side, size, startPosition[, price]) — matches Hyperliquid userFills shape
function fill(offsetMs, side, sz, startPosition, px) {
  return {
    coin: 'BTC',
    side: side,
    sz: String(sz),
    startPosition: String(startPosition),
    px: px === undefined ? '100' : String(px),
    time: T0 + offsetMs,
    tid: tid++,
  };
}

// 1. Multi-trade long: opening time = FIRST trade that built the position
{
  const fills = [
    fill(1000, 'B', 1.2, 0),
    fill(2000, 'B', 0.8, 1.2),
    fill(3000, 'B', 0.5, 2.0),
  ];
  const opened = reconstructOpeningTime(fills, 'BTC', 2.5);
  assert.equal(opened, T0 + 1000, 'multi-trade long opens at first fill');
}

// 2. Multi-trade long with later partial sells: still opens at first fill
{
  const fills = [
    fill(1000, 'B', 1.2, 0),
    fill(2000, 'B', 0.8, 1.2),
    fill(3000, 'B', 0.5, 2.0),
    fill(4000, 'A', 1.0, 2.5),
    fill(5000, 'A', 0.5, 1.5),
  ];
  const opened = reconstructOpeningTime(fills, 'BTC', 1.0);
  assert.equal(opened, T0 + 1000, 'partial closes do not move the opening time');
}

// 3. Closed flat and re-opened same direction: opening = re-open fill
{
  const fills = [
    fill(1000, 'B', 1.0, 0),
    fill(2000, 'A', 1.0, 1.0),
    fill(3000, 'B', 0.7, 0),
  ];
  const opened = reconstructOpeningTime(fills, 'BTC', 0.7);
  assert.equal(opened, T0 + 3000, 're-opened position reports its own opening');
}

// 4. Long reversed into short: opening = the crossing fill
{
  const fills = [
    fill(1000, 'B', 2.0, 0),
    fill(2000, 'A', 3.0, 2.0),
  ];
  const opened = reconstructOpeningTime(fills, 'BTC', -1.0);
  assert.equal(opened, T0 + 2000, 'reversal fill opens the new position');
}

// 5. Floating-point drift between fill sizes and position size must not break detection
{
  const fills = [
    fill(1000, 'B', 0.72413589, 0),
    fill(2000, 'B', 1.0, 0.72413589),
  ];
  const opened = reconstructOpeningTime(fills, 'BTC', 1.72413589);
  assert.equal(opened, T0 + 1000, 'opening survives float accumulation noise');
}

// 5b. Same-millisecond split fills (TWAP legs) arrive unordered by tid:
//     successive sell legs carry descending startPosition, so the group must
//     be re-ordered or a mid-epoch close is mistaken for the opening trade
{
  const millis = T0 + 3000;
  const fills = [
    { coin: 'BTC', side: 'B', sz: '3.0', startPosition: '0', time: T0 + 1000, tid: 1 },
    { coin: 'BTC', side: 'B', sz: '2.0', startPosition: '3.0', time: T0 + 2000, tid: 2 },
    // TWAP close 5.0 -> 2.4 in one second; the LATER leg has the higher tid
    { coin: 'BTC', side: 'A', sz: '1.3', startPosition: '3.7', time: millis, tid: 12 },
    { coin: 'BTC', side: 'A', sz: '1.3', startPosition: '5.0', time: millis, tid: 11 },
  ];
  const opened = reconstructOpeningTime(fills, 'BTC', 2.4);
  assert.equal(opened, T0 + 1000, 'unordered same-ms legs do not corrupt the opening fill');
}

// 6. Position opened before the fill window: oldest known in-epoch fill is reported
{
  const fills = [
    fill(1000, 'A', 3.0, 10.0),
    fill(2000, 'A', 0.5, 7.0),
  ];
  const opened = reconstructOpeningTime(fills, 'BTC', 6.5);
  assert.equal(opened, T0 + 1000, 'falls back to oldest contiguous in-epoch fill');
}

// 7. Unverifiable cases return null → "Opened date unavailable"
{
  assert.equal(reconstructOpeningTime([], 'BTC', 1), null, 'no fills');
  assert.equal(reconstructOpeningTime([fill(1000, 'B', 1, 0)], 'ETH', 1), null, 'other coin only');
  assert.equal(reconstructOpeningTime(null, 'BTC', 1), null, 'null fills');
  assert.equal(reconstructOpeningTime([fill(1000, 'B', 1, 0)], 'BTC', 2.5), null, 'history never matches live size');
  assert.equal(reconstructOpeningTime([fill(1000, 'B', 1, 0)], 'BTC', 0), null, 'flat position');
}

// 8. openingEpochInfo distinguishes verified openings from window-boundary fallbacks
{
  const built = [
    fill(1000, 'B', 1.2, 0),
    fill(2000, 'B', 0.8, 1.2),
  ];
  const info = svc.openingEpochInfo(built, 'BTC', 2.0);
  assert.equal(info.found, true, 'fully-contained epoch is verified');
  assert.equal(info.ts, T0 + 1000);

  // oldest stored fill is already inside the epoch → not verifiable
  const truncated = [
    fill(1000, 'B', 3.0, 25.5),
    fill(2000, 'B', 2.0, 28.5),
  ];
  const trunc = svc.openingEpochInfo(truncated, 'BTC', 30.5);
  assert.equal(trunc.found, false, 'epoch reaching past the fill window is not verified');
  assert.equal(trunc.ts, T0 + 1000, 'fallback ts is the oldest in-epoch fill');

  // no fill reflects the live position → nothing to report
  const none = svc.openingEpochInfo([fill(1000, 'B', 1.0, 0)], 'BTC', 9.5);
  assert.equal(none.found, false, 'unmatched live position');
  assert.equal(none.ts, null);
}

// 9. TP/SL data path is back for the expanded detail (matchTpSlOrders),
//    while positions are born without tp/sl until the pipeline fills them
{
  const raw = { position: { coin: 'BTC', szi: '1.5', entryPx: '50000', positionValue: '75000', unrealizedPnl: '120', leverage: { value: 10, type: 'cross' } } };
  const pos = normalizePosition(raw, '0xabc', 'S');
  assert.ok(!('tp' in pos), 'no pre-seeded tp field');
  assert.ok(!('sl' in pos), 'no pre-seeded sl field');
  assert.ok(typeof svc.matchTpSlOrders === 'function', 'matchTpSlOrders available for detail view');

  // realized profits: pure build → no partials; partial close → signed amount
  const buildFills = [
    fill(1000, 'B', 1.0, 0, 1000),
    fill(2000, 'B', 0.5, 1000, 1000),
  ];
  const rpNone = svc.computeRealizedFromPartials(buildFills, 'BTC', 1.5, T0 + 1000);
  assert.ok(!rpNone.hadPartials, 'pure build has no partial closes');

  const partFills = [
    fill(1000, 'B', 1.0, 0, 1000),        // open long 1.0 @ 1000
    fill(2000, 'A', 0.4, 1000.0, 2000),   // partial close 0.4 @ 2000 → +0.4*(2000-1000)
    fill(3000, 'B', 0.2, 600.0, 2500),    // add back 0.2 @ 2500
  ];
  const rp = svc.computeRealizedFromPartials(partFills, 'BTC', 0.8, T0 + 1000);
  assert.ok(rp.hadPartials, 'partial close detected');
  assert.ok(Math.abs(rp.amount - 400) < 1e-6, 'realized amount = 0.4 * (2000 - 1000)');

  // short side: open short then buy back part — profit when exit < entry
  const shortFills = [
    fill(1000, 'A', 2.0, 0, 1000),        // open short 2.0 @ 1000
    fill(2000, 'B', 0.5, -2000.0, 400),   // buy back 0.5 @ 400 → (1000-400)*0.5 = +300
    fill(3000, 'A', 0.3, -1800.0, 350),   // extend short 0.3 @ 350
  ];
  const rpShort = svc.computeRealizedFromPartials(shortFills, 'BTC', -1.8, T0 + 1000);
  assert.ok(rpShort.hadPartials, 'short partial detected');
  assert.ok(Math.abs(rpShort.amount - 300) < 1e-6, 'short realized profit signed correctly');

  // no data for that epoch → null (detail falls back to "No")
  assert.equal(svc.computeRealizedFromPartials([], 'BTC', 1.0, T0 + 1000), null, 'no fills → null');
  assert.equal(svc.computeRealizedFromPartials(partFills, 'BTC', 0.8, T0 + 999999), null, 'wrong epoch start → null');
}

console.log('smart-money-opening tests passed');

// ── Widget-side helpers ─────────────────────────────────────────────────────
globalThis.window = { SmartMoneyPositionService: svc };
const smTrades = await import('../lib/smart-money-trades.js');
const { _smLoadWalletFills, _smState } = smTrades;

// 10. _formatCompactAmount: M suffix only above one million, K for thousands
{
  const f = smTrades._formatCompactAmount;
  assert.equal(f(4840170), '$4.8M', 'millions compact');
  assert.equal(f(4000000), '$4M', 'whole million has no decimals');
  assert.equal(f(752000), '$752K', 'thousands get K');
  assert.equal(f(7409), '$7K', 'thousands without M get K');
  assert.equal(f(746250), '$746K', 'K for large values under 1M');
  assert.equal(f(123.45), '$123.45', 'small amounts keep cents');
  assert.equal(f(-4840170), '-$4.8M', 'sign preserved');
}

function mockHlApi(allFills, pageCap = 2000) {
  // Mirrors userFillsByTime: EARLIEST fills of the window; userFills: newest
  return {
    fetchFills: async (_addr, startTime, endTime) => {
      const s = startTime == null ? 0 : Number(startTime);
      const e = endTime == null ? Infinity : Number(endTime);
      return allFills
        .filter(f => Number(f.time) >= s && Number(f.time) <= e)
        .sort((a, b) => a.time - b.time || a.tid - b.tid)
        .slice(0, pageCap);
    },
    fetchRecentFills: async () => allFills.slice(-pageCap),
  };
}

let tidSeq = 1;
function mk(ts, side, sz, start, coin = 'BTC') {
  tidSeq += 1;
  return { coin: coin, side: side, sz: String(sz), startPosition: String(start), time: ts, tid: tidSeq };
}

// 11. _smLoadWalletFills bridges the gap between the wallet's earliest block
//     and the anchor page, recovering epoch openers that sit in between.
{
  const addr = '0xbridge';
  const fills = [];
  // wallet's earliest block: 700 unrelated fills, times 0..699
  for (let i = 0; i < 700; i++) fills.push(mk(T1 + i * 1000, 'B', 1, 0, 'ETH'));
  // BTC epoch opens deep inside what would be the gap: 0 -> 5, holds there
  fills.push(mk(T1 + 750000, 'B', 2.0, 0));
  fills.push(mk(T1 + 751000, 'B', 3.0, 2.0));
  // anchor-window noise after
  for (let i = 0; i < 30; i++) fills.push(mk(T1 + 900000 + i * 1000, 'B', 1, 0, 'ETH'));
  const raw = { position: { coin: 'BTC', szi: '5.0', entryPx: '100', positionValue: '500', unrealizedPnl: '1', leverage: { value: 2, type: 'cross' } } };
  const pos = svc.normalizePosition(raw, addr, 'S');
  _smState.fillsCache = {};
  window.SmartMoneyHyperliquidApi = mockHlApi(fills, 2000);
  const loaded = await _smLoadWalletFills(addr, [pos]);
  const info = svc.openingEpochInfo(loaded, 'BTC', 5.0);
  assert.ok(info.found, 'bridged history contains the epoch opener');
  assert.equal(info.ts, T1 + 750000, 'opening time is the first trade of the epoch');
}

// 12. Blocks already touching: no bridging needed, anchor resolves directly
{
  const addr = '0xtouching';
  const fills = [];
  for (let i = 0; i < 5; i++) fills.push(mk(T1 + i * 1000, 'B', 1, 0, 'ETH'));
  fills.push(mk(T1 + 100000, 'B', 2.0, 0));
  fills.push(mk(T1 + 101000, 'B', 1.0, 2.0));
  const p2 = svc.normalizePosition({ position: { coin: 'BTC', szi: '3.0', entryPx: '100', positionValue: '300', unrealizedPnl: '1', leverage: { value: 2, type: 'cross' } } }, addr, 'S');
  _smState.fillsCache = {};
  window.SmartMoneyHyperliquidApi = mockHlApi(fills, 2000);
  const loaded2 = await _smLoadWalletFills(addr, [p2]);
  const info2 = svc.openingEpochInfo(loaded2, 'BTC', 3.0);
  assert.ok(info2.found, 'anchored epoch resolves without bridging');
  assert.equal(info2.ts, T1 + 100000);
}

console.log('bridge loader tests passed');