// Probe individual TG post to see its HTML structure
async function main() {
  const url = 'https://t.me/kirbycrypto/2217';
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const html = await r.text();
  console.log('HTML length:', html.length);
  const m = html.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
  if (m) {
    const t = m[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
    console.log('TEXT FOUND:', t);
  } else {
    console.log('Has "Please open Telegram":', html.includes('Please open Telegram'));
    const idx = html.indexOf('tgme_widget_message_text');
    console.log('textDiv idx:', idx);
    // Search for any text content
    const bodyIdx = html.indexOf('<body');
    const bodyEnd = html.indexOf('</body>');
    const body = html.slice(bodyIdx, bodyEnd).replace(/\s+/g, ' ').trim().slice(0, 2000);
    console.log('BODY:', body);
  }
}
main().catch(e => console.error('ERR:', e.message));