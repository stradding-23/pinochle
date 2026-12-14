// Someone gone too long: after GONE_MS waiting on them, others can let a computer play their seat; they take it back by doing anything.
// A table nobody touched for STALE_MS starts fresh. Run: node test/away.js
'use strict';
process.env.PIN_SPEED = '0.002';
process.env.GONE_MS = '300';
process.env.STALE_MS = '100000';
const assert = require('assert');
const { Table } = require('../game');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const A = 'aaaaaaaaaaaaaaaaaaaa', B = 'bbbbbbbbbbbbbbbbbbbb';
  const t = new Table(() => {});
  t.isOnline = i => !!(t.seats[i] && !t.seats[i].cpu); // both pages stay open (like a page left in the background)
  t.checkIn(A, 0, 'Lance'); t.checkIn(B, 1, 'Rita'); t.fillCpu();
  t.dealForPartners();
  for (let i = 0; i < 200 && !(t.draw && t.draw.done); i++) await sleep(5);
  t.startGame();
  let who = -1;
  for (let i = 0; i < 400; i++) { who = [0, 1, 2, 3].find(p => t.needs(p)); if (who != null && who >= 0) break; await sleep(5); }
  assert.ok(who >= 0, 'the game waits on a person');
  const tok = t.seats[who].token, other = tok === A ? B : A;
  assert.ok(!t.isGone(who), 'not gone right away');
  t.act(other, { t: 'sub', seat: who });
  assert.ok(!t.seats[who].sub, 'too soon to hand the seat to a computer');
  await sleep(400);
  assert.ok(t.isGone(who), 'gone after waiting');
  assert.ok(t.view(other).game.kind.some(k => k.gone && k.seat === who), 'others see it');
  t.act(other, { t: 'sub', seat: who });
  assert.ok(t.seats[who].sub, 'a computer plays for them');
  for (let i = 0; i < 400 && t.needs(who) == null && t.G.seq < 3; i++) await sleep(5);
  t.act(tok, { t: 'back' });
  assert.ok(!t.seats[who].sub, 'they take their seat back');
  // stale table: nothing done for longer than STALE_MS -> fresh table on the next connection
  t.lastAct = Date.now() - 200000; t.connect(-1);
  assert.ok(!t.G && t.seats.every(s => !s), 'stale table cleared');
  // and a saved stale table loads empty
  const u = new Table(() => {}); u.load({ v: 1, at: Date.now() - 200000, seats: [{ name: 'X', cpu: false, token: A, sub: false }, null, null, null], order: [0], G: null });
  assert.ok(u.seats.every(s => !s), 'stale saved table loads empty');
  console.log('ok: away seats and stale reset');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
