// Saving, picked by env vars (all optional; with none set the table lives in memory only):
//   FIREBASE_SERVICE_ACCOUNT = the Firebase service-account key JSON, pasted whole -> Firestore
//       tables/main  : copy of the live table (survives Render restarts and sleeps)
//       players/{id} : each person who checks in (name, first and last seen)
//       hands/{id}   : one record per finished hand (starting hands, bids, trump, meld, every trick, scores,
//                      and `expected`: what four computers score from the same deal, for the player rating)
//       config/vapid : the server's push keys for turn alerts (made once)
//       push/{hash}  : each device signed up for turn alerts (by a hash of its device token)
//   DATA_FILE = path to a JSON file -> live table saved there (handy when running on your own computer)
'use strict';
const fs = require('fs');
const path = require('path');

const TABLE_ID = process.env.TABLE_ID || 'main';
let impl;
if (process.env.FIREBASE_SERVICE_ACCOUNT) {
  let db = null;
  const fdb = () => {
    if (db) return db;
    const admin = require('firebase-admin');
    let cred;
    try { cred = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT); }
    catch { cred = JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT, 'base64').toString('utf8')); }
    admin.initializeApp({ credential: admin.credential.cert(cred) });
    db = admin.firestore(); db.settings({ ignoreUndefinedProperties: true }); db.FieldValue = admin.firestore.FieldValue;
    return db;
  };
  impl = {
    kind: 'Firestore', debounce: 2500,
    async load() { const s = await fdb().collection('tables').doc(TABLE_ID).get(); return s.exists && s.data().json ? JSON.parse(s.data().json) : null; },
    async save(o) { await fdb().collection('tables').doc(TABLE_ID).set({ json: JSON.stringify(o), at: new Date() }); },
    async player(p) {
      const ref = fdb().collection('players').doc(p.id), now = new Date();
      await db.runTransaction(async t => { const s = await t.get(ref); t.set(ref, s.exists ? { name: p.name, lastSeen: now } : { name: p.name, firstSeen: now, lastSeen: now }, { merge: true }); });
    },
    async hand(r) { await fdb().collection('hands').doc(`${r.gameId}-${String(r.hand).padStart(3, '0')}`).set({ ...r, tricks: JSON.stringify(r.tricks), startHands: r.startHands.map(h => h.join(' ')) }); },
    async hands() { const q = await fdb().collection('hands').get(); return q.docs.map(d => d.data()); },
    async conf(k) { const s = await fdb().collection('config').doc(k).get(); return s.exists && s.data().json ? JSON.parse(s.data().json) : null; },
    async setConf(k, v) { await fdb().collection('config').doc(k).set({ json: JSON.stringify(v) }); },
    async subs() { const q = await fdb().collection('push').get(); const o = {}; q.docs.forEach(d => { try { o[d.id] = JSON.parse(d.data().json); } catch { } }); return o; },
    async setSub(h, v) { const ref = fdb().collection('push').doc(h); if (v) await ref.set({ json: JSON.stringify(v), at: new Date() }); else await ref.delete(); }
  };
} else if (process.env.DATA_FILE) {
  const file = path.resolve(process.env.DATA_FILE);
  const handsFile = file.replace(/(\.json)?$/, '-hands.jsonl');
  const sideFile = file.replace(/(\.json)?$/, '-settings.json');
  const side = async () => { try { return JSON.parse(await fs.promises.readFile(sideFile, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; } };
  const saveSide = async o => { await fs.promises.mkdir(path.dirname(sideFile), { recursive: true }); await fs.promises.writeFile(sideFile, JSON.stringify(o)); };
  impl = {
    kind: 'file ' + file, debounce: 800,
    async load() { try { return JSON.parse(await fs.promises.readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    async save(o) { await fs.promises.mkdir(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; await fs.promises.writeFile(tmp, JSON.stringify(o)); await fs.promises.rename(tmp, file); },
    async player() {},
    async hand(r) { await fs.promises.appendFile(handsFile, JSON.stringify(r) + '\n'); },
    async hands() {
      let t; try { t = await fs.promises.readFile(handsFile, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
      return t.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    },
    // push keys and alert sign-ups go in a small side file
    async conf(k) { return (await side())[k] || null; },
    async setConf(k, v) { const o = await side(); o[k] = v; await saveSide(o); },
    async subs() { return (await side()).subs || {}; },
    async setSub(h, v) { const o = await side(); o.subs = o.subs || {}; if (v) o.subs[h] = v; else delete o.subs[h]; await saveSide(o); }
  };
} else {
  // nothing saved: hand records last until the server restarts
  const mem = [], conf = {}, subs = {};
  impl = { kind: 'memory only', debounce: 1000, async load() { return null; }, async save() {}, async player() {}, async hand(r) { mem.push(r); }, async hands() { return mem.slice(); },
    async conf(k) { return conf[k] || null; }, async setConf(k, v) { conf[k] = v; }, async subs() { return { ...subs }; }, async setSub(h, v) { if (v) subs[h] = v; else delete subs[h]; } };
}
module.exports = impl;
