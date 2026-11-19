import { writeFileSync } from 'node:fs';
const out = [];
const base = 'https://testedefi1.vercel.app';
// 1. index.html markers
const html = await (await fetch(base + '/', { cache: 'no-store' })).text();
out.push('index len=' + html.length);
out.push('  lighterInput=' + html.includes('perpsLighterWallet'));
out.push('  lighterVenueLabel=' + html.includes("lighter: 'Lighter',"));
out.push('  lighterPaymentsSource=' + html.includes('lighter: data?.lighter?.funding?.payments'));
// 2. lib asset check (lighter-perps is server-side; verify via API instead)
// 3. Live API with lighter wallet: check state + rateSpread lighter keys
const url = base + '/api/perps?wallet=0x523c4fD04438aAB5e96CADCcDC92c855390Fb459&nado=0x523c4fD04438aAB5e96CADCcDC92c855390Fb459&grvt=4860249204328359&phoenix=CGaEruAqdYNMuALnfNQufKFVvpKUxFK196cFYrSeXwt4&lighter=0x523c4fD04438aAB5e96CADCcDC92c855390Fb459&days=52&force=1';
const res = await fetch(url, { cache: 'no-store' });
const j = await res.json();
out.push('perps status=' + res.status);
out.push('  lighter state: accountValue=' + (j.lighter?.state?.accountValue ?? 'none') + ' positions=' + (j.lighter?.state?.positions || []).length + ' error=' + (j.lighter?.state?.error || 'none'));
for (const p of (j.lighter?.state?.positions || [])) out.push('  pos ' + JSON.stringify({ symbol: p.symbol, size: p.size, mark: p.markPx }));
const vvvRow = (j.rateSpread || []).find(r => String(r.symbol).toUpperCase() === 'VVV');
out.push('  rateSpread VVV lighter8h=' + (vvvRow?.lighter8h ?? 'none') + ' lighterHourly=' + (vvvRow?.lighterHourly ?? 'none'));
out.push('  summary lighterAccountValue=' + (j.summary?.lighterAccountValue ?? 'none') + ' lighterConfigured=' + (j.summary?.lighterConfigured ?? 'none') + ' lighterError=' + (j.summary?.lighterError ?? 'none'));
out.push('  equityNow.lighter=' + (j.equityNow?.lighter ?? 'none') + ' total=' + (j.equityNow?.total ?? 'none'));
writeFileSync('D:/sitr2/_vd_lighter2.txt', out.join('\n'), 'utf8');
console.log('wrote');
