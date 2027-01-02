// Opens the built site (node tools/site.mjs folder) in Chrome, page by page, with the headers Cloudflare will send,
// and fails on any script error, any request the security policy blocks, or Brief Bot showing. Pictures go to shots/.
// Run: node tools/site.mjs folder && npm i --no-save playwright && node tools/smoke.mjs
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
const ROOT = '_site', TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const csp = readFileSync(join(ROOT, '_headers'), 'utf8').match(/Content-Security-Policy: (.*)/)[1];
const srv = createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = join(ROOT, p);
  if (!existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404); return r.end() }
  r.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream', 'content-security-policy': csp }); r.end(readFileSync(f));
}).listen(8788);
mkdirSync('shots', { recursive: true });
const b = await chromium.launch({ channel: process.env.CHANNEL || undefined });
let bad = 0;
for (const lang of ['ar', 'en']) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: lang === 'ar' ? 'ar-IQ' : 'en-GB' });
  if (lang === 'en') await ctx.addInitScript(() => localStorage.setItem('brief_lang', 'en'));
  const pg = await ctx.newPage(), errs = [];
  pg.on('pageerror', e => errs.push('error: ' + e.message));
  pg.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()) });
  pg.on('request', q => { if (/\.json/.test(q.url())) console.log('    fetch', q.url()) });
  pg.on('requestfailed', q => errs.push('request failed: ' + q.url() + ' ' + (q.failure() || {}).errorText));
  await pg.exposeFunction('cspHit', v => errs.push('blocked by the security policy: ' + v));
  await pg.addInitScript(() => document.addEventListener('securitypolicyviolation', e => window.cspHit(e.violatedDirective + ' ' + e.blockedURI)));
  await pg.goto('http://localhost:8788/', { waitUntil: 'load' });
  await pg.waitForTimeout(2500);
  for (const x of ['button:has-text("أكمل بلا حساب")', 'button:has-text("Continue without")']) { const e = pg.locator(x); if (await e.count()) await e.first().click().catch(() => { }) }
  await pg.waitForTimeout(1500);
  for (const h of ['overview', 'market', 'stock-TASC', 'stock-AISP', 'stock-BERI', 'shares', 'about', 'privacy', 'sources']) {
    await pg.evaluate(x => { location.hash = x }, h); await pg.waitForTimeout(1200);
    const bot = await pg.evaluate(() => { const e = document.getElementById('bot'); return e && getComputedStyle(e).display !== 'none' });
    if (bot) { errs.push(h + ': Brief Bot shows'); }
    const text = await pg.evaluate(() => document.body.innerText);
    if (/Brief Bot/.test(text)) errs.push(h + ': the words Brief Bot are on the page');
    if (h.startsWith('stock-')) console.log('   ', h, (await pg.evaluate(() => document.getElementById('app').innerText)).replace(/\s+/g, ' ').slice(0, 900));
    await pg.screenshot({ path: `shots/${lang}-${h}.png`, fullPage: true });
    console.log(lang, h, 'ok');
  }
  for (const e of errs.filter(e => !/api\/|status of 404/.test(e))) { console.log('BAD', lang, e); bad++ }
  await ctx.close();
}
await b.close(); srv.close(); process.exit(bad ? 1 : 0);
