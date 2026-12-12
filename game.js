// The one live table: lobby (check-in, dummy deal for partners) and the game itself.
// All hidden information (hands) stays here; each player gets a view rotated so they sit at the bottom.
'use strict';
const PE = require('./public/engine.js');
const { SU, SY, SN, RV, cnt, hasMar, meld, tot, meldCards, sortHand, winIdx, isCtr, nextMin, newDeck, shuffle } = PE;

const team = p => p % 2;
const COMP = ['North', 'East', 'South', 'West'];
const SPEED = +process.env.PIN_SPEED || 1; // tests run faster with e.g. PIN_SPEED=0.01
const wait = ms => Math.round(ms * SPEED);

class Table {
  constructor(onChange) {
    this.onChange = onChange || (() => {});
    this.onHand = () => {};                // set by the server: one record per finished hand
    this.onPlayer = () => {};              // set by the server: a person checked in
    this.seats = [null, null, null, null]; // {name, cpu, token, sub}
    this.order = [];                       // seat indexes in check-in order; order[0] deals first
    this.draw = null;                      // dummy deal for partners
    this.G = null;                         // the game
    this.isOnline = () => false;           // set by the server: does this seat have an open connection
    this.tm = null; this.dtm = null;
  }

  // ---------- saving ----------
  toJSON() { return { v: 1, seats: this.seats, order: this.order, draw: this.draw && this.draw.done ? this.draw : null, G: this.G }; }
  load(o) {
    if (!o || o.v !== 1) return;
    this.seats = o.seats || [null, null, null, null]; this.order = o.order || []; this.draw = o.draw || null; this.G = o.G || null;
    const G = this.G;
    if (G) {
      if (G.lock && G.trick.length === 4) { G.lock = false; this.resolveTrick(); return; }
      G.lock = false; this.step();
    }
  }
  changed() { this.onChange(); }

  // ---------- helpers ----------
  nm(p) { return this.G ? this.G.names[p] : (this.seats[p] ? this.seats[p].name : 'Open seat'); }
  teamName(t) { const G = this.G; return `{T${t}}`; }
  log(t) { const G = this.G; G.log.unshift(t); G.log.length = Math.min(G.log.length, 40); }
  isAI(p) { const s = this.seats[p]; return !s || s.cpu || s.sub || (this.G && this.G.auto[p] && this.G.phase === 'play'); }
  isHuman(p) { const s = this.seats[p]; return !!(s && !s.cpu); }
  seatOf(token) { return token ? this.seats.findIndex(s => s && !s.cpu && s.token === token) : -1; }

