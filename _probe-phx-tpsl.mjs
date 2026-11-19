import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const API = 'https://perp-api.phoenix.trade';
const WALLET = 'CGaEruAqdYNMuALnfNQufKFVvpKUxFK196cFYrSeXwt4';
const OUT = 'D:\\sitr2\\_probe_out.txt';
const out = [];
const save = () => { try { writeFileSync(OUT, out.join('\n'), 'utf8'); } catch (e) { try { writeFileSync(join(tmpdir(), 'phx_tpsl.txt'), out.join('\n'), 'utf8'); } catch (_) {} } };

async function main() {
  out.push('probe started ' + new Date().toISOString());
  save();
  // 1. Markets meta for VVV
  const marketsRes = await fetch(API + '/v1/view/exchange/markets');
  const marketsData = await marketsRes.json();
  const markets = Array.isArray(marketsData?.markets) ? marketsData.markets : (Array.isArray(marketsData) ? marketsData : []);
  out.push('markets status=' + marketsRes.status + ' count=' + markets.length);
  for (const m of markets) {
    const sym = String(m.symbol || m.marketSymbol || '');
    if (!/VVV|MON|SKY|SOL/i.test(sym)) continue;
    out.push(JSON.stringify({
      symbol: m.symbol,
      marketSymbol: m.marketSymbol,
      tickSize: m.tickSize,
      tick_size: m.tick_size,
      baseLotsDecimals: m.baseLotsDecimals,
      base_lots_decimals: m.base_lots_decimals,
      quoteLotsDecimals: m.quoteLotsDecimals,
      priceDecimals: m.priceDecimals,
      markPrice: m.markPrice,
      minOrderSize: m.minOrderSize,
    }));
  }

  // 2. Trader state for the wallet — ALL positions with triggers, compare conversions
  const stateRes = await fetch(API + '/v1/trader/state/' + WALLET);
  const stateData = await stateRes.json();
  out.push('trader state status=' + stateRes.status);
  const subs = stateData?.snapshot?.subaccounts || [];
  const tickBySymbol = {};
  for (const m of markets) tickBySymbol[String(m.symbol || '')] = Number(m.tickSize ?? m.tick_size ?? 0);
  for (const sub of subs) {
    for (const pos of sub.positions || []) {
      const sym = String(pos.symbol || '');
      const entryTicks = Number(pos.entryPriceTicks);
      const entryUsd = Number(pos.entryPriceUsd);
      const derivedDiv = (Number.isFinite(entryTicks) && entryTicks !== 0 && Number.isFinite(entryUsd) && entryUsd > 0)
        ? entryTicks / entryUsd
        : null;
      const mktTick = tickBySymbol[sym];
      const triggers = [...(pos.takeProfitTriggers || []), ...(pos.stopLossTriggers || [])];
      if (!triggers.length) continue;
      out.push(`--- ${sym} ---`);
      out.push(`  marketTickSize=${mktTick} entryTicks=${entryTicks} entryUsd=${entryUsd} derivedDivisor=${derivedDiv != null ? derivedDiv.toFixed(2) : 'n/a'}`);
      for (const t of triggers) {
        const ticks = Number(t?.trigger?.triggerPriceTicks ?? t?.triggerPriceTicks);
        if (!Number.isFinite(ticks)) continue;
        const viaMarket = mktTick ? ticks / mktTick : null;
        const viaDerived = derivedDiv ? ticks / derivedDiv : null;
        out.push(`  ${t?.stopLossId ? 'SL' : 'TP'} ticks=${ticks} viaMarketTick=${viaMarket != null ? viaMarket.toFixed(4) : 'n/a'} viaEntryDerived=${viaDerived != null ? viaDerived.toFixed(4) : 'n/a'} exec=${t?.trigger?.executionPriceTicks}`);
      }
    }
  }

  save();
}
main().catch((e) => { out.push('ERR: ' + e.message); save(); });
