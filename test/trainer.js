// Trainer: one person plays random legal cards (plenty of mistakes) with three computers.
// Checks mistakes are found, costs stay hidden until the hand is over, and totals add up. Run: npm test
'use strict';
process.env.PIN_SPEED = process.env.PIN_SPEED || '0.002';
const assert = require('assert');
const { Table } = require('../game');
const PE = require('../public/engine');

const A = 'aaaaaaaaaaaaaaaaaaaa', HANDS = 6;
const t = new Table(() => setImmediate(tick));
t.isOnline = i => !!(t.seats[i] && !t.seats[i].cpu);
t.checkIn(A, 0, 'Lance'); t.fillCpu(); t.dealForPartners();
let hands = 0, slips = 0, last = null, done = false;
function tick() {
  if (done) return;
  if (!t.G) { if (t.draw && t.draw.done) t.startGame(); return; }
  const G = t.G, me = t.seatOf(A), v = t.view(A).game, tr = v.trainer;
  assert.ok(tr, 'trainer view for a person');
  if (G.phase !== 'done') {
    assert.ok(tr.slips.every(x => x.cost === null), 'no costs before the hand ends');
    assert.strictEqual(tr.slips.length, G.tr[me].filter(x => !x.late).length, 'play-out-only mistakes hidden until the end');
  }
  if (G.phase === 'bid' && G.bid.turn === me) { const ch = t.bidChoice(me).a; t.act(A, { t: 'bid', amt: hands % 2 && ch ? 0 : ch }); return; }
  if (G.phase === 'trump' && G.bidder === me) { const s = PE.SU.filter(s => PE.hasMar(G.hands[me], s)).pop(); t.act(A, { t: 'trump', s: s || null }); return; }
  if (G.phase === 'play' && G.turn === me && !G.lock && v.legal.length) { t.act(A, { t: 'play', id: v.legal[Math.floor(Math.random() * v.legal.length)] }); return; }
  if (G.phase === 'done' && G.seq !== last) {
    last = G.seq; hands++; slips += tr.slips.length;
    assert.ok(tr.slips.every(x => Number.isInteger(x.cost) && x.cost >= 0), 'costs shown after the hand');
    assert.ok(tr.lost <= tr.sum, 'total capped');
    if (G.result.res !== 'Set, no marriage') { assert.ok(tr.exp && tr.taken === G.result.d[me % 2], 'taken = hand score ' + JSON.stringify([tr.taken, G.result, !!tr.exp, G.phase])); assert.ok(tr.comp, 'computer baseline'); }
    if (hands >= HANDS || G.over != null) { done = true; assert.ok(slips > 0, 'random play makes mistakes'); console.log(`ok: trainer, ${hands} hands, ${slips} mistakes found`); process.exit(0); }
  }
  if ((G.phase === 'meld' || G.phase === 'done') && !G.ready[me]) t.act(A, { t: 'ready' });
}
setTimeout(() => { if (!done) { console.error('trainer test stuck'); process.exit(1); } }, 120000);
