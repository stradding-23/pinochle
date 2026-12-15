// After a game: Return to lobby keeps the winning team in their seats as partners, opens the losers' seats, no new jack deal.
'use strict';
process.env.PIN_SPEED = '0.001';
const assert = require('assert');
const { Table } = require('../game');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const A = 'aaaaaaaaaaaaaaaaaaaa', B = 'bbbbbbbbbbbbbbbbbbbb', C = 'cccccccccccccccccccc';
  const t = new Table(() => {});
  t.isOnline = () => true;
  t.checkIn(A, 0, 'Lance'); t.checkIn(B, 1, 'Rita'); t.fillCpu(); t.dealForPartners();
  for (let i = 0; i < 400 && !(t.draw && t.draw.done); i++) await sleep(2);
  t.startGame();
  clearTimeout(t.tm); t.G.phase = 'done'; t.G.over = 1; t.G.score = [180, 262]; // pretend the game just ended, Them (seats 1 and 3) winning
  assert.ok(t.G.over != null, 'game finished');
  const w = t.G.over, winners = [w, w + 2].map(i => t.seats[i].name), last = t.G.dealer;
  const someone = [A, B].find(tk => t.seatOf(tk) >= 0);
  t.act(someone, { t: 'lobby' });
  assert.strictEqual(t.G, null, 'back in the lobby');
  assert.deepStrictEqual([w, w + 2].map(i => t.seats[i] && t.seats[i].name), winners, 'winners keep their seats');
  assert.ok(!t.seats[1 - w] && !t.seats[3 - w], 'losers seats open');
  assert.ok(t.draw && t.draw.done && t.draw.keep, 'no new deal needed');
  const open = t.seats.findIndex(s => !s);
  assert.strictEqual(t.checkIn(C, open, 'Dana'), null);
  assert.ok(t.draw && t.draw.keep, 'still no deal after someone sits');
  t.fillCpu(); t.startGame();
  assert.ok(t.G, 'new game started');
  assert.deepStrictEqual([w, w + 2].map(i => t.G.names[i]), winners, 'winners still partners in the same seats');
  assert.strictEqual(t.G.dealer, (last + 1) % 4, 'deal keeps going round');
  console.log('ok: return to lobby keeps the winners');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
