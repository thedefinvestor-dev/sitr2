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

// 8. TP/SL is gone from the normalized position and the service surface
{
  const raw = { position: { coin: 'BTC', szi: '1.5', entryPx: '50000', positionValue: '75000', unrealizedPnl: '120', leverage: { value: 10, type: 'cross' } } };
  const pos = normalizePosition(raw, '0xabc', 'S');
  assert.ok(!('tp' in pos), 'no tp field');
  assert.ok(!('sl' in pos), 'no sl field');
  assert.ok(!('matchTpSlOrders' in svc), 'matchTpSlOrders removed from service');
}

console.log('smart-money-opening tests passed');
