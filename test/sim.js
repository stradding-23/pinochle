// Plays whole games on the table engine: two people (who just follow the rules) and two computers.
// Checks the rules hold up and that nobody's view shows another player's hand. Run: npm test
'use strict';
process.env.PIN_SPEED = process.env.PIN_SPEED || '0.002';
const assert = require('assert');
const { Table } = require('../game');
const PE = require('../public/engine');

const GAMES = +process.argv[2] || 3;
let hands = 0, records = [];
function runGame(n) {
  return new Promise((resolve, reject) => {
    const t = new Table(() => setImmediate(tick));
    t.isOnline = i => !!(t.seats[i] && !t.seats[i].cpu);
    t.onHand = r => records.push(r);
    const A = 'aaaaaaaaaaaaaaaaaaaa', B = 'bbbbbbbbbbbbbbbbbbbb';
    assert.strictEqual(t.checkIn(A, 0, 'Lance'), null);
    assert.strictEqual(t.checkIn(B, 1, 'Rita'), null);
    assert.ok(t.checkIn('cccccccccccccccccccc', 2, 'lance'), 'duplicate name refused');
    t.fillCpu();
    t.dealForPartners();
    let lastSeq = null, done = false, guard = 0;
    function tick() {
      if (done) return;
      if (++guard > 200000) { done = true; return reject(new Error('stuck')); }
      if (!t.G) { if (t.draw && t.draw.done) t.startGame(); return; }
      const G = t.G;
      for (const tok of [A, B]) {
        const v = t.view(tok).game, me = t.seatOf(tok);
        // privacy: my view holds my own hand only; others only as counts
        const json = JSON.stringify(v);
        for (let q = 0; q < 4; q++) if (q !== me && G.phase !== 'done') for (const c of G.hands[q]) assert.ok(!json.includes(`"id":${c.id},`) || v.hand.some(x => x.id === c.id) || v.trick.some(x => x.c.id === c.id) || (v.last || []).some(x => x.c.id === c.id) || (v.shown || []).some(m => m.cards.some(x => x.id === c.id)), 'leak');
        if (G.phase === 'bid' && G.bid.turn === me) { const ch = t.bidChoice(me).a; t.act(tok, { t: 'bid', amt: ch }); return; }
        if (G.phase === 'trump' && G.bidder === me) { const s = PE.SU.find(s => PE.hasMar(G.hands[me], s)); t.act(tok, { t: 'trump', s: s || null }); return; }
        if (G.phase === 'play' && G.turn === me && !G.lock && v.legal.length) { t.act(tok, { t: 'play', id: v.legal[0] }); return; }
        if ((G.phase === 'meld' || G.phase === 'done') && !G.ready[me]) {
          if (G.phase === 'done' && G.seq !== lastSeq) {
            lastSeq = G.seq; hands++;
            if (G.result.res !== 'Set, no marriage') { assert.strictEqual(G.cnt[0] + G.cnt[1], 50, 'counters total 50'); assert.strictEqual(G.played.length, 20); }
            if (G.over != null) { done = true; console.log(`game ${n}: ${G.hist.length} hands, final ${G.score.join(' to ')}`); return resolve(); }
          }
          t.act(tok, { t: 'ready' }); return;
        }
      }
    }
    tick();
  });
}
(async () => {
  for (let i = 1; i <= GAMES; i++) await runGame(i);
  assert.ok(records.length === hands, 'one record per hand');
  JSON.stringify(records);
  console.log(`ok: ${GAMES} games, ${hands} hands, ${records.length} hand records`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
