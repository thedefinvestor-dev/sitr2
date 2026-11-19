import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = 'https://testedefi1.vercel.app';
const out = [];
try {
  const r1 = await fetch(base + '/', { cache: 'no-store' });
  const html = await r1.text();
  out.push('index status=' + r1.status + ' len=' + html.length);
  out.push('  hlNadoHlProration=' + html.includes('covers a slice of the HL leg'));
  out.push('  origFullSize=' + html.includes('_origFullSize'));
  out.push('  dontHedge=' + html.includes("Don't hedge"));
  out.push('  hlSignPreserved=' + html.includes('pair.hlSize = sign * residualSize'));
  out.push('  step2bSignPreserved=' + html.includes('leg.size = sign * residualSize'));
  out.push('  nadoSizeSignPreserved=' + html.includes('pair.nadoSize = sign * residualSize'));
  out.push('  crossPairFundingSplit=' + html.includes('perpsCrossPartnerVenue'));
  out.push('  genericCardARebuild=' + html.includes('perpsRebuildCrossPairSeriesWithMatchedFunding'));

  // Server TP/SL: fetch perps and check VVV phoenix position TP/SL (~10.89 / ~23).
  try {
    const pUrl = base + '/api/perps?wallet=0x523c4fD04438aAB5e96CADCcDC92c855390Fb459&nado=0x523c4fD04438aAB5e96CADCcDC92c855390Fb459&grvt=4860249204328359&phoenix=CGaEruAqdYNMuALnfNQufKFVvpKUxFK196cFYrSeXwt4&days=52&force=1';
    const pRes = await fetch(pUrl);
    const pData = await pRes.json();
    out.push('perps status=' + pRes.status);
    const phxPositions = (pData.phoenix && pData.phoenix.state && pData.phoenix.state.positions) || [];
    for (const pos of phxPositions) {
      if (String(pos.symbol).toUpperCase() === 'VVV') {
        out.push('  VVV phoenix tpPx=' + pos.tpPx + ' slPx=' + pos.slPx + ' (expect ~10.89 / ~23)');
      }
    }
  } catch (e) { out.push('perps fetch ERR: ' + e.message); }
  const r2 = await fetch(base + '/lib/variational-hedge.js', { cache: 'no-store' });
  const vh = await r2.text();
  out.push('vh status=' + r2.status + ' len=' + vh.length);
  out.push('  crossHedgedAmountForVenue=' + vh.includes('crossHedgedAmountForVenue'));
  out.push('  residualAfterCross=' + vh.includes('residual-after-cross'));
  out.push('  min(partial,absLive)=' + vh.includes('Math.min(partial, absLive)'));
  out.push('  partialSizePin=' + vh.includes('hedge.partialSize = capped'));
} catch (e) {
  out.push('ERR: ' + e.message);
}
writeFileSync(join(tmpdir(), 'vd.txt'), out.join('\n'), 'utf8');
