// Watching: someone without a seat sees the table but never a hand, gets no controls, and changes nothing for the players.
'use strict';
process.env.PIN_SPEED = '0.002';
const assert = require('assert');
const { Table } = require('../game');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const A = 'aaaaaaaaaaaaaaaaaaaa', W = 'wwwwwwwwwwwwwwwwwwww';
  const t = new Table(() => {});
  t.isOnline = i => !!(t.seats[i] && !t.seats[i].cpu);
  assert.strictEqual(t.view(W, true).game, null, 'nothing to watch before a game');
  t.checkIn(A, 0, 'Lance'); t.fillCpu(); t.dealForPartners();
  for (let i = 0; i < 200 && !(t.draw && t.draw.done); i++) await sleep(5);
  t.startGame();
  const ids = new Set(t.G.hands.flat().map(c => c.id));
  for (let i = 0; i < 2000 && t.G.phase !== 'done'; i++) {
    const v = t.view(W, true);
    assert.ok(v.game && v.game.watch, 'watch view');
    assert.strictEqual(v.lobby.you, null, 'watcher has no seat');
    assert.deepStrictEqual(v.game.hand, [], 'no hand');
    assert.deepStrictEqual(v.game.legal, [], 'no plays');
    assert.strictEqual(v.game.needYou, null);
    if (v.game.phase !== 'done') assert.strictEqual(v.game.orig, null, 'no dealt hands before the hand ends');
    assert.strictEqual(t.view(W, false).game, null, 'not watching: no table');
    // actions from a watcher do nothing
    const seq = t.G.seq; t.act(W, { t: 'bid', amt: 0 }); t.act(W, { t: 'ready' }); t.act(W, { t: 'endgame' });
    assert.ok(t.G && t.G.seq === seq || t.G.phase !== 'bid', 'watcher cannot act');
    if (t.needs(0)) { const k = t.needs(0); if (k === 'bid') t.act(A, { t: 'bid', amt: 0 }); else if (k === 'trump') t.act(A, { t: 'trump', s: t.trumpChoice(t.G.hands[0]) }); else if (k === 'meld') t.act(A, { t: 'ready' }); else if (k === 'play') t.act(A, { t: 'auto' }); }
    await sleep(5);
  }
  void ids;
  console.log('ok: watching shows no hands and changes nothing');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
