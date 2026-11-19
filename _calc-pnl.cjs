const { createHash, createPrivateKey, randomBytes, sign: ed } = require('crypto');
const A = 'https://app.perpl.xyz/api', CID = 143,
  AK = 'XdFeTHHqxlMUslzJETyBAYzpLD9UUzB-v34V6ETK070EDJumtXnxJdC_U-y9JD1m',
  SK = Buffer.from('0xdefbafae476304c7c99e935b4a376bc9523494420fb17ce01fb52f84a83c8784'.replace(/^0x/, ''), 'hex');
const pk = () => createPrivateKey({ key: Buffer.concat([Buffer.from([48, 46]), Buffer.concat([Buffer.from([2, 1, 0]), Buffer.from([48, 5, 6, 3, 43, 101, 112]), Buffer.concat([Buffer.from([4, 34]), Buffer.concat([Buffer.from([4, 32]), SK])])])]), format: 'der', type: 'pkcs8' });
const b64 = b => Buffer.from(b).toString('base64url');
const sg = async (m, t) => {
  const ts = Date.now().toString(), n = b64(randomBytes(16)),
    bodyHash = createHash('sha256').update('').digest('hex'),
    canon = [String(CID), m, t, ts, n, bodyHash].join('\n'),
    sig = ed(null, Buffer.from(canon, 'utf8'), pk());
  const r = await fetch(A + t, { method: m, headers: { 'X-API-Key': AK, 'X-API-Timestamp': ts, 'X-API-Nonce': n, 'X-API-Signature': b64(sig), accept: 'application/json' } });
  return JSON.parse(await r.text());
};

(async () => {
  let all = [], np = '';
  for (let p = 0; p < 40; p++) {
    const q = new URLSearchParams({ count: '100' });
    if (np) q.set('page', np);
    const d = await sg('GET', '/v1/trading/position-history?' + q);
    all.push(...d.d); np = d.np;
    if (!np) break;
  }
  // Perpl positions have many events (same PID reused). dpnl = delta per event.
  // The correct realized PnL = sum of dpnl + fnd across all position change events.
  let dpnl = 0, fnd = 0, fee = 0, cpnl = 0;
  for (const pos of all) {
    dpnl += Number(pos.dpnl || 0) / 1e6;
    fnd += Number(pos.fnd || 0) / 1e6;
    fee += Number(pos.fee || 0) / 1e6;
    cpnl += Number(pos.cpnl || 0) / 1e6;
  }
  console.log('=== All 153 position events ===');
  console.log('sum(dpnl)  — realized delta PnL each event:  $' + dpnl.toFixed(2));
  console.log('sum(fnd)   — realized funding PnL:          $' + fnd.toFixed(2));
  console.log('sum(fee)   — fees:                          $' + fee.toFixed(2));
  console.log('sum(cpnl)  — cumulative PnL (API field):    $' + cpnl.toFixed(2));
  console.log('');
  console.log('All events net = dpnl + fnd - fee =         $' + (dpnl + fnd - fee).toFixed(2));
  console.log('Cpnl net = cpnl + fnd - fee =               $' + (cpnl + fnd - fee).toFixed(2));
  console.log('dpnl only (w/o funding/fees):               $' + dpnl.toFixed(2));
  console.log('');
  // Perpl SDK types: dpnl = realized delta PnL, fnd = realized funding PnL
  // On a closed position, dpnl captures the price PnL, fnd captures funding.
  // The fill history gives trade-by-trade PnL.
  console.log('=== Fill-based PnL ===');
  const fills = await sg('GET', '/v1/trading/fills?count=150');
  let fillFeeSum = 0;
  for (const f of (fills.d || [])) fillFeeSum += Number(f.f || 0) / 1e6;
  console.log('Fill count:   ' + (fills.d || []).length);
  console.log('Fill fees:    $' + fillFeeSum.toFixed(2));
  console.log('');
  console.log('Your ~$1026 likely equals dpnl+fnd = $' + (dpnl + fnd).toFixed(2));
  console.log('or dpnl+fnd-fee = $' + (dpnl + fnd - fee).toFixed(2));
  console.log('or cpnl-fee = $' + (cpnl - fee).toFixed(2));
})();