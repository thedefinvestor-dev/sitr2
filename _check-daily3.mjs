const W = '0x523c4fD04438aAB5e96CADCcDC92c855390Fb459';
const res = await fetch(`https://testedefi1.vercel.app/api/perps?wallet=${W}&nado=${W}&lighter=${W}&grvt=4860249204328359&days=14`);
const j = await res.json();

// Check the nado payment timestamps to see if recent ones exist
const nadoPayments = j?.nado?.funding?.payments || [];
console.log('Nado payments total:', nadoPayments.length);
if (nadoPayments.length) {
  const sorted = [...nadoPayments].sort((a,b) => b.time - a.time);
  console.log('Newest nado payment time:', new Date(sorted[0].time).toISOString());
  console.log('Oldest nado payment time:', new Date(sorted[sorted.length-1].time).toISOString());
  // Count payments in last 7 Bucharest days
  const last7 = sorted.filter(p => {
    const d = new Date(p.time);
    const day = d.toISOString().slice(0,10);
    return day >= '2026-09-19';
  });
  console.log('Nado payments since Sep 19:', last7.length);
  if (last7.length) {
    console.log('Sample:', last7.slice(0, 3).map(x => ({time: new Date(x.time).toISOString(), usdc: x.usdc})));
  }
}

// Check lighter payments
const lighterPayments = j?.lighter?.funding?.payments || [];
console.log('\nLighter payments total:', lighterPayments.length);
const lighterState = j?.lighter?.state;
if (lighterState) {
  console.log('Lighter configured:', lighterState.configured);
  console.log('Lighter positions:', lighterState.positions?.length);
}

// Check if lighter was actually requested
console.log('\nLighter error:', j?.summary?.lighterError);

// Check paired count
console.log('Paired count:', (j.paired || []).length);
console.log('Unhedged count:', (j.unhedged || []).length);