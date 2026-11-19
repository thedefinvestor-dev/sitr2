const W = '0x523c4fD04438aAB5e96CADCcDC92c855390Fb459';
const res = await fetch(`https://testedefi1.vercel.app/api/perps?wallet=${W}&nado=${W}&lighter=${W}&grvt=4860249204328359&days=14`);
const j = await res.json();
const series = j.dailyFundingSeries || [];
for (const p of series.slice(-5)) {
  const venues = Object.keys(p.byVenue || {});
  console.log(p.day, 
    'funding=' + (p.dailyFunding||0).toFixed(2),
    'fees=' + (p.dailyFees||0).toFixed(2),
    'net=' + (p.dailyNet??0).toFixed(2),
    'events=' + (p.fundingEvents?.length || 0),
    'venues=' + venues.join(','));
  for (const v of venues) {
    const val = p.byVenue[v];
    if (val) console.log('  ' + v + '=' + val.toFixed(2));
  }
}