  // ---------- lobby ----------
  // players are known by name (one table of friends and family); the id is the name in lower case
  player(s) { s.pid = s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'player'; try { this.onPlayer({ id: s.pid, name: s.name }); } catch (e) { } }
  checkIn(token, i, name) {
    name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 16);
    if (!name || !(i >= 0 && i < 4)) return 'Type your name first.';
    const mine = this.seatOf(token), s = this.seats[i];
    if (mine === i) return null;
    if (this.seats.some((x, k) => x && k !== i && !x.cpu && x.name.toLowerCase() === name.toLowerCase() && this.isOnline(k)))
      return 'Someone at the table already uses that name.';
    if (mine >= 0) {
      if (this.G) return 'You already have a seat.';
      this.leave(token);
    }
    if (!s) {
      if (this.G) return 'That seat is not in the game.';
      this.seats[i] = { name, cpu: false, token, sub: false }; this.order.push(i); this.draw = null; this.player(this.seats[i]);
    } else if (s.cpu) {
      // a real person takes over a computer seat (in the lobby or mid-game)
      this.seats[i] = { name, cpu: false, token, sub: false }; this.player(this.seats[i]);
      if (this.G) { this.G.names[i] = name; this.G.auto[i] = false; }
      if (!this.order.includes(i)) this.order.push(i);
    } else if (!this.isOnline(i) && s.name.toLowerCase() === name.toLowerCase()) {
      // same person coming back on another device
      s.token = token; s.sub = false; this.player(s);
    } else return 'That seat is taken.';
    this.changed(); this.step(); return null;
  }
  leave(token) {
    const i = this.seatOf(token); if (i < 0 || this.G) return;
    this.seats[i] = null; this.order = this.order.filter(x => x !== i); this.draw = null; clearTimeout(this.dtm);
    this.changed();
  }
  fillCpu() {
    if (this.G) return; let k = 1;
    for (let i = 0; i < 4; i++) if (!this.seats[i]) {
      while (this.seats.some(s => s && s.name === 'Computer ' + k)) k++;
      this.seats[i] = { name: 'Computer ' + k, cpu: true, token: null, sub: false }; this.order.push(i);
    }
    this.draw = null; this.changed();
  }
  removeCpu(i) {
    if (this.G || !this.seats[i] || !this.seats[i].cpu) return;
    this.seats[i] = null; this.order = this.order.filter(x => x !== i); this.draw = null; this.changed();
  }
  // a dummy deal picks partners: deal one card at a time to the left, starting left of the dealer;
  // a player dealt a jack is skipped until a second player gets one; the two jack holders are partners
  dealForPartners() {
    if (this.G || !this.seats.every(Boolean)) return;
    clearTimeout(this.dtm);
    const deck = shuffle(newDeck().map(c => ({ ...c, id: c.id + 5000 })));
    const d = this.draw = { dealt: [[], [], [], []], jacks: [], done: false };
    let at = (this.order[0] + 1) % 4;
    const stepD = () => {
      if (this.draw !== d) return;
      let guard = 0; while (d.jacks.includes(at) && guard++ < 4) at = (at + 1) % 4;
      const c = deck.pop(); d.dealt[at].push(c); if (c.r === 'J') d.jacks.push(at);
      at = (at + 1) % 4;
      if (d.jacks.length === 2) d.done = true; else this.dtm = setTimeout(stepD, wait(420));
      this.changed();
    };
    this.changed(); this.dtm = setTimeout(stepD, wait(400));
  }
  startGame() {
    const d = this.draw; if (this.G || !d || !d.done || !this.seats.every(Boolean)) return;
    // partners sit across: the first jack holder keeps the seat, the second moves across, the other two fill in
    const [a, b] = d.jacks, others = [0, 1, 2, 3].filter(i => i !== a && i !== b), seat = [null, null, null, null], idx = {};
    seat[a] = a; seat[(a + 2) % 4] = b; [0, 1, 2, 3].filter(i => seat[i] == null).forEach((f, k) => seat[f] = others[k]);
    seat.forEach((o, ns) => idx[o] = ns);
    this.seats = seat.map(o => this.seats[o]);
    this.order = this.order.map(o => idx[o]); this.draw = null;
    this.newGame(this.order[0]);
  }
  endGame() { clearTimeout(this.tm); this.G = null; this.draw = null; this.seats.forEach(s => s && (s.sub = false)); this.changed(); }
  clearTable() { clearTimeout(this.tm); clearTimeout(this.dtm); this.G = null; this.draw = null; this.seats = [null, null, null, null]; this.order = []; this.changed(); }
  // someone gone from the table: let a computer play their seat until they come back
  subFor(i) { const s = this.seats[i]; if (!this.G || !s || s.cpu || this.isOnline(i)) return; s.sub = true; this.changed(); this.step(); }
  connect(i) { if (i < 0) return; const s = this.seats[i]; if (s && s.sub) s.sub = false; this.changed(); this.step(); }
  disconnect() { this.changed(); this.checkReady(); }

  // ---------- game ----------
  newGame(dealerSeat) {
    const prev = this.G;
    this.G = { gameId: Date.now().toString(36), score: [0, 0], hist: [], over: null, dealer: ((dealerSeat != null ? dealerSeat : (prev ? prev.dealer : 0)) + 3) % 4, log: [] };
    this.deal();
  }
  deal() {
    const G = this.G;
    G.names = this.seats.map(s => s ? s.name : 'Open seat');
    const d = shuffle(newDeck());
    G.hands = [[], [], [], []]; d.forEach((c, i) => G.hands[i % 4].push(c));
    Object.assign(G, { dealer: (G.dealer + 1) % 4, phase: 'bid', trump: null, trick: [], last: null, cnt: [0, 0], tw: [0, 0, 0, 0], pc: [0, 0, 0, 0], tricks: 0, melds: null, u20: null,
      ind: [[], [], [], []], vd: [[], [], [], []], xrf: [[], [], [], []], xrn: 0, xrl: 0, seenA: { S: 0, H: 0, C: 0, D: 0 }, auto: [false, false, false, false], lock: false, result: null, setWhy: '',
      ready: [false, false, false, false], bidder: -1, bidAmt: 0, seq: (G.seq || 0) + 1, played: [], gameId: G.gameId || Date.now().toString(36),
      tr: [[], [], [], []], trC: null, trL: [null, null, null, null] });
    if (!G.trG) G.trG = [0, 1, 2, 3].map(() => ({ hands: 0, n: 0, cost: 0 }));
    G.bid = { high: 0, by: -1, passed: [0, 0, 0, 0], turn: (G.dealer + 1) % 4, calls: [], sig: [0, 0, 0, 0], est: {} };
    G.hands.forEach(h => sortHand(h, null)); G.orig = G.hands.map(h => h.slice()); G.log = [];
    this.log(`${this.nm(G.dealer)} dealt. ${this.nm(G.bid.turn)} bids first.`);
    this.changed(); this.step();
  }
  npass() { return this.G.bid.passed.reduce((a, x) => a + x, 0); }
  lotBid() { const h = this.G.bid.high, n = nextMin(h), sb = h < 58 ? 59 : h < 60 ? 70 : h + 10; return sb > n ? sb : null; }
  // meld signals: below 60 each point of jump over the current bid (or 50) = 10 meld; no room: jump to 59, or by 10 at 60+
  sigOf(amt) {
    const h = this.G.bid.high, n = nextMin(h); if (amt <= n) return null;
    const base = h || 50;
    if (amt < 59) { const J = amt - base; return J >= 2 ? { v: J * 10, lot: false, J } : null; }
    if (amt === 59) return { v: Math.max(40, (amt - base) * 10), lot: true };
    if (amt >= (h >= 60 ? h + 10 : 61)) return { v: 40, lot: true };
    return null;
  }
  validBid(amt) {
    const b = this.G.bid;
    if (amt === 0) return !(this.npass() === 3 && b.by < 0);
    if (!Number.isInteger(amt) || amt < nextMin(b.high) || amt > 1000) return false;
    return amt <= 60 || amt % 5 === 0;
  }
  doBid(p, amt) {
    const G = this.G, b = G.bid;
    if (amt) { const g = this.sigOf(amt); b.high = amt; b.by = p; b.calls.push([p, amt]); this.log(`${this.nm(p)} bid ${amt}.`); if (g) { g.amt = amt; b.sig[p] = g; } }
    else { b.passed[p] = 1; b.calls.push([p, 0]); this.log(`${this.nm(p)} passed.`); }
    if (this.npass() >= 3 && b.by >= 0) { this.endBid(); return; }
    do { b.turn = (b.turn + 1) % 4; } while (b.passed[b.turn]);
    this.changed(); this.step();
  }
  // counters we can count on: 25 to start; 30 with more than half the aces (9+ of 16); a weak hand (2 or fewer aces, or 5 or fewer trump) only 20
  ctrEst(h, s) { const a = h.filter(c => c.r === 'A').length, t = s ? h.filter(c => c.s === s).length : 6; return a >= 9 ? 30 : (a <= 2 || t <= 5) ? 20 : 25; }
  est(p) { const h = this.G.hands[p], s = this.trumpChoice(h); return s ? { m: tot(meld(h, s)), c: this.ctrEst(h, s) } : null; }
  trumpChoice(h) {
    const ok = SU.filter(s => hasMar(h, s)); if (!ok.length) return null;
    ok.sort((a, b) => (tot(meld(h, b)) + h.filter(c => c.s === b).length) - (tot(meld(h, a)) + h.filter(c => c.s === a).length)); return ok[0];
  }
  bidChoice(p) {
    const G = this.G, b = G.bid, amt = nextMin(b.high), P = this.nm((p + 2) % 4);
    if (this.npass() === 3) return { a: amt, why: `Everyone passed, so you're stuck at ${amt}.` };
    const myMeld = tot(meld(G.hands[p], null)), pt = (p + 2) % 4, ptOut = !!b.passed[pt];
    // meld-jump signal only while partner is still bidding (meld that counts whatever trump is)
    if (!ptOut && !b.sig[p] && !b.sig[pt] && myMeld >= 20 && b.by !== p) {
      const J = Math.floor(myMeld / 10), t = (b.high || 50) + J; const sb = t < 59 ? t : (myMeld >= 40 ? this.lotBid() : null);
      if (sb && sb <= myMeld + 10 + this.ctrEst(G.hands[p])) return { a: sb, why: t < 59 ? `Jump to ${sb}: tells ${P} you have about ${J * 10} meld.` : `Jump to ${sb}: tells ${P} you have a lot of meld.` };
    }
    const { lim, E } = this.handLimit(p);
    const est0 = Math.floor(lim), withP = b.sig[pt] ? ` counting ${P}'s meld` : ` counting 10 for ${P}`;
    // partner just gave a meld jump and holds the bid: cover it if we hold a marriage (partner may have none)
    if (b.by === pt && b.sig[pt] && b.sig[pt].amt === b.high && SU.some(s => hasMar(G.hands[p], s)))
      return { a: amt, why: `Bid ${amt} to cover ${P}'s meld bid, in case ${P} has no marriage.` };
    if (b.by >= 0 && team(b.by) === team(p) && lim < b.high + 8) return { a: 0, why: `Pass: ${P} already has the bid at ${b.high}.` };
    // save the dealer
    if (G.dealer === pt && b.by < 0 && !(lim >= amt) && SU.some(s => hasMar(G.hands[p], s))) return { a: amt, why: `Open at ${amt} to save ${P}, who's dealing.` };
    // partner out: go straight to our max in one bid
    if (ptOut && lim >= amt) { const fl = Math.floor(lim), mx = fl < 60 ? fl : 60 + 5 * Math.floor((fl - 60) / 5); const v = Math.max(amt, mx); return { a: v, why: `${P} passed: bid your max, ${v}, in one go.` }; }
    if (!SU.some(s => hasMar(G.hands[p], s))) return { a: 0, why: 'Pass: you have no marriage to name trump.' };
    return amt <= lim ? { a: amt, why: `Bid ${amt}. Your hand is worth about ${est0}${withP}.` } : { a: 0, why: `Pass. Your hand is worth about ${est0}${withP}.` };
  }
  // max bid = our meld + partner's meld (their jump signal, otherwise assume 10) + expected counters; team meld under 20 counts 0
  handLimit(p) {
    const b = this.G.bid, pt = (p + 2) % 4;
    if (b.est[p] == null) b.est[p] = this.est(p);
    let lim = 0; const E = b.est[p], pm = b.sig[pt] ? b.sig[pt].v : 10;
    if (E) { const tm = E.m + pm; lim = (tm >= 20 ? tm : 0) + E.c; }
    return { lim, E, pm };
  }
  endBid() {
    const G = this.G; G.bidder = G.bid.by; G.bidAmt = G.bid.high; G.phase = 'trump';
    this.log(`${this.nm(G.bidder)} won the bid at ${G.bidAmt}.`); this.changed(); this.step();
  }
  chooseTrump(s) {
    const G = this.G, bt = team(G.bidder);
    if (!s) {
      const d = [0, 0]; d[1 - bt] = G.bidAmt;
      this.log(`${this.nm(G.bidder)} has no marriage. {T${bt}} go set and score nothing; {T${1 - bt}} score ${G.bidAmt}.`);
      this.finish(d, 'Set, no marriage', null, null); return;
    }
    G.trump = s; G.hands.forEach(h => sortHand(h, s)); G.melds = G.hands.map(h => meld(h, s)); G.phase = 'meld';
    G.ready = [false, false, false, false];
    this.log(`${this.nm(G.bidder)} named ${SN[s]} trump.`); this.changed(); this.checkReady();
  }
  teamMeldRaw() { const G = this.G; return [0, 1].map(t => [t, t + 2].reduce((a, p) => a + tot(G.melds[p]), 0)); }
  teamMeld() { return this.teamMeldRaw().map(v => v < 20 ? 0 : v); }
  // house rule: a team under 20 meld shows no meld cards, except aces around, which are always shown
  shownMeld(p) {
    const G = this.G, h = G.hands[p];
    if (this.teamMeldRaw()[team(p)] >= 20) return { cards: meldCards(h, G.trump), hidden: false };
    const n = Math.min(...SU.map(s => cnt(h, s, 'A'))); const used = {};
    return { cards: n ? h.filter(c => c.r === 'A' && (used[c.s] = (used[c.s] || 0) + 1) <= n) : [], hidden: true };
  }
  startPlay() { const G = this.G; G.phase = 'play'; G.turn = G.bidder; this.log(`${this.nm(G.bidder)} leads the first trick.`); this.changed(); this.step(); }
  legal(p) { return PE.legal(this.G.hands[p], this.G.trick, this.G.trump); }
  low(a) { const T = this.G.trump; return a.slice().sort((x, y) => (x.s === T) - (y.s === T) || isCtr(x) - isCtr(y) || RV[x.r] - RV[y.r])[0]; }
  aiPick(p) {
    const G = this.G, T = G.trump, Lg = this.legal(p), P = this.nm((p + 2) % 4), cn = c => c.r + SY[c.s], wI = tr => winIdx(tr, T); G.whyK = ''; G.whySure = null;
    if (!G.trick.length) {
      // cash off-trump aces right away, unless an opponent known out of that suit still has trump, or partner is out of it
      const pt = (p + 2) % 4, opp = [(p + 1) % 4, (p + 3) % 4], canRuff = q => G.vd[q].includes(T) === false;
      const offA = Lg.filter(c => c.r === 'A' && c.s !== T), why = {};
      const ace = offA.find(c => {
        const o = opp.find(q => G.vd[q].includes(c.s) && canRuff(q)); if (o != null) { why[c.s] = `${this.nm(o)} is out of ${SN[c.s]} and would trump it`; return false; }
        if (G.vd[pt].includes(c.s) && canRuff(pt)) { why[c.s] = `${P} is out of ${SN[c.s]} and would have to trump it`; return false; } return true;
      });
      if (ace) { G.whyK = 'ace'; G.why = `Lead the ${cn(ace)}: cash your off-trump aces first.`; return ace; }
      const held = offA.length ? `Hold your ${cn(offA[0])} (${why[offA[0].s]}). ` : '';
      // cross-ruff: lead a suit partner is out of (and still has trump for); keep going until it fails
      const xr = SU.filter(s => s !== T && G.vd[pt].includes(s) && !G.vd[pt].includes(T) && !G.xrf[p].includes(s) && Lg.some(c => c.s === s));
      if (xr.length) { G.xrl = (G.xrl || 0) + 1; G.whyK = 'xr'; const c = this.low(Lg.filter(c => c.s === xr[0])); G.why = held + `Lead the ${cn(c)}: ${P} is out of ${SN[c.s]} and can trump it.`; return c; }
      const is = G.ind[p].filter(s => Lg.some(c => c.s === s));
      if (is.length) {
        G.whyK = 'ind'; const su = is[0], inS = Lg.filter(c => c.s === su);
        // partner holds the rest of the aces: if no opponent is known to trump it, partner takes the trick, so lead a counter (lowest first: K, then 10)
        const safe = !opp.some(q => G.vd[q].includes(su) && canRuff(q)), ct = safe ? inS.filter(c => isCtr(c) && c.r !== 'A').sort((a, b) => RV[a.r] - RV[b.r]) : [];
        const c = ct[0] || this.low(inS); G.why = held + `Lead the ${cn(c)}: ${P}'s indicator says lead ${SN[c.s]} to pass ${P} the lead${ct[0] ? `, and ${P} will take it, so it's a counter` : ''}.`; return c;
      }
      G.whyK = 'low'; const c = this.low(Lg); G.why = held + (c.s === T ? `Lead the ${cn(c)}.` : `Lead the ${cn(c)}: lead low and keep your trump.`); return c;
    }
    const wp = G.trick[wI(G.trick)].p, lead = G.trick[0];
    if (lead.p === (p + 2) % 4 && lead.c.r === 'A' && lead.c.s !== T) {
      const s = lead.c.s, my = G.hands[p].filter(c => c.s === s && c.r === 'A').length;
      // indicator only when it's a sure thing
      const opp = [(p + 1) % 4, (p + 3) % 4], ruffs = opp.some(q => G.vd[q].includes(s) && !G.vd[q].includes(T)); G.whySure = !ruffs;
      if (my >= 2 && my === 4 - G.seenA[s] && !ruffs && !G.ind[lead.p].includes(s)) { const c = Lg.find(c => c.s === s && c.r === 'A'); if (c) { G.whyK = 'indgive'; G.why = `Drop your ${cn(c)} on ${P}'s ace: an indicator, so ${P} will lead ${SN[s]} back to you.`; return c; } }
      const nonA = Lg.filter(c => c.r !== 'A');
      if (nonA.length && Lg.every(c => c.s === s)) { const ct = nonA.filter(isCtr).sort((a, b) => RV[a.r] - RV[b.r]); const c = ct[0] || this.low(nonA); G.whyK = 'feed'; G.why = `${P}'s ace wins: play the ${cn(c)}${isCtr(c) ? ` to give ${P} a counter` : ''}.`; return c; }
    }
    if (team(wp) === team(p)) {
      // only feed a counter when partner is sure to take the trick, and then the lowest counter (K before 10; Lance)
      const wc = G.trick[wI(G.trick)].c, led = lead.c.s, rest = [1, 2, 3].map(k => (lead.p + k) % 4).slice(G.trick.length).filter(q => q !== p && team(q) !== team(p));
      const sure = G.trick.length === 3 || (wc.r === 'A' && (wc.s === T || !rest.some(q => G.vd[q].includes(led) && !G.vd[q].includes(T))));
      const nonA = Lg.filter(c => c.r !== 'A'), pool = nonA.length ? nonA : Lg;
      const k = sure ? pool.filter(c => isCtr(c) && c.s !== T).sort((a, b) => RV[a.r] - RV[b.r]) : []; const c = k[0] || this.low(pool); G.whyK = 'feed'; G.whySure = sure;
      G.why = `${this.nm(wp)} is winning${sure ? '' : ' so far'}: ${k[0] ? `give a counter, the ${cn(c)}` : `play low, the ${cn(c)}`}${!sure && !k[0] && pool.some(isCtr) ? ' and save your counters until the trick is safe' : ''}.`; return c;
    }
    const wins = Lg.filter(c => wI([...G.trick, { c, p }]) === G.trick.length).sort((a, b) => RV[a.r] - RV[b.r]);
    if (wins[0]) { const c = wins[0]; G.whyK = 'win'; G.why = c.s === T && G.trick[0].c.s !== T ? `Trump it with the ${cn(c)}.` : `Take it with the ${cn(c)}, your cheapest winner.`; return c; }
    G.whyK = 'cant'; const c = this.low(Lg); G.why = `You can't win this one: throw the ${cn(c)}${c.s !== T ? ' and keep your trump' : ''}.`; return c;
  }
  play(p, c) {
    const G = this.G, T = G.trump, h = G.hands[p]; h.splice(h.indexOf(c), 1); G.trick.push({ p, c });
    const ld = G.trick[0];
    if (G.trick.length > 1 && p === (ld.p + 2) % 4 && ld.c.r === 'A' && ld.c.s !== T && c.r === 'A' && c.s === ld.c.s && !G.ind[ld.p].includes(c.s)) G.ind[ld.p].push(c.s);
    if (c.r === 'A') G.seenA[c.s]++;
    if (G.trick.length > 1 && c.s !== ld.c.s) { if (!G.vd[p].includes(ld.c.s)) G.vd[p].push(ld.c.s); if (c.s !== T && !G.vd[p].includes(T)) G.vd[p].push(T); }
    if (G.trick.length === 4) {
      G.lock = true; this.changed();
      clearTimeout(this.tm); this.tm = setTimeout(() => this.resolveTrick(), wait(this.fast() ? 500 : 1300));
      return;
    }
    G.turn = (p + 1) % 4; this.changed(); this.step();
  }
  resolveTrick() {
    const G = this.G; if (!G || G.trick.length !== 4) return;
    const T = G.trump, w = G.trick[winIdx(G.trick, T)].p, L0 = G.trick[0], P0 = G.trick.find(x => x.p === (L0.p + 2) % 4);
    if (L0.c.s !== T && P0.c.s === T) { if (w === P0.p) G.xrn++; else if (!G.xrf[L0.p].includes(L0.c.s)) G.xrf[L0.p].push(L0.c.s); }
    const pts = G.trick.filter(x => isCtr(x.c)).length;
    G.cnt[team(w)] += pts; G.pc[w] += pts; G.tw[w]++; G.tricks++;
    let extra = ''; if (G.tricks === 20) { G.cnt[team(w)] += 2; G.pc[w] += 2; extra = ' plus 2 for last trick'; }
    this.log(`${this.nm(w)} took trick ${G.tricks} (${pts} counter${pts === 1 ? '' : 's'}${extra}).`);
    G.played.push({ cards: G.trick.map(x => ({ p: x.p, c: x.c.r + x.c.s })), winner: w, counters: pts + (G.tricks === 20 ? 2 : 0) });
    G.last = G.trick; G.trick = []; G.turn = w; G.lock = false;
    if (G.tricks === 20) this.endHand(); else { this.changed(); this.step(); }
  }
  endHand() {
    const G = this.G, bt = team(G.bidder), m = this.teamMeld(), t = [m[0] + G.cnt[0], m[1] + G.cnt[1]], d = [0, 0];
    // bidders need 20+ counters and meld+counters >= bid; set = score 0 that hand, other team adds the bid
    // any team under 20 counters scores nothing that hand (no meld, no counters)
    const ok = [G.cnt[0] >= 20, G.cnt[1] >= 20], own = [ok[0] ? t[0] : 0, ok[1] ? t[1] : 0]; G.u20 = [!ok[0], !ok[1]];
    const made = t[bt] >= G.bidAmt && ok[bt]; d[bt] = made ? t[bt] : 0; d[1 - bt] = own[1 - bt] + (made ? 0 : G.bidAmt);
    this.log(`{T${bt}} ${made ? 'made' : 'went set on'} ${G.bidAmt} with ${m[bt]} meld and ${G.cnt[bt]} counters${made ? '' : !ok[bt] ? ' (under the 20-counter minimum)' : ''}.${made ? '' : ` {T${1 - bt}} get ${own[1 - bt]} plus the ${G.bidAmt} bid.`}${!ok[1 - bt] ? ` {T${1 - bt}} took under 20 counters, so no meld or counters.` : ''}`);
    G.setWhy = made ? '' : (G.cnt[bt] < 20 ? `Only ${G.cnt[bt]} counters (20 minimum).` : `Took ${t[bt]} of ${G.bidAmt}.`) + ` {T${1 - bt}} add the ${G.bidAmt} bid to their score.`;
    this.finish(d, made ? 'Made' : 'Set', m, G.cnt.slice());
  }
  finish(d, res, m, c) {
    const G = this.G;
    G.score = [G.score[0] + d[0], G.score[1] + d[1]];
    G.hist.push({ n: G.hist.length + 1, by: G.names[G.bidder], team: team(G.bidder), bid: G.bidAmt, tr: G.trump, meld: m, cnt: c, res, d });
    G.result = { d, res }; G.phase = 'done'; G.ready = [false, false, false, false];
    const bt = team(G.bidder), win = G.score.map(s => s >= 250);
    if (win[0] || win[1]) G.over = win[bt] ? bt : (win[0] ? 0 : 1);
    // trainer: what four computers score from the same deal, and this game's running totals
    if (!this.sim) {
      try { G.trC = replayDeal(G.orig, G.dealer); } catch (e) { G.trC = null; }
      // mistakes can overlap (a set is only lost once), so the hand's total is capped at how far we fell
      // short of the better of the computers' score with these cards and the expected score
      for (let p = 0; p < 4; p++) if (this.isHuman(p)) {
        const g = G.trG[p], sl = G.tr[p], t = team(p), sum = sl.reduce((a, x) => a + Math.max(0, x.cost || 0), 0), e = this.trExp(p);
        const ref = Math.max(G.trC ? G.trC.d[t] : 0, e ? e.v : 0), lost = Math.min(sum, Math.max(0, ref - d[t]));
        G.trL[p] = { sum, lost }; g.hands++; g.n += sl.length; g.cost += lost;
      }
    }
    // one record per hand, for the player rating later: all four starting hands, bids in order, trump, meld, every trick, result
    try {
      this.onHand({
        gameId: G.gameId, hand: G.hist.length, at: new Date().toISOString(),
        players: G.names.map((n, i) => ({ seat: i, name: n, team: team(i), computer: !!(this.seats[i] && (this.seats[i].cpu || this.seats[i].sub)), playerId: this.seats[i] && !this.seats[i].cpu ? this.seats[i].pid || null : null })),
        dealer: G.dealer, startHands: G.orig.map(h => h.map(c => c.r + c.s)),
        bids: G.bid.calls.map(([p, a]) => ({ seat: p, bid: a || 'pass' })), bidder: G.bidder, bid: G.bidAmt, trump: G.trump,
        meld: G.melds ? G.melds.map(it => tot(it)) : null, teamMeld: m, counters: c, tricks: G.played,
        result: res, handScore: d, gameScore: G.score.slice(), gameOver: G.over, ...(G.trC ? { expected: G.trC.d } : {})
      });
    } catch (e) { console.error('hand record failed:', e.message); }
    this.changed();
  }
  // everyone at the table (connected, not covered by a computer) taps to move on from meld and from the hand result
  needReady() { return [0, 1, 2, 3].filter(p => this.isHuman(p) && this.isOnline(p) && !this.seats[p].sub); }
  setReady(p) { const G = this.G; if (!G || !(G.phase === 'meld' || G.phase === 'done')) return; G.ready[p] = true; this.changed(); this.checkReady(); }
  checkReady() {
    const G = this.G; if (!G || !(G.phase === 'meld' || G.phase === 'done')) return;
    const need = this.needReady(); if (!need.length || !need.every(p => G.ready[p])) return;
    if (G.phase === 'meld') this.startPlay();
    else if (G.over != null) this.newGame(null);
    else this.deal();
  }
  fast() { return [0, 1, 2, 3].every(p => !this.isHuman(p) || this.isAI(p)); }
  step() {
    const G = this.G; if (!G || G.lock) return;
    clearTimeout(this.tm);
    if (G.phase === 'bid' && this.isAI(G.bid.turn)) { const p = G.bid.turn, seq = G.seq; this.tm = setTimeout(() => { if (this.G === G && G.seq === seq && G.phase === 'bid' && G.bid.turn === p) this.doBid(p, this.bidChoice(p).a); }, wait(700)); }
    else if (G.phase === 'trump' && this.isAI(G.bidder)) { const seq = G.seq; this.tm = setTimeout(() => { if (this.G === G && G.seq === seq && G.phase === 'trump') this.chooseTrump(this.trumpChoice(G.hands[G.bidder])); }, wait(900)); }
    else if (G.phase === 'play' && this.isAI(G.turn)) {
      const p = G.turn, t = G.tricks, n = G.trick.length, seq = G.seq;
      this.tm = setTimeout(() => { if (this.G === G && G.seq === seq && G.phase === 'play' && G.turn === p && G.tricks === t && G.trick.length === n && !G.lock) this.play(p, this.aiPick(p)); }, wait(this.fast() ? 150 : 650));
    }
  }

  // ---------- trainer ----------
  // Every choice a person makes is checked against the house strategy. When it differs from what the
  // computer would do, the rest of the hand is played out by computers both ways; the difference in
  // our team's hand score is the estimated cost. Mistakes found only that way (no rule named) stay
  // hidden until the hand is over, since the play-out looks at every hand.
  train(fn) { if (this.sim) return; try { fn(); } catch (e) { console.error('trainer:', e.message); } }
  rollout(apply) {
    const t = new Table(() => {}); t.sim = true; t.step = () => {};
    t.seats = [0, 1, 2, 3].map(i => ({ name: 'Computer ' + (i + 1), cpu: true, token: null, sub: false }));
    t.G = JSON.parse(JSON.stringify(this.G)); t.G.log = []; t.G.auto = [false, false, false, false];
    apply(t, t.G); runOut(t);
    return t.G.result ? t.G.result.d : [0, 0];
  }
  // our team's points with the computer's choice minus with the person's choice
  costOf(p, mine, best) { const a = this.rollout(mine), b = this.rollout(best), t = team(p); return { a: a[t], b: b[t], d: b[t] - a[t] }; }
  // what the person saw when choosing: own hand, the trick or the bids so far, their choice and the computer's
  ctx(p, x) { const G = this.G, cc = c => ({ r: c.r, s: c.s }); return { hand: G.hands[p].map(cc), trick: G.trick.map(t => ({ p: t.p, c: cc(t.c) })), bids: G.phase === 'bid' ? G.bid.calls.map(v => v.slice()) : null, trump: G.trump, ...x }; }
  slip(p, when, t, r, late, ctx) { this.G.tr[p].push({ when, t, cost: Math.round(r.d), a: r.a, b: r.b, late: !!late, ctx }); }
  trainBid(p, amt) {
    const G = this.G, b = G.bid, sg = this.bidChoice(p); if (sg.a === amt) return;
    const { lim, E, pm } = this.handLimit(p), g = this.sigOf(amt), mar = SU.some(s => hasMar(G.hands[p], s)), P = this.nm((p + 2) % 4);
    let t = null;
    if (amt && !g && !mar) t = `Bid ${amt} with no marriage. If you win the bid, your team goes set.`;
    else if (amt && !g && amt > lim && amt > sg.a) t = `Bid ${amt}, more than your hand supports (about ${lim}: ${E ? E.m : 0} meld + ${pm} for ${P}'s meld + ${E ? E.c : 20} counters).`;
    else if (/^Jump/.test(sg.why) && !g) t = `Missed a meld bid. ${sg.why}`;
    else if (!amt && /save/.test(sg.why)) t = `Save the dealer. ${sg.why}`;
    else if (/cover/.test(sg.why)) t = sg.why;
    else if (/in one go/.test(sg.why) && amt && amt < sg.a) t = `${P} passed: bid your max (${sg.a}) in one go instead of creeping up.`;
    else if (!amt && sg.a) t = `Passed with a hand worth about ${lim}. The computer would bid ${sg.a}.`;
    const r = this.costOf(p, x => x.doBid(p, amt), x => x.doBid(p, sg.a)), bt = v => v ? 'Bid ' + v : 'Pass';
    if (t || r.d >= 2) this.slip(p, 'Bidding', t || `The computer would ${sg.a ? 'bid ' + sg.a : 'pass'} here.`, r, !t, this.ctx(p, { mineT: bt(amt), bestT: bt(sg.a), why: sg.why }));
  }
  trainTrump(p, s) {
    const G = this.G, h = G.hands[p], best = this.trumpChoice(h); if (!best || best === s) return;
    const mc = tot(meld(h, s)), mb = tot(meld(h, best)), nc = h.filter(c => c.s === s).length, nb = h.filter(c => c.s === best).length;
    const t = mb > mc ? `Named ${SN[s]} (${mc} meld). ${SN[best]} gave more meld (${mb}).` : nb >= nc + 2 ? `Named ${SN[s]} (${nc} trump). ${SN[best]} had more trump (${nb}) for the same meld.` : null;
    const r = this.costOf(p, x => x.chooseTrump(s), x => x.chooseTrump(best));
    if (t || r.d >= 2) this.slip(p, 'Trump', t || `The computer would name ${SN[best]}.`, r, !t, this.ctx(p, { mineT: `${SN[s]} (meld ${mc})`, bestT: `${SN[best]} (meld ${mb})` }));
  }
  trainPlay(p, c) {
    const G = this.G, T = G.trump, Lg = this.legal(p), tr = G.trick, pt = (p + 2) % 4, P = this.nm(pt), cn = x => x.r + SY[x.s];
    const sv = [G.xrl, G.why, G.whyK, G.whySure]; const s = this.aiPick(p), k = G.whyK, sure = G.whySure, wy = G.why;
    [G.xrl, G.why, G.whyK, G.whySure] = sv;
    if (s.r === c.r && s.s === c.s) return;
    let t = null;
    if (!tr.length) {
      const ov = [(p + 1) % 4, (p + 3) % 4].find(q => c.s !== T && G.vd[q].includes(c.s) && !G.vd[q].includes(T));
      if (k === 'ace' && !(c.r === 'A' && c.s !== T)) t = `Held back an ace. Lead your off-trump aces early (the ${cn(s)}).`;
      else if (ov != null) t = `Led ${SN[c.s]} into a trump: ${this.nm(ov)} is out of ${SN[c.s]}.`;
      else if (c.r === 'A' && c.s !== T && G.vd[pt].includes(c.s) && !G.vd[pt].includes(T)) t = `Led your ${cn(c)} when ${P} is out of ${SN[c.s]}: ${P} has to trump your winner.`;
      else if (k === 'xr') t = `Missed the cross-ruff. ${P} is out of ${SN[s.s]} and can trump it: lead ${SN[s.s]}.`;
      else if (k === 'ind') t = `Missed ${P}'s indicator. Lead ${SN[s.s]} back to pass ${P} the lead.`;
    } else {
      const wp = tr[winIdx(tr, T)].p, lead = tr[0], beats = x => winIdx([...tr, { c: x, p }], T) === tr.length;
      const pAce = lead.p === pt && lead.c.r === 'A' && lead.c.s !== T;
      if (k === 'indgive' && !(c.r === 'A' && c.s === lead.c.s)) t = `Missed the indicator. You held the rest of ${SN[lead.c.s]}: drop your ace on ${P}'s ace.`;
      else if (pAce && c.r === 'A' && c.s === lead.c.s && Lg.some(x => x.r !== 'A')) t = `Dropped an ace on ${P}'s ace without being sure of ${SN[c.s]}. Play a J or Q there.`;
      else if (team(wp) === team(p)) {
        if (c.r === 'A' && Lg.some(x => x.r !== 'A') && !pAce) t = `Threw away an ace on ${P}'s trick. Keep aces to win tricks.`;
        else if (!sure && isCtr(c) && Lg.some(x => !isCtr(x))) t = `Put a counter (the ${cn(c)}) on a trick ${P} might not win.`;
        else if (sure && isCtr(s) && !isCtr(c)) t = `${P} had the trick won. Give a counter (the ${cn(s)}).`;
      } else if (k === 'win' && !beats(c)) t = `Could have won the trick with the ${cn(s)}.`;
      else if (!beats(c) && isCtr(c) && Lg.some(x => !isCtr(x) && !beats(x))) t = `Gave a counter (the ${cn(c)}) to the other team. Throw a low card when you can't win.`;
    }
    const find = (x, card) => x.G.hands[p].find(y => y.id === card.id);
    const r = this.costOf(p, x => x.play(p, find(x, c)), x => x.play(p, find(x, s)));
    if (t || r.d >= 2) this.slip(p, `Trick ${G.tricks + 1}`, t || `The computer would play the ${cn(s)}.`, r, !t, this.ctx(p, { mineT: 'the ' + cn(c), bestT: 'the ' + cn(s), mineC: { r: c.r, s: c.s }, bestC: { r: s.r, s: s.s }, why: wy }));
  }
  // expected points for this person's team: meld (0 under 20) + the counters the bidding estimate counts on
  trExp(p) {
    const G = this.G; if (!G.melds || !G.trump) return null;
    const t = team(p), m = this.teamMeld()[t], c = this.ctrEst(G.orig[p], G.trump), bid = team(G.bidder) === t;
    return { m, c, v: m + c, risk: bid && m + c < G.bidAmt, bid: G.bidAmt };
  }
  trainView(p) {
    const G = this.G; if (!this.isHuman(p)) return null;
    const done = G.phase === 'done', t = team(p), o = { phase: G.phase };
    if (G.phase === 'bid') { const L = this.handLimit(p); o.worth = L.E ? L.lim : null; }
    o.exp = this.trExp(p);
    if (G.melds && (G.phase === 'play' || done)) o.taken = done && G.result ? G.result.d[t] : this.teamMeld()[t] + G.cnt[t];
    else if (done && G.result) o.taken = G.result.d[t];
    // seats in the person's own view: 0 = them, 1 left, 2 partner, 3 right
    const R = q => (q - p + 4) % 4, rc = c => c && { ...c, trick: c.trick.map(x => ({ p: R(x.p), c: x.c })), bids: c.bids && c.bids.map(([q, a]) => [R(q), a]) };
    o.slips = G.tr[p].filter(x => done || !x.late).map(x => ({ when: x.when, t: x.t, cost: done ? Math.max(0, x.cost) : null, ctx: rc(x.ctx || null), a: done ? x.a : null, b: done ? x.b : null }));
    if (done) {
      const L = G.trL && G.trL[p]; o.sum = L ? L.sum : o.slips.reduce((a, x) => a + x.cost, 0); o.lost = L ? L.lost : o.sum;
      if (G.trC) { const c = G.trC; o.comp = { us: c.d[t], them: c.d[1 - t], bid: c.bid, bidder: c.bidder < 0 ? null : c.bidder === p ? 'your seat' : `${this.nm(c.bidder)}'s seat`, trump: c.trump ? SN[c.trump] : null }; }
    }
    o.game = G.trG ? G.trG[p] : null;
    return o;
  }

  // ---------- actions from a player ----------
  act(token, m) {
    const p = this.seatOf(token), G = this.G;
    switch (m.t) {
      case 'checkin': return this.checkIn(token, +m.seat, m.name);
      case 'leave': return this.leave(token);
      case 'cpu': if (p >= 0) this.fillCpu(); return;
      case 'rmcpu': if (p >= 0) this.removeCpu(+m.seat); return;
      case 'drawp': if (p >= 0) this.dealForPartners(); return;
      case 'start': if (p >= 0) this.startGame(); return;
      case 'endgame': if (p >= 0) this.endGame(); return;
      case 'clear': if (p >= 0) this.clearTable(); return;
      case 'sub': if (p >= 0) this.subFor(+m.seat); return;
    }
    if (p < 0 || !G) return;
    switch (m.t) {
      case 'bid': { const a = +m.amt || 0; if (G.phase === 'bid' && G.bid.turn === p && this.validBid(a)) { this.train(() => this.trainBid(p, a)); this.doBid(p, a); } return; }
      case 'trump': {
        if (G.phase !== 'trump' || G.bidder !== p) return;
        const ok = SU.filter(s => hasMar(G.hands[p], s));
        if (m.s == null) { if (!ok.length) this.chooseTrump(null); } else if (ok.includes(m.s)) { this.train(() => this.trainTrump(p, m.s)); this.chooseTrump(m.s); }
        return;
      }
      case 'ready': return this.setReady(p);
      case 'play': {
        if (G.phase !== 'play' || G.turn !== p || G.lock) return;
        const c = G.hands[p].find(c => c.id === +m.id); if (c && this.legal(p).includes(c)) { if (!this.isAI(p)) this.train(() => this.trainPlay(p, c)); this.play(p, c); } return;
      }
      case 'auto': if (G.phase === 'play') { G.auto[p] = true; this.changed(); this.step(); } return;
    }
  }

  // ---------- what each person sees ----------
  coachTip(p) {
    const G = this.G; if (!G || this.isAI(p)) return '';
    try {
      if (G.phase === 'bid' && G.bid.turn === p) return this.bidChoice(p).why;
      if (G.phase === 'trump' && G.bidder === p) { const t = this.trumpChoice(G.hands[p]); return t ? `Name ${SN[t]}: it gives you the most meld and length.` : ''; }
      if (G.phase === 'play' && G.turn === p && !G.lock) { const sv = [G.xrl, G.why]; this.aiPick(p); const w = G.why; G.xrl = sv[0]; G.why = sv[1]; return w; }
    } catch (e) { /* no tip */ }
    return '';
  }
  view(token) {
    const you = this.seatOf(token);
    const lobby = {
      seats: this.seats.map((s, i) => s ? { name: s.name, cpu: !!s.cpu, sub: !!s.sub, online: !!(s.cpu || this.isOnline(i)), mine: i === you } : null),
      order: this.order, draw: this.draw, game: !!this.G, over: this.G ? this.G.over != null : false, you: you >= 0 ? you : null
    };
    const out = { lobby, game: null };
    const G = this.G; if (!G || you < 0) return out;
    const R = p => p < 0 ? -1 : (p - you + 4) % 4, rs = a => [0, 1, 2, 3].map(i => a[(you + i) % 4]), rt = a => [a[you % 2], a[(you + 1) % 2]];
    const T = s => String(s).replace(/\{T([01])\}/g, (_, t) => +t === you % 2 ? 'Us' : 'Them');
    const tr = x => x.map(o => ({ p: R(o.p), c: o.c }));
    const ph = G.phase, b = G.bid;
    const v = {
      seq: G.seq, names: rs(G.names), kind: rs(this.seats.map((s, i) => ({ cpu: !!(s && s.cpu), sub: !!(s && s.sub), online: !!(s && (s.cpu || this.isOnline(i))), auto: !!G.auto[i] }))),
      phase: ph, dealer: R(G.dealer),
      bid: { high: b.high, by: R(b.by), passed: rs(b.passed), turn: R(b.turn), calls: b.calls.map(([q, a]) => [R(q), a]) },
      bidder: R(G.bidder), bidAmt: G.bidAmt, trump: G.trump, turn: G.turn != null ? R(G.turn) : -1,
      hand: G.hands[you], counts: rs(G.hands.map(h => h.length)),
      trick: tr(G.trick), last: G.last ? tr(G.last) : null, cnt: rt(G.cnt), pc: rs(G.pc), tricks: G.tricks, lock: G.lock,
      melds: G.melds ? rs(G.melds) : null, shown: G.melds && ph === 'meld' ? rs([0, 1, 2, 3].map(q => this.shownMeld(q))) : null,
      tmRaw: G.melds ? rt(this.teamMeldRaw()) : null,
      orig: ph === 'done' ? rs(G.orig) : null,
      result: G.result ? { d: rt(G.result.d), res: G.result.res } : null, setWhy: T(G.setWhy || ''), u20: G.u20 ? rt(G.u20) : null,
      score: rt(G.score), over: G.over == null ? null : (G.over === you % 2 ? 0 : 1),
      hist: G.hist.map(h => ({ ...h, team: (h.team + you) % 2, meld: h.meld ? rt(h.meld) : null, cnt: h.cnt ? rt(h.cnt) : null, d: rt(h.d) })),
      log: G.log.map(T), ready: rs(G.ready), waiting: this.needReady().filter(q => !G.ready[q]).map(q => G.names[q]),
      auto: !!G.auto[you], legal: ph === 'play' && G.turn === you && !G.lock && !this.isAI(you) ? this.legal(you).map(c => c.id) : [],
      tip: this.coachTip(you), trainer: this.trainView(you)
    };
    out.game = v; return out;
  }
}
// play a table of computers to the end of the hand, without timers
function runOut(t) {
  const G = t.G;
  for (let guard = 0; G.phase !== 'done' && guard < 500; guard++) {
    if (G.phase === 'play' && G.trick.length === 4) { clearTimeout(t.tm); t.resolveTrick(); continue; }
    if (G.phase === 'bid') t.doBid(G.bid.turn, t.bidChoice(G.bid.turn).a);
    else if (G.phase === 'trump') t.chooseTrump(t.trumpChoice(G.hands[G.bidder]));
    else if (G.phase === 'meld') t.startPlay();
    else if (G.phase === 'play') { t.play(G.turn, t.aiPick(G.turn)); if (G.trick.length === 4) { clearTimeout(t.tm); t.resolveTrick(); } }
    clearTimeout(t.tm);
  }
  clearTimeout(t.tm);
}
// four computers play one deal (same four starting hands, same dealer) start to finish
function replayDeal(start, dealer) {
  const hands = start.map(h => h.map(c => ({ r: c.r, s: c.s, id: c.id })));
  if (hands.length !== 4 || hands.some(h => h.length !== 20)) throw new Error('bad starting hands');
  const t = new Table(() => {}); t.sim = true; t.step = () => {};
  t.seats = [0, 1, 2, 3].map(i => ({ name: 'Computer ' + (i + 1), cpu: true, token: null, sub: false }));
  t.order = [0, 1, 2, 3];
  let out = null; t.onHand = r => { out = r.handScore; };
  t.newGame(dealer); clearTimeout(t.tm);
  const G = t.G;
  G.hands = hands; G.hands.forEach(h => sortHand(h, null)); G.orig = G.hands.map(h => h.slice());
  runOut(t);
  if (!out) throw new Error('replay did not finish');
  return { d: out, bidder: G.bidder, bid: G.bidAmt, trump: G.trump };
}
module.exports = { Table, COMP, replayDeal };
