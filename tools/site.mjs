// Puts the app on Cloudflare Pages, and makes the project the first time. Used by .github/workflows/site.yml.
// "node tools/site.mjs folder" only gathers the files, to look at them here.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const { CLOUDFLARE_API_TOKEN: token, NAME = 'brief-iq' } = process.env, OUT = '_site';
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT); cpSync('site', OUT, { recursive: true });
for (const f of ['index.html', 'sw.js', 'data.json', 'Brief.apk']) cpSync(f, OUT + '/' + f);
if (process.argv[2] === 'folder') process.exit();
if (!token) { console.log('::notice::The secret CLOUDFLARE_API_TOKEN is missing, so there is nothing to do yet.'); process.exit() }
const api = async (path, body) => {
  const r = await fetch('https://api.cloudflare.com/client/v4/' + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000) }), x = await r.json();
  if (!x.success) throw Object.assign(Error(`${path.replace(/[0-9a-f]{32}/g, '…')}: HTTP ${r.status} ${JSON.stringify(x.errors)}`), { status: r.status }); return x.result;
};
const accounts = await api('accounts'); if (accounts.length !== 1) throw Error(`the token reaches ${accounts.length} accounts, and must reach one`);
const at = `accounts/${accounts[0].id}/pages/projects`; console.log('::add-mask::' + accounts[0].id);
const project = await api(at + '/' + NAME).catch(e => { if (e.status !== 404) throw e; return api(at, { name: NAME, production_branch: 'main' }) });
const base = `https://${project.subdomain}/`, get = OUT + '/get.html';
writeFileSync(get, readFileSync(get, 'utf8').replace('og:image" content="', '$&' + base)); // WhatsApp and Telegram want the whole address of the picture
execFileSync('npx', ['--yes', 'wrangler@4.177.0', 'pages', 'deploy', OUT, '--project-name=' + NAME, '--branch=main', '--commit-dirty=true'], { stdio: 'inherit', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: accounts[0].id } });
console.log('::notice::Brief is at ' + base);
// What the address serves must be what we just sent, byte for byte.
let bad = 0;
for (const [path, file] of [['', 'index.html'], ['data.json', 'data.json'], ['get', 'get.html'], ['sw.js', 'sw.js'], ['Brief.apk', 'Brief.apk']]) {
  const want = readFileSync(OUT + '/' + file); let ok, r;
  for (let i = 0; i < 12 && !ok; i++) { if (i) await new Promise(x => setTimeout(x, 10000)); try { r = await fetch(base + path); ok = r.ok && want.equals(Buffer.from(await r.arrayBuffer())) } catch { } }
  console.log(ok ? 'ok  ' : 'BAD ', path || '/', r?.status); if (!ok) bad++;
}
process.exit(bad ? 1 : 0);
