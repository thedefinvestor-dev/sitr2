import assert from 'node:assert/strict';
import svc from '../lib/smart-money-position-service.js';

const { reconstructOpeningTime, normalizePosition } = svc;

const T0 = 1700000000000;
let tid = 1;
// fill(offsetMs, side, size, startPosition) — matches Hyperliquid userFills shape
function fill(offsetMs, side, sz, startPosition) {
  return {
    coin: 'BTC',
    side: side,
    sz: String(sz),
    startPosition: String(startPosition),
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

// 9. TP/SL is gone from the normalized position and the service surface
{
  const raw = { position: { coin: 'BTC', szi: '1.5', entryPx: '50000', positionValue: '75000', unrealizedPnl: '120', leverage: { value: 10, type: 'cross' } } };
  const pos = normalizePosition(raw, '0xabc', 'S');
  assert.ok(!('tp' in pos), 'no tp field');
  assert.ok(!('sl' in pos), 'no sl field');
  assert.ok(!('matchTpSlOrders' in svc), 'matchTpSlOrders removed from service');
}

console.log('smart-money-opening tests passed');
