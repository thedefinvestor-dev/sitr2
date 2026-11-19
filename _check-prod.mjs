// Check testedefi1.vercel.app for the fix markers + server pairing.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
const base = 'https://testedefi1.vercel.app';
const logLines = [];
const origLog = console.log;
console.log = (...a) => { const s = a.map(String).join(' '); logLines.push(s); origLog(...a); };
const log = (...a) => console.log(...a);

async function main() {
  // 1. index.html markers
  const htmlRes = await fetch(base + '/', { cache: 'no-store' });
  const html = await htmlRes.text();
  console.log('index status:', htmlRes.status, 'len:', html.length);
  console.log('  _origFullSize:', html.includes('_origFullSize'));
  console.log('  capSliceAtLive:', html.includes('cap the slice at the live leg'));
  console.log('  dontHedge:', html.includes("Don't hedge"));
  console.log('  hedgeDismiss:', html.includes('perps-hedge-dismiss-variational'));
  console.log('  coveredResidualGuard:', html.includes('already covers the full residual'));
  console.log('  hlNadoHlProration:', html.includes('covers a slice of the HL leg'));

  // 2. server pairing (fresh days param)
  const url = `${base}/api/perps?wallet=0x523c4fD04438aAB5e96CADCcDC92c855390Fb459&nado=0x523c4fD04438aAB5e96CADCcDC92c855390Fb459&grvt=4860249204328359&phoenix=CGaEruAqdYNMuALnfNQufKFVvpKUxFK196cFYrSeXwt4&days=41&force=1`;
  const res = await fetch(url);
  const data = await res.json();
  console.log('perps status:', res.status, 'cached:', data.cached);
  const s = data.summary || {};
  console.log('  phoenixConfigured:', s.phoenixConfigured, 'phoenixError:', JSON.stringify(s.phoenixError));
  const mon = (data.paired || []).filter((p) => p.symbol === 'MON');
  const sky = (data.paired || []).filter((p) => p.symbol === 'SKY');
  for (const p of mon) {
    const a = p.crossLegA ? `${p.crossLegA.venue}:${p.crossLegA.size}` : '';
    const b = p.crossLegB ? `${p.crossLegB.venue}:${p.crossLegB.size}` : `hl:${p.hlSize} nado:${p.nadoSize}`;
    console.log(`  MON ${p.pairType}: ${a} vs ${b}`);
  }
  for (const p of sky) {
    const a = p.crossLegA ? `${p.crossLegA.venue}:${p.crossLegA.size}` : '';
    const b = p.crossLegB ? `${p.crossLegB.venue}:${p.crossLegB.size}` : `hl:${p.hlSize} nado:${p.nadoSize}`;
    console.log(`  SKY ${p.pairType}: ${a} vs ${b}`);
  }
  const unMon = (data.unhedged || []).filter((u) => u.symbol === 'MON');
  const unSky = (data.unhedged || []).filter((u) => u.symbol === 'SKY');
  console.log('  MON unhedged:', unMon.length, 'SKY unhedged:', unSky.length);
  console.log('  rate_limited in body:', JSON.stringify(data).includes('rate_limited'));

  // 3. served /lib/variational-hedge.js contains the live-leg cap fix
  const vhRes = await fetch(base + '/lib/variational-hedge.js', { cache: 'no-store' });
  const vh = await vhRes.text();
  console.log('variational-hedge.js status:', vhRes.status, 'len:', vh.length);
  console.log('  capSliceAtLive comment:', vh.includes('cap the slice at the live leg'));
  console.log('  min(partial, absLive):', vh.includes('Math.min(partial, absLive)'));
  console.log('  pin cap:', vh.includes('Math.min(partial, liveAbs)'));
  console.log('  crossHedgedAmountForVenue:', vh.includes('crossHedgedAmountForVenue'));
  console.log('  residualAfterCross:', vh.includes('residual-after-cross'));

  // 4. eval served module + test SKY Var size follows live leg
  const moduleObj = { exports: {} };
  const sandbox = { window: {}, module: moduleObj, exports: moduleObj.exports, Date, Number, Math, Boolean, Array, Object, JSON, Infinity, NaN, Set, Map, console, setTimeout, clearTimeout, URL, fetch: undefined };
  vm.runInNewContext(`(function(module, exports){${vh}\n})(module, exports);`, sandbox);
  const VH = moduleObj.exports;
  if (!VH || typeof VH.resolveVariationalFundingSize !== 'function') {
    console.log('  served module exports keys:', VH ? Object.keys(VH).slice(0, 20).join(',') : '(none)');
  }
  const skyHedge = { partialHedge: true, partialSize: 1010000, trackedSize: -1010000, variationalSize: 1010000 };
  const skyVar = VH.resolveVariationalFundingSize(skyHedge, { size: -601000 });
  const monHedge = { partialHedge: true, partialSize: 1468270, trackedSize: 1468270, variationalSize: -1468270 };
  const monVar = VH.resolveVariationalFundingSize(monHedge, { size: 1652170 });
  console.log('  served SKY Var size:', skyVar, '(expect 601000)');
  console.log('  served MON Var size:', monVar, '(expect -1468270)');

  writeFileSync(join(tmpdir(), 'cp_result_utf8.txt'), logLines.join('\n'), 'utf8');
}

main().catch((e) => { console.error('ERR', e.message); process.exitCode = 1; });
