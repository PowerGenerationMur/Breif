// Puts the app on Cloudflare Pages, and makes the project the first time. Used by .github/workflows/site.yml.
// "node tools/site.mjs folder" only gathers the files, to look at them here.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, NAME = 'brief-iq' } = process.env, OUT = '_site';
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT); cpSync('site', OUT, { recursive: true });
for (const f of ['index.html', 'sw.js', 'data.json', 'Brief.apk', 'icon.png', 'f']) cpSync(f, OUT + '/' + f, { recursive: true });
{ // new.json: the last three sessions alone, for phones that already have the ones before
  const d = JSON.parse(readFileSync('data.json')), ses = d.ses.slice(-4), fresh = ses.slice(1), rows = a => a.filter(r => fresh.includes(r[0])), px = {}, co = {}, day = {};
  for (const y in d.px) { const r = rows(d.px[y]); if (r.length) { px[y] = r; if (fresh.includes(d.px[y][0][0]) && d.co[y]) co[y] = d.co[y] } }
  for (const s of fresh) if (d.day[s]) day[s] = d.day[s];
  writeFileSync(OUT + '/new.json', JSON.stringify({ ses, ix: rows(d.ix), px, co, day }));
}
if (process.argv[2] === 'folder') process.exit();
if (!token) { console.log('::notice::The secret CLOUDFLARE_API_TOKEN is missing, so there is nothing to do yet.'); process.exit() }
const api = async (path, body) => {
  const r = await fetch('https://api.cloudflare.com/client/v4/' + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000) }), x = await r.json();
  if (!x.success) throw Object.assign(Error(`${path.replace(/[0-9a-f]{32}/g, '…')}: HTTP ${r.status} ${JSON.stringify(x.errors)}`), { status: r.status }); return x.result;
};
const at = `accounts/${account}/pages/projects`; // a token for Pages alone cannot look the account up, so site.yml names it
const project = await api(at + '/' + NAME).catch(e => { if (e.status !== 404) throw e; return api(at, { name: NAME, production_branch: 'main' }) });
const base = `https://${project.subdomain}/`, get = OUT + '/get.html';
writeFileSync(get, readFileSync(get, 'utf8').replace('og:image" content="', '$&' + base)); // WhatsApp and Telegram want the whole address of the picture
execFileSync('npx', ['--yes', 'wrangler@4.177.0', 'pages', 'deploy', OUT, '--project-name=' + NAME, '--branch=main', '--commit-dirty=true'], { stdio: 'inherit', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: account } });
console.log('::notice::Brief is at ' + base);
// What the address serves must be what we just sent, byte for byte.
let bad = 0;
for (const [path, file] of [['', 'index.html'], ['data.json', 'data.json'], ['get', 'get.html'], ['sw.js', 'sw.js'], ['new.json', 'new.json'], ['Brief.apk', 'Brief.apk']]) {
  const want = readFileSync(OUT + '/' + file); let ok, r;
  for (let i = 0; i < 12 && !ok; i++) { if (i) await new Promise(x => setTimeout(x, 10000)); try { r = await fetch(base + path); ok = r.ok && want.equals(Buffer.from(await r.arrayBuffer())) } catch { } }
  console.log(ok ? 'ok  ' : 'BAD ', path || '/', r?.status); if (!ok) bad++;
}
// The accounts service must answer, and must refuse someone who is not signed in. wrangler.toml joins its database.
for (let i = 0, r; ; i++) { r = await fetch(base + 'api/data', { headers: { authorization: 'Bearer ' + '0'.repeat(64) } }).catch(() => null); const good = r?.status === 401 && (await r.json()).e === 'out'; if (good || i > 8) { console.log(good ? 'ok  ' : 'BAD ', 'api', r?.status); if (!good) bad++; break } await new Promise(x => setTimeout(x, 8000)) }
// Brief Bot must answer. This question is answered from the data alone, so it uses none of the free AI allowance.
for (let i = 0, r, t; ; i++) { r = await fetch(base + 'api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: 'bank prices', h: [], l: 'en', d: 'release-check' }) }).catch(() => null); t = r?.ok ? (await r.json()).t || '' : ''; const good = /Bank of Baghdad: \d/.test(t); if (good || i > 5) { console.log(good ? 'ok  ' : 'BAD ', 'bot', r?.status); if (!good) bad++; break } await new Promise(x => setTimeout(x, 8000)) }
process.exit(bad ? 1 : 0);
