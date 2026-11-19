const W = '0x523c4fD04438aAB5e96CADCcDC92c855390Fb459';
const res = await fetch(`https://testedefi1.vercel.app/api/perps?wallet=${W}&nado=${W}&lighter=${W}&grvt=4860249204328359&days=7`);
const j = await res.json();
const series = j.dailyFundingSeries || [];
console.log('Total daily series points:', series.length);
let sumFunding = 0, sumFees = 0, sumNet = 0;
for (const p of series) {
  sumFunding += p.dailyFunding || 0;
  sumFees += p.dailyFees || 0;
  sumNet += p.dailyNet ?? (p.dailyFunding || 0) - (p.dailyFees || 0);
  const day = p.day || '??';
  console.log('  ' + day + '  funding=' + (p.dailyFunding||0).toFixed(2) + '  fees=' + (p.dailyFees||0).toFixed(2) + '  net=' + (p.dailyNet??0).toFixed(2));
}
console.log('');
console.log('7d sum funding:', sumFunding.toFixed(2));
console.log('7d sum fees:   ', sumFees.toFixed(2));
console.log('7d sum net:    ', sumNet.toFixed(2));
console.log('Note: per-venue breakdown:');
const pairs = j.paired || [];
for (const p of pairs) {
  console.log(' ', p.pairType, p.symbol,
    'window=', (p.fundingWindow||0).toFixed(2),
    'sinceOpen=', (p.fundingSinceOpen||0).toFixed(2));
}