/* Brief accounts. Runs only for /api/* (see _routes.json); the app itself is plain files.
   The phone turns the password into two keys (600,000 rounds of PBKDF2). One proves who you are and is what arrives here,
   where only a salted hash of it is kept. The other never leaves the phone: it locks the portfolio, so what is stored cannot be read here. */
import { learn, ground, prompt, direct, writer } from './bot.mjs';
import { wants, look } from './out.mjs';
const DAY = 864e5, KEEP = 180 * DAY, MAX = 200000;
const ORIGINS = ['https://brief-iq.pages.dev', 'https://appassets.androidplatform.net', 'https://powergenerationmur.github.io'];
const B64 = n => new RegExp(`^[A-Za-z0-9_-]{${n}}$`), KEY = B64(43), WRAP = B64(80), BLOB = /^[A-Za-z0-9_-]+$/;
const enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const rnd = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1)); return d === 0 };
const nameOf = s => typeof s === 'string' ? s.normalize('NFKC').trim() : '', okName = s => /^[\p{L}\p{M}\p{N}_.-]{3,24}$/u.test(s) && /\p{L}/u.test(s);
class No extends Error { constructor(status, e, more) { super(e); this.status = status; this.body = { e, ...more } } }

/* Brief Bot. Workers AI answers on Cloudflare's own computers, keeps nothing and learns nothing from what it is sent.
   We do not keep the questions either: only a count for the day, against a code made from the address. */
