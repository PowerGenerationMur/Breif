/* Brief accounts. Runs only for /api/* (see _routes.json); the app itself is plain files.
   The phone turns the password into two keys (600,000 rounds of PBKDF2). One proves who you are and is what arrives here,
   where only a salted hash of it is kept. The other never leaves the phone: it locks the portfolio, so what is stored cannot be read here. */
const DAY = 864e5, KEEP = 180 * DAY, MAX = 200000;
const ORIGINS = ['https://brief-iq.pages.dev', 'https://appassets.androidplatform.net', 'https://powergenerationmur.github.io'];
const B64 = n => new RegExp(`^[A-Za-z0-9_-]{${n}}$`), KEY = B64(43), WRAP = B64(80), BLOB = /^[A-Za-z0-9_-]+$/;
const enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const rnd = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1)); return d === 0 };
const nameOf = s => typeof s === 'string' ? s.normalize('NFKC').trim() : '', okName = s => /^[\p{L}\p{M}\p{N}_.-]{3,24}$/u.test(s) && /\p{L}/u.test(s);
class No extends Error { constructor(status, e, more) { super(e); this.status = status; this.body = { e, ...more } } }

async function handle(req, env, path, ctx) {
  const db = env.DB, now = Date.now(), q = (s, ...v) => db.prepare(s).bind(...v);
  const ip = 'i:' + (await sha(Math.floor(now / DAY) + (req.headers.get('cf-connecting-ip') || ''))).slice(0, 24);
  const count = async (k, ms) => (await q('SELECT count(*) c FROM tries WHERE k=? AND at>?', k, now - ms).first()).c;
  const note = (...k) => db.batch([...k.map(x => q('INSERT INTO tries VALUES (?,?)', x, now)), q('DELETE FROM tries WHERE at<?', now - DAY)]);
  const body = async () => {
    if (+(req.headers.get('content-length') || 0) > MAX + 4000) throw new No(413, 'big');
    const t = await req.text(); if (t.length > MAX + 4000) throw new No(413, 'big');
    try { const o = JSON.parse(t); if (o && typeof o === 'object') return o } catch { } throw new No(400, 'bad');
  };
  const need = (o, f) => { for (const k in f) if (typeof o[k] !== 'string' || !f[k].test(o[k])) throw new No(400, 'bad') };
  const open = async (u, back = 0) => {
    const t = rnd(32);
    await db.batch([q('INSERT INTO sessions VALUES (?,?,?,?)', await sha(t), u, now, back), q('DELETE FROM sessions WHERE u=? AND (at<? OR h NOT IN (SELECT h FROM sessions WHERE u=? ORDER BY at DESC LIMIT 10))', u, now - KEEP, u)]);
    return t;
  };
  const me = async () => {
    const t = (req.headers.get('authorization') || '').replace(/^Bearer /, ''); if (!/^[0-9a-f]{64}$/.test(t)) throw new No(401, 'out');
    const h = await sha(t), s = await q('SELECT s.h,s.at sat,s.back,u.* FROM sessions s JOIN users u ON u.id=s.u WHERE s.h=? AND s.at>?', h, now - KEEP).first(); if (!s) throw new No(401, 'out');
    if (now - s.sat > 7 * DAY) await q('UPDATE sessions SET at=? WHERE h=?', now, h).run(); return s;
  };
  /* Checks a password key or a recovery key. The answer is the same for a wrong key and for a name that does not exist. */
  const prove = async (n, key, col) => {
    const here = 'h:' + n + ip, who = 'u:' + n, m = 15 * 6e4; // few tries from one place, more in all, so a stranger cannot lock someone out easily
    if (await count(here, m) >= 8 || await count(who, m) >= 20 || await count(who, DAY) >= 100 || await count(ip, m) >= 200) throw new No(429, 'slow'); // at most 100 wrong guesses a day for one name, however many addresses try
    const u = await q('SELECT * FROM users WHERE n=?', n).first(), h = await sha((u ? u.salt : 'none') + key);
    if (!u || !same(h, u[col])) { await note(here, who, ip); throw new No(401, 'no') } return u;
  };

  switch (req.method + ' ' + path) {
    case 'POST ask': { // Brief Bot is switched off. Older Android apps still show it, so it answers them with one line and uses no AI.
      let o = {}; try { o = await body() } catch { } const ar = o.l !== 'en', t = ar ? 'Brief Bot متوقف حالياً.' : 'Brief Bot is switched off for now.';
      if (o.s !== 1) return [200, { t }];
      return new Response(JSON.stringify({ l: t }) + '\n' + JSON.stringify({ end: {} }) + '\n', { headers: { 'content-type': 'application/x-ndjson; charset=utf-8' } });
    }
    case 'POST hear': throw new No(410, 'off');
    case 'POST join': {
      const o = await body(), show = nameOf(o.n), n = show.toLowerCase(); need(o, { a: KEY, ra: KEY, k: WRAP, rk: WRAP }); if (!okName(show)) throw new No(400, 'name');
      if (await count('j' + ip, 36e5) >= 60) throw new No(429, 'slow');
      const salt = rnd(16), r = await q('INSERT INTO users (n,show,salt,a,ra,k,rk,at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(n) DO NOTHING RETURNING id', n, show, salt, await sha(salt + o.a), await sha(salt + o.ra), o.k, o.rk, now).first();
      await note('j' + ip); if (!r) throw new No(409, 'taken'); return [201, { t: await open(r.id), n: show }];
    }
    case 'POST in': {
      const o = await body(); need(o, { a: KEY }); const u = await prove(nameOf(o.n).toLowerCase(), o.a, 'a');
      return [200, { t: await open(u.id), n: u.show, k: u.k }];
    }
    case 'POST back': { // with the recovery code; the session may then set a new password for 15 minutes
      const o = await body(); need(o, { ra: KEY }); const u = await prove(nameOf(o.n).toLowerCase(), o.ra, 'ra');
      return [200, { t: await open(u.id, 1), n: u.show, rk: u.rk }];
    }
    case 'POST key': {
      const o = await body(), u = await me(); need(o, { a: KEY, k: WRAP });
      if (!(u.back && now - u.sat < 15 * 6e4)) { need(o, { o: KEY }); await prove(u.n, o.o, 'a') }
      await db.batch([q('UPDATE users SET a=?,k=? WHERE id=?', await sha(u.salt + o.a), o.k, u.id), q('DELETE FROM sessions WHERE u=? AND h<>?', u.id, u.h), q('UPDATE sessions SET back=0 WHERE h=?', u.h)]);
      return [200, {}];
    }
    case 'GET data': {
      const u = await me(), rev = +new URL(req.url).searchParams.get('rev') || 0; return u.rev === rev ? [204] : [200, { rev: u.rev, blob: u.blob }];
    }
    case 'PUT data': {
      const o = await body(), u = await me(); if (!Number.isInteger(o.rev) || typeof o.blob !== 'string' || o.blob.length > MAX || !BLOB.test(o.blob)) throw new No(400, 'bad');
      const r = await q('UPDATE users SET blob=?,rev=rev+1 WHERE id=? AND rev=? RETURNING rev', o.blob, u.id, o.rev).first(); if (r) return [200, { rev: r.rev }];
      const c = await q('SELECT rev,blob FROM users WHERE id=?', u.id).first(); return [409, { e: 'newer', rev: c.rev, blob: c.blob }];
    }
    case 'POST out': { const u = await me(); await q('DELETE FROM sessions WHERE h=?', u.h).run(); return [200, {}] }
    case 'POST gone': {
      const o = await body(), u = await me(); need(o, { a: KEY }); await prove(u.n, o.a, 'a');
      await db.batch([q('DELETE FROM sessions WHERE u=?', u.id), q('DELETE FROM users WHERE id=?', u.id), q('DELETE FROM tries WHERE k=?', 'u:' + u.n)]); return [200, {}];
    }
  }
  throw new No(404, 'none');
}

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url); if (!u.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const o = req.headers.get('origin'), h = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', vary: 'Origin' };
    if (o && (ORIGINS.includes(o) || o === u.origin)) Object.assign(h, { 'access-control-allow-origin': o, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PUT', 'access-control-max-age': '86400' });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    try { const a = await handle(req, env, u.pathname.slice(5), ctx); if (a instanceof Response) { for (const k in h) a.headers.set(k, h[k]); return a } const [status, body] = a; return body ? Response.json(body, { status, headers: h }) : new Response(null, { status, headers: h }) }
    catch (e) { if (e instanceof No) return Response.json(e.body, { status: e.status, headers: h }); console.error(e && e.message); return Response.json({ e: 'down' }, { status: 503, headers: h }) }
  }
};
