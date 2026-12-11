// Player rating: points above expected, per hand.
//
// Expected = what four computer players score from the very same deal (same four starting hands,
// same dealer). The computers play the same way every time, so one replay gives the baseline.
//
// For each hand, each person's team gets:
//   points above expected = (our points - their points) actually scored
//                         - (our points - their points) the computers scored with the same cards
// so bidding, play and defence all count. A rating is the average of that over a person's hands.
// Only hands where the person played their own cards count (not hands a computer played for them).
'use strict';
const { Table } = require('./game');
const PE = require('./public/engine');

const MIN_HANDS = 20;
const team = p => p % 2;

// "AS 10H ..." or ["AS","10H"] -> card objects
function parseHand(h, base) {
  const a = Array.isArray(h) ? h : String(h || '').split(/\s+/).filter(Boolean);
  return a.map((x, k) => ({ r: x.slice(0, -1), s: x.slice(-1), id: base + k }));
}

// replay one deal with four computers, start to finish, without timers; returns [team0, team1] hand score
function replay(rec) {
  const hands = rec.startHands.map((h, i) => parseHand(h, i * 100));
  if (hands.length !== 4 || hands.some(h => h.length !== 20)) throw new Error('bad starting hands');
  const t = new Table(() => {});
  t.step = () => {};
  t.seats = [0, 1, 2, 3].map(i => ({ name: 'Computer ' + (i + 1), cpu: true, token: null, sub: false }));
  t.order = [0, 1, 2, 3];
  let out = null; t.onHand = r => { out = r.handScore; };
  t.newGame(rec.dealer);
  clearTimeout(t.tm);
  const G = t.G;
  G.hands = hands; G.hands.forEach(h => PE.sortHand(h, null)); G.orig = G.hands.map(h => h.slice());
  for (let guard = 0; G.phase !== 'done' && guard < 500; guard++) {
    if (G.phase === 'bid') t.doBid(G.bid.turn, t.bidChoice(G.bid.turn).a);
    else if (G.phase === 'trump') t.chooseTrump(t.trumpChoice(G.hands[G.bidder]));
    else if (G.phase === 'meld') t.startPlay();
    else if (G.phase === 'play') { t.play(G.turn, t.aiPick(G.turn)); if (G.trick.length === 4) { clearTimeout(t.tm); t.resolveTrick(); } }
    clearTimeout(t.tm);
  }
  clearTimeout(t.tm);
  if (!out) throw new Error('replay did not finish');
  return out;
}

// a record as saved (Firestore keeps tricks as text and hands as "AS 10H ..." strings)
function expectedFor(rec) {
  if (rec.expected && rec.expected.length === 2) return rec.expected;
  return replay(rec);
}

// hand records -> leaderboard
function ratings(records) {
  const P = new Map(); // playerId -> stats
  const get = (id, name) => {
    if (!P.has(id)) P.set(id, { id, name, hands: 0, total: 0, bids: 0, made: 0, partners: new Map(), opponents: new Map() });
    const s = P.get(id); if (name) s.name = name; return s;
  };
  const add = (m, k, name, v) => { if (!m.has(k)) m.set(k, { name, hands: 0, total: 0 }); const x = m.get(k); x.hands++; x.total += v; };
  let used = 0, skipped = 0;
  const recs = records.slice().sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  for (const r of recs) {
    let exp;
    try { if (!r.handScore || !r.players || r.players.length !== 4) throw 0; exp = expectedFor(r); } catch (e) { skipped++; continue; }
    const act = r.handScore, ps = r.players;
    const who = i => { const p = ps[i]; return p && !p.computer && p.playerId ? p : null; };
    const key = i => who(i) ? who(i).playerId : 'computer', label = i => who(i) ? who(i).name : 'a computer';
    let any = false;
    for (let i = 0; i < 4; i++) {
      const p = who(i); if (!p) continue;
      const t = team(i), v = (act[t] - act[1 - t]) - (exp[t] - exp[1 - t]);
      const s = get(p.playerId, p.name); s.hands++; s.total += v; any = true;
      if (r.bidder === i) { s.bids++; if (r.result === 'Made') s.made++; }
      add(s.partners, key((i + 2) % 4), label((i + 2) % 4), v);
      for (const o of [(i + 1) % 4, (i + 3) % 4]) add(s.opponents, key(o), label(o), v);
    }
    if (any) used++;
  }
  const r1 = x => Math.round(x * 10) / 10;
  const list = m => [...m.values()].map(x => ({ name: x.name, hands: x.hands, avg: r1(x.total / x.hands) })).sort((a, b) => b.hands - a.hands || a.name.localeCompare(b.name));
  const players = [...P.values()].map(s => ({
    id: s.id, name: s.name, hands: s.hands, avg: r1(s.total / s.hands), total: Math.round(s.total),
    bids: s.bids, made: s.made, rated: s.hands >= MIN_HANDS, partners: list(s.partners), opponents: list(s.opponents)
  })).sort((a, b) => (b.rated - a.rated) || (a.rated ? b.avg - a.avg : b.hands - a.hands));
  return { minHands: MIN_HANDS, hands: used, skipped, players };
}

module.exports = { replay, expectedFor, ratings, MIN_HANDS };
