// Shared card rules: used by the server (require) and the browser (window.PE).
(function (root) {
const SU = ['S', 'H', 'C', 'D'], SY = { S: '♠︎', H: '♥︎', C: '♣︎', D: '♦︎' }, SN = { S: 'Spades', H: 'Hearts', C: 'Clubs', D: 'Diamonds' };
const RK = ['A', '10', 'K', 'Q', 'J'], RV = { A: 5, '10': 4, K: 3, Q: 2, J: 1 }, RN = { A: 'Aces', K: 'Kings', Q: 'Queens', J: 'Jacks' };
const isRed = s => s === 'H' || s === 'D';
const cnt = (h, s, r) => h.filter(c => c.s === s && c.r === r).length;
const hasMar = (h, s) => cnt(h, s, 'K') > 0 && cnt(h, s, 'Q') > 0;
const lvl = ['', '', 'Double ', 'Triple ', 'Quadruple '];
// meld items in hand h with trump t (t null = meld that counts whatever trump is)
function meld(h, t) {
  const it = [];
  const runs = t ? Math.min(...RK.map(r => cnt(h, t, r))) : 0;
  if (runs) it.push([lvl[runs] + 'Run in ' + SY[t], [0, 15, 150, 225, 300][runs]]);
  const tk = t ? cnt(h, t, 'K') : 0, tq = t ? cnt(h, t, 'Q') : 0;
  if (runs) {
    const ek = tk - runs, eq = tq - runs;
    if (ek > 0) it.push(['Extra trump K' + (ek > 1 ? ' ×' + ek : ''), 4 * ek]);
    if (eq > 0) it.push(['Extra trump Q' + (eq > 1 ? ' ×' + eq : ''), 4 * eq]);
  } else { const m = Math.min(tk, tq); if (m) it.push(['Royal marriage' + (m > 1 ? ' ×' + m : ''), 4 * m]); }
  for (const s of SU) if (s !== t) { const m = Math.min(cnt(h, s, 'K'), cnt(h, s, 'Q')); if (m) it.push(['Marriage ' + SY[s] + (m > 1 ? ' ×' + m : ''), 2 * m]); }
  for (const [r, v] of [['A', [0, 10, 100, 150, 200]], ['K', [0, 8, 80, 120, 160]], ['Q', [0, 6, 60, 90, 120]], ['J', [0, 4, 40, 60, 80]]]) {
    const n = Math.min(...SU.map(s => cnt(h, s, r))); if (n) it.push([lvl[n] + RN[r] + ' around', v[n]]);
  }
  const pn = Math.min(cnt(h, 'S', 'Q'), cnt(h, 'D', 'J')); if (pn) it.push([lvl[pn] + 'Pinochle', [0, 4, 30, 60, 90][pn]]);
  return it;
}
const tot = it => it.reduce((a, x) => a + x[1], 0);
function meldCards(h, t) {
  const need = {}, set = (s, r, n) => { if (n > 0) need[s + r] = Math.max(need[s + r] || 0, n); };
  const runs = Math.min(...RK.map(r => cnt(h, t, r)));
  if (runs) { RK.forEach(r => set(t, r, runs)); set(t, 'K', cnt(h, t, 'K')); set(t, 'Q', cnt(h, t, 'Q')); }
  for (const s of SU) if (!(runs && s === t)) { const m = Math.min(cnt(h, s, 'K'), cnt(h, s, 'Q')); set(s, 'K', m); set(s, 'Q', m); }
  for (const r of ['A', 'K', 'Q', 'J']) { const n = Math.min(...SU.map(s => cnt(h, s, r))); SU.forEach(s => set(s, r, n)); }
  const pn = Math.min(cnt(h, 'S', 'Q'), cnt(h, 'D', 'J')); set('S', 'Q', pn); set('D', 'J', pn);
  const used = {}; return h.filter(c => { const k = c.s + c.r; used[k] = (used[k] || 0) + 1; return used[k] <= (need[k] || 0); });
}
// suit order: trump first, then alternate red and black where the suits in hand allow it
function suitOrder(h, trump) {
  const have = SU.filter(s => h.some(c => c.s === s)); let best = null, bs = 99;
  const perm = (rest, acc) => {
    if (!rest.length) {
      if (trump && have.includes(trump) && acc[0] !== trump) return;
      let sc = 0; for (let i = 1; i < acc.length; i++) if (isRed(acc[i]) === isRed(acc[i - 1])) sc++;
      if (sc < bs) { bs = sc; best = acc; } return;
    }
    rest.forEach((x, i) => perm(rest.filter((_, j) => j !== i), [...acc, x]));
  };
  perm(have, []); return best || SU;
}
function sortHand(h, trump) { const so = suitOrder(h, trump); h.sort((a, b) => so.indexOf(a.s) - so.indexOf(b.s) || RV[b.r] - RV[a.r]); return h; }
function winIdx(tr, trump) {
  let b = 0;
  for (let i = 1; i < tr.length; i++) { const c = tr[i].c, w = tr[b].c; if (c.s === w.s) { if (RV[c.r] > RV[w.r]) b = i; } else if (c.s === trump) b = i; }
  return b;
}
// legal plays: follow suit, beat the trick if you can, trump if out of the suit led
function legal(h, trick, trump) {
  if (!trick.length) return h;
  const led = trick[0].c.s, w = trick[winIdx(trick, trump)].c;
  const fol = h.filter(c => c.s === led);
  if (fol.length) { if (w.s !== led) return fol; const bt = fol.filter(c => RV[c.r] > RV[w.r]); return bt.length ? bt : fol; }
  const tp = h.filter(c => c.s === trump);
  if (tp.length) { if (w.s !== trump) return tp; const bt = tp.filter(c => RV[c.r] > RV[w.r]); return bt.length ? bt : tp; }
  return h;
}
const isCtr = c => c.r === 'A' || c.r === '10' || c.r === 'K';
// bids go up by 1 to 60, then by 5; opening is 50
const nextMin = high => high ? (high < 60 ? high + 1 : high + 5) : 50;
const up = v => v < 60 ? v + 1 : v + 5, down = v => v > 60 ? v - 5 : v - 1;
function newDeck() { const d = []; let id = 0; for (const s of SU) for (const r of RK) for (let k = 0; k < 4; k++) d.push({ s, r, id: id++ }); return d; }
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const PE = { SU, SY, SN, RK, RV, RN, isRed, cnt, hasMar, meld, tot, meldCards, suitOrder, sortHand, winIdx, legal, isCtr, nextMin, up, down, newDeck, shuffle };
if (typeof module !== 'undefined' && module.exports) module.exports = PE; else root.PE = PE;
})(typeof window !== 'undefined' ? window : globalThis);
