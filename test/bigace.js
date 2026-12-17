// "Go big or go home": a computer that can take the trick with an ace plays it (unless it plays last,
// or an opponent still to play is known to trump it). Run: node test/bigace.js
'use strict';
const assert = require('assert');
const { Table } = require('../game');
const C = x => ({ r: x.slice(0, -1), s: x.slice(-1), id: x });
function pick(hand, trick, opts = {}) {
  const t = new Table(() => {});
  t.G = { trump: 'S', trick: trick.map(([p, c]) => ({ p, c: C(c) })), hands: [[], [], [], []], vd: [[], [], [], []], ind: [[], [], [], []],
    xrf: [[], [], [], []], seenA: { S: 0, H: 0, C: 0, D: 0 }, names: ['N', 'E', 'S', 'W'], ...opts };
  const p = (trick[0][0] + trick.length) % 4; t.G.hands[p] = hand.map(C);
  const c = t.aiPick(p); return c.r + c.s;
}
// opponent leads a K, we hold A and 10, an opponent plays after us: take it with the ace
assert.strictEqual(pick(['AH', '10H', 'JC'], [[1, 'KH']]), 'AH');
// partner leads a K, opponent played low, we are third and the last opponent could still beat the K: ace
assert.strictEqual(pick(['AH', 'QH', 'JC'], [[2, 'KH'], [3, 'QH']]), 'AH');
// we play last: cheapest winner is enough
assert.strictEqual(pick(['AH', '10H'], [[1, 'KH'], [2, 'QH'], [3, 'JH']]), '10H');
// the opponent after us is out of hearts and still has trump: don't waste the ace
assert.strictEqual(pick(['AH', '10H', 'JC'], [[1, 'KH']], { vd: [[], [], [], ['H']] }), '10H');
// partner's ace is winning: never drop an ace on it when we hold something else
assert.strictEqual(pick(['AH', 'QH', 'JC'], [[2, 'AH'], [3, 'JH']]), 'QH');
console.log('ok: go big or go home with aces');
// trump led: no ace rule for the trump ace, cheapest winner
assert.strictEqual(pick(['AS', '10S', 'JC'], [[1, 'KS']]), '10S');
console.log('ok: trump ace kept');
// trumping in early with nobody known out behind us: cheapest trump
assert.strictEqual(pick(['AS', 'JS'], [[1, 'KH']], { tricks: 2 }), 'JS');
// an opponent behind us is out of hearts and has trump: trump with the ace
assert.strictEqual(pick(['AS', 'JS'], [[1, 'KH']], { tricks: 2, vd: [[], [], [], ['H']] }), 'AS');
// only 3 hearts left unaccounted for (17 played): someone behind may be out, trump with the ace
const late = { AH: 4, '10H': 4, KH: 4, QH: 3, JH: 2 };
assert.strictEqual(pick(['AS', 'JS'], [[1, 'KH']], { out: late }), 'AS');
// lots of hearts still out: cheapest trump, even late in the hand
assert.strictEqual(pick(['AS', 'JS'], [[1, 'KH']], { tricks: 15, out: { KH: 1 } }), 'JS');
// few hearts left, but we play last: cheapest trump
assert.strictEqual(pick(['AS', 'JS'], [[1, 'KH'], [2, 'QH'], [3, 'JH']], { out: late }), 'JS');
console.log('ok: trump-in timing');
// meld barometer: the other aces of hearts are played or shown by partner, so the 10 is safe and the ace is kept
assert.strictEqual(pick(['AH', '10H', 'JC'], [[1, 'KH']], { out: { AH: 2, KH: 1 }, kn: [['AH'], [], [], []] }), '10H');
// partner leads a 10, an opponent behind showed an ace of that suit in meld: partner's trick isn't sure, so no counter
assert.strictEqual(pick(['KH', 'QH'], [[0, '10H'], [1, 'JH']], { out: { '10H': 1, JH: 1 }, kn: [[], [], [], ['AH']] }), 'QH');
// partner leads a 10 and all four aces of hearts are gone: partner's trick is sure, feed the K
assert.strictEqual(pick(['KH', 'QH'], [[0, '10H'], [1, 'JH']], { out: { '10H': 1, JH: 1, AH: 4 } }), 'KH');
// few hearts left, but the opponent behind showed one in meld (must follow): cheapest trump
assert.strictEqual(pick(['AS', 'JS'], [[1, 'KH']], { out: { ...late, QH: 2 }, kn: [[], [], [], ['QH']] }), 'JS');
console.log('ok: meld barometer');
// trump is zero-sum: the opponent behind is out of hearts, but every trump is played, so the ace is safe
assert.strictEqual(pick(['AH', '10H', 'JC'], [[1, 'KH']], { vd: [[], [], [], ['H']], out: { AS: 4, '10S': 4, KS: 4, QS: 4, JS: 4, KH: 1 } }), 'AH');
console.log('ok: trump count');
