// Checks the player rating: a replay of a deal by four computers matches what the computers
// actually scored at a live table, and the leaderboard math holds up. Run: node test/rating.js
'use strict';
process.env.PIN_SPEED = process.env.PIN_SPEED || '0.001';
const assert = require('assert');
const { Table } = require('../game');
const R = require('../rating');

// 1) an all-computer table, played live with timers: replay must give the same hand score every time
function cpuGame(nHands) {
  return new Promise(resolve => {
    const recs = [];
    // nobody is at this table to tap "ready", so move on from meld and from each result ourselves
    const t = new Table(() => setImmediate(() => { const G = t.G; if (!G) return; if (G.phase === 'meld') t.startPlay(); else if (G.phase === 'done' && G.over == null) t.deal(); else if (G.phase === 'done') t.newGame(null); }));
    t.seats = [0, 1, 2, 3].map(i => ({ name: 'Computer ' + (i + 1), cpu: true, token: null, sub: false }));
    t.order = [0, 1, 2, 3];
    t.onHand = r => { recs.push(JSON.parse(JSON.stringify(r))); if (recs.length >= nHands) { clearTimeout(t.tm); t.G = null; resolve(recs); } };
    t.newGame(0);
  });
}
(async () => {
  const recs = await cpuGame(40);
  for (const r of recs) assert.deepStrictEqual(R.replay(r), r.handScore, `replay differs on hand ${r.hand}`);
  // Firestore shape: hands as "AS 10H ..." strings
  const fs = recs.map(r => ({ ...r, startHands: r.startHands.map(h => h.join(' ')), tricks: JSON.stringify(r.tricks) }));
  for (const r of fs) assert.deepStrictEqual(R.expectedFor(r), r.handScore);
  console.log(`ok: ${recs.length} all-computer hands replay exactly`);

  // 2) leaderboard math: give two of the seats to people; with the same cards they score the same as computers -> 0
  const people = recs.map(r => ({ ...r, players: r.players.map((p, i) => i < 2 ? { ...p, name: ['Lance', 'Rita'][i], computer: false, playerId: ['lance', 'rita'][i] } : p) }));
  let b = R.ratings(people);
  assert.strictEqual(b.hands, recs.length);
  assert.ok(b.players.every(p => p.avg === 0 && p.rated), 'same play as computers = 0 above expected');
  // now say Lance's team scored 10 more than the computers did each hand
  const better = people.map(r => { const d = r.handScore.slice(); d[0] += 10; return { ...r, expected: r.handScore, handScore: d }; });
  b = R.ratings(better);
  const L = b.players.find(p => p.id === 'lance'), Ri = b.players.find(p => p.id === 'rita');
  assert.strictEqual(L.avg, 10); assert.strictEqual(Ri.avg, -10);
  assert.strictEqual(L.opponents.find(o => o.name === 'Rita').avg, 10);
  assert.strictEqual(L.partners[0].name, 'a computer');
  assert.strictEqual(b.players[0].id, 'lance', 'best rating first');
  // too few hands -> listed but not rated
  b = R.ratings(better.slice(0, 5)); assert.ok(b.players.every(p => !p.rated));
  // empty or broken data -> empty board, no crash
  assert.deepStrictEqual(R.ratings([]).players, []);
  assert.strictEqual(R.ratings([{ junk: 1 }, { startHands: ['AS'], players: [{}, {}, {}, {}], handScore: [0, 0] }]).skipped, 2);
  console.log('ok: leaderboard math');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
