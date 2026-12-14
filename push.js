// Turn alerts: a phone or computer notification when it's someone's turn and they aren't looking at the game.
// Uses standard Web Push. The server's push keys come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY if set,
// otherwise they are made once and kept with the saved table (Firestore or DATA_FILE), so subscriptions survive restarts.
'use strict';
const webpush = require('web-push');
const crypto = require('crypto');
// players are kept under a hash of their device token, never the token itself
const H = t => crypto.createHash('sha256').update(String(t)).digest('hex').slice(0, 32);
const store = require('./store');

let keys = null;
const subs = new Map(); // hash of player token -> push subscription
const state = new Map(); // player token -> { key, pinged }
const DELAY = +process.env.PUSH_DELAY_MS || 30000; // idle time on your turn before an alert

async function init() {
  try {
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
    else {
      keys = await store.conf('vapid');
      if (!keys || !keys.publicKey) { keys = webpush.generateVAPIDKeys(); await store.setConf('vapid', keys); }
    }
    webpush.setVapidDetails(process.env.PUSH_CONTACT || 'mailto:pinochle@example.invalid', keys.publicKey, keys.privateKey);
    for (const [h, s] of Object.entries(await store.subs())) subs.set(h, s);
    console.log(`Turn alerts ready (${subs.size} device${subs.size === 1 ? '' : 's'} signed up).`);
  } catch (e) { console.error('turn alerts off:', e.message); keys = null; }
}
const publicKey = () => keys && keys.publicKey;

function okSub(s) {
  return s && typeof s.endpoint === 'string' && /^https:\/\/[^\s]{8,600}$/.test(s.endpoint) && s.keys &&
    typeof s.keys.p256dh === 'string' && s.keys.p256dh.length < 200 && typeof s.keys.auth === 'string' && s.keys.auth.length < 100;
}
function setSub(token, s) {
  if (!token) return; const h = H(token);
  if (s && okSub(s)) { const v = { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }; subs.set(h, v); store.setSub(h, v).catch(e => console.error('alert sign-up save failed:', e.message)); }
  else if (!s) { subs.delete(h); store.setSub(h, null).catch(() => {}); }
}

const TEXT = {
  bid: 'Your turn to bid.', trump: 'You won the bid. Name trump.', play: 'Your turn to play.',
  meld: 'Meld is down. Tap Play the hand when you are ready.', done: 'The hand is over. Tap Deal next hand when you are ready.'
};

// called after every change at the table. `viewing(token)` says if that person has the game on screen right now.
function check(table, viewing) {
  const G = table.G; if (!keys || !G) return;
  table.seats.forEach((s, i) => {
    if (!s || s.cpu || !s.token) return;
    const need = table.needs(i), st = state.get(s.token) || { key: null, pinged: false };
    state.set(s.token, st);
    if (!need) { st.key = null; return; }
    const key = `${G.gameId}:${G.seq}:${need}:${G.tricks}:${G.trick.length}`;
    if (key === st.key) return;
    st.key = key;
    // wait about 30 seconds: only nudge someone who has sat idle on their turn
    setTimeout(() => {
      if (st.key !== key || st.pinged || viewing(s.token)) return;
      const sub = subs.get(H(s.token)); if (!sub) return;
      st.pinged = true; // one alert until they come back to the game
      webpush.sendNotification(sub, JSON.stringify({ title: 'Pinochle', body: TEXT[need] || 'Your turn.', tag: 'turn' }), { TTL: 600, urgency: 'high' })
        .catch(e => { if (e.statusCode === 404 || e.statusCode === 410) setSub(s.token, null); else console.error('turn alert failed:', e.statusCode || e.message); });
    }, DELAY);
  });
}
// the person is back on the game screen: the next turn may alert again
function seen(token) { const st = state.get(token); if (st) st.pinged = false; }

module.exports = { init, publicKey, setSub, check, seen };
