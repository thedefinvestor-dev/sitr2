const W = '0x523c4fD04438aAB5e96CADCcDC92c855390Fb459';
const res = await fetch(`https://testedefi1.vercel.app/api/perps?wallet=${W}&nado=${W}&lighter=${W}&grvt=4860249204328359&days=14`);
const j = await res.json();

console.log('lighter state configured:', j?.lighter?.state?.configured);
console.log('lighter state positions:', j?.lighter?.state?.positions?.length);
console.log('lighter state error:', j?.lighter?.state?.error);
console.log('lighter funding payments:', j?.lighter?.funding?.payments?.length);
console.log('lighter funding totalFunding:', j?.lighter?.funding?.totalFunding);
console.log('lighter funding authRequired:', j?.lighter?.funding?.authRequired);
console.log('lighter funding estimated:', j?.lighter?.funding?.estimated);
console.log('lighter funding error:', j?.lighter?.funding?.error);
console.log('lighter equity:', j?.summary?.lighterAccountValue);
console.log('lighter error:', j?.summary?.lighterError);

// Also check if nado has recent funding
const np = j?.nado?.funding?.payments || [];
console.log('\nnado payments:', np.length);
if (np.length) {
  const sorted = [...np].sort((a,b) => b.time - a.time);
  console.log('nado newest:', new Date(sorted[0].time).toISOString());
}
const hp = j?.hyperliquid?.funding?.payments || [];
console.log('hl payments:', hp.length);
if (hp.length) {
  const sorted = [...hp].sort((a,b) => b.time - a.time);
  console.log('hl newest:', new Date(sorted[0].time).toISOString());
}