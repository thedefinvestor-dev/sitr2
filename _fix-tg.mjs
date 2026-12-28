// Test multiple ways to get kirbycrypto posts
async function main() {
  // 1. Individual post page meta description
  try {
    const r = await fetch('https://t.me/kirbycrypto/2217', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(10000),
    });
    const html = await r.text();
    const metaDesc = html.match(/<meta\s+property="og:description"\s+content="([^"]+)"/);
    if (metaDesc) {
      console.log('Meta description:', metaDesc[1].slice(0, 300));
    } else {
      console.log('No og:description');
    }
    // Try meta name=description
    const metaDesc2 = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i);
    if (metaDesc2) console.log('Meta name=description:', metaDesc2[1].slice(0, 300));

    // Try title
    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (title) console.log('Page title:', title[1].slice(0, 200));
  } catch (e) { console.log('Post page failed:', e.message); }

  // 2. tg.i-c-a.su RSS proxy
  try {
    const r2 = await fetch('https://tg.i-c-a.su/kirbycrypto/rss', {
      signal: AbortSignal.timeout(10000),
    });
    if (r2.ok) {
      const xml = await r2.text();
      const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
      console.log('\ntg.i-c-a.su items:', items.length);
      items.slice(0, 3).forEach((m, i) => {
        const title = m[1].match(/<title[^>]*>([\s\S]*?)<\/title>/);
        const pubDate = m[1].match(/<pubDate>([^<]+)<\/pubDate>/);
        console.log(` ${i}: ${(title?.[1]||'').slice(0, 80)} | ${pubDate?.[1]||''}`);
      });
    } else {
      console.log('tg.i-c-a.su status:', r2.status);
      const txt = await r2.text();
      console.log('Response:', txt.slice(0, 300));
    }
  } catch (e) { console.log('Proxy failed:', e.message); }

  // 3. Check t.me/s/kirbycrypto with a different User-Agent
  try {
    const r3 = await fetch('https://t.me/s/kirbycrypto', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        'Accept': 'text/html,*/*',
      },
      signal: AbortSignal.timeout(10000),
    });
    const html = await r3.text();
    const blocks = [...html.matchAll(/<div class="tgme_widget_message_wrap[^"]*">([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/g)];
    console.log('\nMobile UA - blocks:', blocks.length);
    // Check last 3 blocks for text
    blocks.slice(-3).forEach((m, i) => {
      const block = m[0];
      const hasText = /tgme_widget_message_text/.test(block);
      const dateMatch = block.match(/datetime="([^"]+)"/);
      console.log(` block ${i}: hasText=${hasText} date=${dateMatch?.[1]||'-'}`);
      if (hasText) {
        const textMatch = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
        if (textMatch) {
          const t = textMatch[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
          console.log(` text: ${t}`);
        }
      }
    });
  } catch (e) { console.log('Mobile UA failed:', e.message); }
}
main();
