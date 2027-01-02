// Checks the portfolio sums in index.html (average cost, fees, gains on sales, trades with no date). Run: node tools/test_portfolio.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const js = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const i = js.indexOf('function Bt(e){'); let d = 0, j = i;
for (; j < js.length; j++) { if (js[j] === '{') d++; else if (js[j] === '}' && --d === 0) break }
const Bt = new Function('As', js.slice(i, j + 1) + ';return Bt')(() => Object.create(null));
const t = (sym, side, qty, price, fee = 0, date = '') => ({ sym, side, qty, price, fee, date });
// buy 1,000 at 10 with 50 fee, buy 1,000 at 12 with 60 fee, sell 500 at 13 with 30 fee
let p = Bt([t('A', 'buy', 1000, 10, 50, '2026-12-01'), t('A', 'buy', 1000, 12, 60, '2026-12-02'), t('A', 'sell', 500, 13, 30, '2026-12-03')]).A;
assert.equal(p.q, 1500); assert.ok(Math.abs(p.cost - 22110 * 0.75) < 1e-9); assert.ok(Math.abs(p.real - (6500 - 30 - 500 * 22110 / 2000)) < 1e-9); assert.equal(p.bad, 0);
// a sale recorded with no date after its buy is not counted before the buy
p = Bt([t('B', 'buy', 100, 5, 0, '2026-12-10'), t('B', 'sell', 100, 6)]).B;
assert.equal(p.bad, 0); assert.ok(Math.abs(p.real - 100) < 1e-9); assert.equal(p.q, 0);
// selling more than held is flagged
p = Bt([t('C', 'buy', 10, 1, 0, '2026-12-10'), t('C', 'sell', 20, 1, 0, '2026-12-11')]).C;
assert.equal(p.bad, 1);
// an old holding with no date still comes first
p = Bt([t('D', 'buy', 10, 2), t('D', 'sell', 5, 3, 0, '2026-12-11')]).D;
assert.equal(p.bad, 0); assert.equal(p.q, 5);
console.log('portfolio sums: all checks passed');
