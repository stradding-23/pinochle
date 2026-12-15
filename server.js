// Double deck pinochle: one live table for friends and family.
// Serves the page from public/ and runs the table over a WebSocket at /ws.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { Table } = require('./game');
const store = require('./store');
const rating = require('./rating');
const push = require('./push');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const TYPES = { '.webmanifest': 'application/manifest+json', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  if (url.pathname === '/api/ratings') return ratingsApi(res);
  if (url.pathname === '/api/push-key') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-cache' }); return res.end(JSON.stringify({ key: push.publicKey() || null })); }
  let p = decodeURIComponent(url.pathname); if (p === '/') p = '/index.html'; if (p === '/ratings') p = '/ratings.html';
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
});

// player ratings, worked out from the saved hand records (kept for a minute so page reloads are cheap)
let rcache = null;
async function ratingsApi(res) {
  let out;
  try {
    if (!rcache || Date.now() - rcache.at > 60000) rcache = { at: Date.now(), data: rating.ratings(await store.hands()) };
    out = { ok: true, ...rcache.data };
  } catch (e) {
    console.error('ratings failed:', e.message);
    out = { ok: false, minHands: rating.MIN_HANDS, hands: 0, players: [], msg: 'The saved games could not be read right now. If saving to Firebase was only just set up, check the FIREBASE_SERVICE_ACCOUNT setting in Render.' };
  }
  out.saving = store.kind;
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-cache' });
  res.end(JSON.stringify(out));
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const clients = new Set();
let saveTimer = null;
const table = new Table(() => {
  // send each person their own view (their hand only), and save the table a moment later
  for (const ws of clients) send(ws);
  push.check(table, viewing);
  clearTimeout(saveTimer); saveTimer = setTimeout(() => store.save(table.toJSON()).catch(e => console.error('save failed:', e.message)), store.debounce);
});
table.onHand = r => {
  // the rating's baseline: what four computers score from this same deal
  try { r.expected = rating.replay(r); } catch (e) { console.error('expected score failed:', e.message); }
  rcache = null;
  store.hand(r).catch(e => console.error('hand record failed:', e.message));
};
table.onPlayer = p => store.player(p).catch(e => console.error('player record failed:', e.message));
table.isViewing = i => { for (const ws of clients) if (ws.readyState === 1 && ws.vis && ws.token && table.seatOf(ws.token) === i) return true; return false; };
table.isOnline = i => { for (const ws of clients) if (ws.readyState === 1 && ws.token && table.seatOf(ws.token) === i) return true; return false; };

// does this person have the game on screen right now (an open page that isn't hidden)
function viewing(token) { for (const ws of clients) if (ws.readyState === 1 && ws.token === token && ws.vis) return true; return false; }

// people on the page without a seat (looking, or watching the game), not counting this person
function lookers(me) {
  const by = new Map();
  for (const ws of clients) {
    if (ws.readyState !== 1 || !ws.token || ws.token === me || table.seatOf(ws.token) >= 0) continue;
    const o = by.get(ws.token) || { name: '', watch: false, here: false };
    if (ws.name) o.name = ws.name; o.watch = o.watch || ws.watch; o.here = o.here || ws.vis; by.set(ws.token, o);
  }
  const all = [...by.values()];
  return { names: all.filter(o => o.name).map(o => ({ name: o.name, watch: o.watch && !!table.G, here: o.here })), others: all.filter(o => !o.name).length };
}
function send(ws) {
  if (ws.readyState !== 1) return;
  const v = table.view(ws.token, ws.watch); v.lobby.lookers = lookers(ws.token);
  ws.send(JSON.stringify({ t: 'state', ...v }));
}
const sendAll = () => { for (const c of clients) send(c); };

wss.on('connection', ws => {
  ws.token = null; ws.alive = true; ws.vis = true; ws.watch = false; ws.name = '';
  clients.add(ws);
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'ping') return ws.send('{"t":"pong"}');
    if (m.t === 'hello') {
      ws.token = typeof m.token === 'string' && /^[a-zA-Z0-9]{16,64}$/.test(m.token) ? m.token : null;
      table.connect(table.seatOf(ws.token)); sendAll(); return;
    }
    if (!ws.token) return;
    if (m.t === 'vis') { const was = ws.vis; ws.vis = !!m.v; if (ws.vis) push.seen(ws.token); if (was !== ws.vis) { if (table.seatOf(ws.token) < 0) sendAll(); else if (ws.vis) table.connect(table.seatOf(ws.token)); else table.changed(); } return; }
    if (m.t === 'watch') { ws.watch = !!m.on; sendAll(); return; }
    if (m.t === 'iam') { const n = typeof m.name === 'string' ? m.name.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 16) : ''; if (n !== ws.name) { ws.name = n; sendAll(); } return; }
    if (m.t === 'push') { push.setSub(ws.token, m.sub || null); return; }
    const err = table.act(ws.token, m);
    if (err) ws.send(JSON.stringify({ t: 'err', msg: err }));
  });
  ws.on('close', () => { clients.delete(ws); if (table.seatOf(ws.token) >= 0) table.disconnect(); else sendAll(); });
});

// drop dead connections so a player shows as away
setInterval(() => { for (const ws of clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; try { ws.ping(); } catch { } } }, 30000);

push.init().then(() => store.load()).then(data => {
  if (data) { table.load(data); console.log('Loaded the saved table.'); }
}).catch(e => console.error('load failed:', e.message)).finally(() => {
  server.listen(PORT, () => console.log(`Pinochle table on http://localhost:${PORT} (saving: ${store.kind})`));
});
