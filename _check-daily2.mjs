const W = '0x523c4fD04438aAB5e96CADCcDC92c855390Fb459';
const res = await fetch(`https://testedefi1.vercel.app/api/perps?wallet=${W}&nado=${W}&lighter=${W}&grvt=4860249204328359&days=14`);
const j = await res.json();

// Check which venues have payments in the raw data
console.log('=== Payment counts ===');
console.log('hyperliquid funding:', j?.hyperliquid?.funding?.payments?.length || 0);
console.log('nado funding:', j?.nado?.funding?.payments?.length || 0);
console.log('grvt funding:', j?.grvt?.funding?.payments?.length || 0);
console.log('extended funding:', j?.extended?.funding?.payments?.length || 0);
console.log('phoenix funding:', j?.phoenix?.funding?.payments?.length || 0);
console.log('perpl funding:', j?.perpl?.funding?.payments?.length || 0);
console.log('lighter funding:', j?.lighter?.funding?.payments?.length || 0);

console.log('\n=== Daily Series venues ===');
const series = j.dailyFundingSeries || [];
for (const p of series) {
  console.log(p.day, Object.keys(p.byVenue || {}).join(','), 'funding=' + (p.dailyFunding||0).toFixed(2));
}

console.log('\n=== Pair windows ===');
for (const p of (j.paired || [])) {
  console.log(p.pairType, p.symbol, 'fundingWindow=' + (p.fundingWindow||0).toFixed(2), 'venueA=' + p.venueA, 'venueB =' + p.venueB);
}

console.log('\n=== Lighter payment sample (first 3) ===');
const lp = j?.lighter?.funding?.payments || [];
console.log('total:', lp.length, 'estimated:', j?.lighter?.funding?.estimated);
for (const x of lp.slice(0, 3)) {
  console.log(x.time, x.symbol, x.usdc?.toFixed(4));
}