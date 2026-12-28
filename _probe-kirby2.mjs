// Probe t.me/s/kirbycrypto for post 2217 content
async function main() {
  // 1. Try RSSHub
  try {
    const r1 = await fetch('https://rsshub.app/telegram/channel/kirbycrypto', {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10000),
    });
    const xml = await r1.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
    console.log('RSSHub items:', items.length);
    items.slice(0, 3).forEach((m, i) => {
      const title = m[1].match(/<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>/);
      const desc = m[1].match(/<description><!\[CDATA\[([\s\S]*?)\]\]><\/description>/);
      const d = m[1].match(/<pubDate>([^<]+)<\/pubDate>/);
      console.log(` ${i}: title=${(title?.[1]||'').slice(0,60)} date=${d?.[1]||''} descLen=${(desc?.[1]||'').length}`);
    });
  } catch(e) { console.log('RSSHub failed:', e.message); }

  // 2. Try channel page for post 2217
  try {
    const r2 = await fetch('https://t.me/kirbycrypto/2217', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(10000),
    });
    const html = await r2.text();
    // Look for any meaningful text on the page
    const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    if (body) {
      // Strip all tags, decode entities, check for content
      const text = body[1].replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch { return ''; }})
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();
      console.log('\nPost page plain text (500):', text.slice(0, 500));
    }
  } catch(e) { console.log('Post page failed:', e.message); }
}
main();