const MIND = ['@cf/google/gemma-4-26b-a4b-it', '@cf/openai/gpt-oss-120b'], EAR = '@cf/openai/whisper-large-v3-turbo';
let BOOK = null; // the facts, kept in memory for ten minutes
async function book(env, origin) {
  if (BOOK && Date.now() - BOOK.at < 6e5) return BOOK.i; const g = async f => { const r = await env.ASSETS.fetch(new Request(origin + '/' + f)); if (!r.ok) throw Error(f + ' ' + r.status); return r.json() };
  const [k, d] = await Promise.all([g('bot.json'), g('data.json')]); BOOK = { at: Date.now(), i: learn(k, d) }; return BOOK.i;
}
const within = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(Error('too slow')), ms) })]).finally(() => clearTimeout(t)) };
/* a model's answer, line by line, as it is being written */
async function* speak(env, m, messages) {
  const r = await env.AI.run(m, { messages, stream: true, max_completion_tokens: 1500, temperature: .2, chat_template_kwargs: { enable_thinking: false }, ...(m.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}) });
  let buf = '', text = ''; const dec = new TextDecoder();
  if (!(r instanceof ReadableStream)) { yield* String(r?.choices?.[0]?.message?.content ?? r?.response ?? '').split('\n'); return }
  const rd = r.getReader(); try {
    for (; ;) {
      const { done, value } = await rd.read(); buf += done ? '\n' : dec.decode(value, { stream: true }); const parts = buf.split('\n'); buf = parts.pop();
      for (const p of parts) { const d = p.startsWith('data:') ? p.slice(5).trim() : ''; if (!d || d === '[DONE]') continue; let o; try { o = JSON.parse(d) } catch { continue } text += o.choices?.[0]?.delta?.content ?? (o.choices ? '' : o.response) ?? ''; const l = text.split('\n'); text = l.pop(); yield* l }
      if (done) break;
    }
  } finally { rd.cancel().catch(() => { }) } if (text) yield text;
}
const spent = e => /neurons|allocation|4006|daily free/i.test(String(e?.message || e));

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
    if (await count(here, m) >= 8 || await count(who, m) >= 60 || await count(ip, m) >= 200) throw new No(429, 'slow');
    const u = await q('SELECT * FROM users WHERE n=?', n).first(), h = await sha((u ? u.salt : 'none') + key);
    if (!u || !same(h, u[col])) { await note(here, who, ip); throw new No(401, 'no') } return u;
  };

  /* a fair share for each phone, a wider one for each address (many phones in Iraq share one), and one for everybody */
  const turn = async d => {
    const who = 'd:' + (await sha(Math.floor(now / DAY) + String(d || '').slice(0, 40))).slice(0, 24), at = 'a' + ip, r = await q('SELECT (SELECT count(*) FROM tries WHERE k=?) d,(SELECT count(*) FROM tries WHERE k=? AND at>?) m,(SELECT count(*) FROM tries WHERE k=?) a', who, at, now - 6e4, at).first();
    if (r.m >= 20 || r.a >= 400) throw new No(429, 'slow'); if (r.d >= 60) throw new No(429, 'enough'); await note(who, at);
  };

  switch (req.method + ' ' + path) {
    case 'POST ask': {
      const o = await body(), s = String(o.q || '').normalize('NFKC').replace(/\s+/g, ' ').trim(); if (!s || s.length > 500 || !env.AI) throw new No(400, 'bad');
      const hist = (Array.isArray(o.h) ? o.h : []).slice(-4).filter(x => x && (x.r === 'u' || x.r === 'b') && typeof x.t === 'string').map(x => ({ r: x.r, t: x.t.slice(0, 900) }));
      await turn(o.d); const I = await book(env, new URL(req.url).origin), ar = /[\u0600-\u06ff]/.test(s) || (o.l === 'ar' && !/[a-z]{3}/i.test(s)), g = ground(I, s, hist, now, ar);
      const now0 = direct(I, g, s, ar); if (now0) return [200, now0];
      { const x = await look(I, wants(g, s, ar), fetch); g.F.unshift(...x.filter(f => !f.t.includes('Wikipedia'))); g.F.push(...x.filter(f => f.t.includes('Wikipedia'))); if (x.some(f => !f.t.includes('Wikipedia'))) g.strict = true } const msgs = prompt(I, g, s, hist, ar);
      /* a second model starts if the first is slow or fails; the one that speaks first goes on */
      const say = async show => {
        let full = false; const W = writer(I, g, s, hist, ar), start = async m => { const it = speak(env, m, msgs); try { for (; ;) { const x = await it.next(); if (x.done) throw Error('empty answer'); if (x.value.trim()) return { it, first: x.value } } } catch (e) { console.error('bot', m, String(e?.message).slice(0, 200)); if (spent(e)) full = true; throw e } };
        const one = within(start(MIND[0]), 25000), late = new Promise((ok, no) => { const t = setTimeout(ok, 9000); one.then(() => { clearTimeout(t); no(Error('not needed')) }, () => { clearTimeout(t); full ? no(Error('full')) : ok() }) });
        let a; try { a = await Promise.any([one, late.then(() => within(start(MIND[1]), 20000))]) } catch { throw new No(503, full ? 'full' : 'down') }
        const put = async l => { const t = W.feed(l); if (t) await show(t) }; await put(a.first);
        try { for (; ;) { const x = await within(a.it.next(), 15000); if (x.done) break; await put(x.value) } } catch (e) { console.error('bot stopped', String(e?.message).slice(0, 120)); if (!W.out.length) throw new No(503, 'down') }
        const had = W.out.length, end = W.end(); if (W.out.length > had) await show(W.out[had]); if (!W.out.length) throw new No(503, 'down'); return { t: W.out.join('\n'), ...end };
      };
      if (o.s !== 1) return [200, await say(async () => { })];
      const { readable, writable } = new TransformStream(), wr = writable.getWriter(), send = x => wr.write(enc.encode(JSON.stringify(x) + '\n'));
      ctx.waitUntil(say(l => send({ l })).then(({ t, ...end }) => send({ end })).catch(e => { if (!(e instanceof No)) console.error('bot', e?.message); return send({ e: e instanceof No ? e.message : 'down' }) }).catch(() => { }).finally(() => wr.close().catch(() => { })));
      return new Response(readable, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8' } });
    }
    case 'POST hear': { // a few seconds of speech in, its words out; the sound is not kept
      const len = +(req.headers.get('content-length') || 0), u = new URL(req.url).searchParams; if (len > 1100000 || !env.AI) throw new No(413, 'big'); const b = new Uint8Array(await req.arrayBuffer());
      if (b.length < 4000 || b.length > 1100000 || String.fromCharCode(...b.slice(0, 4)) !== 'RIFF') throw new No(400, 'bad'); await turn(u.get('d'));
      let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
      const ar = u.get('l') !== 'en'; let r; try { r = await within(env.AI.run(EAR, { audio: btoa(s), task: 'transcribe', ...(ar ? { language: 'ar' } : {}), vad_filter: true, condition_on_previous_text: false, initial_prompt: ar ? 'سؤال عن سوق العراق للأوراق المالية: شكد سعر سهم آسياسيل، أمواج، مصرف بغداد، مصرف المنصور، بغداد للمشروبات، شنو السيولة، شلون أشتري سهم، الوسيط، العمولة، المؤشر، الدولار.' : 'A question about the Iraq Stock Exchange: Asiacell, Amwaj, Bank of Baghdad, share price, dividend, broker, index, dinar.' }), 25000) }
      catch (e) { console.error('ear', String(e?.message).slice(0, 200)); throw new No(503, spent(e) ? 'full' : 'down') }
      const t = String(r?.text || '').replace(/\s+/g, ' ').trim(); return [200, { t: /نانسي قنقر|اشتركوا في القناة|شكرا للمشاهدة|thanks for watching/i.test(t) ? '' : t.slice(0, 500) }];
    }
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
