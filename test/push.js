// Turn alerts: a person who isn't looking gets one alert when the game waits on them, none while they're watching.
// Run: node test/push.js (the push service is stubbed, nothing is sent anywhere)
'use strict';
process.env.PIN_SPEED = '0.002';
process.env.PUSH_DELAY_MS = '300';
const assert = require('assert');
const webpush = require('web-push');
const sent = [];
webpush.sendNotification = async (sub, body) => { sent.push({ sub, body: JSON.parse(body) }); return {}; };
const push = require('../push');
const { Table } = require('../game');

const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await push.init();
  assert.ok(push.publicKey(), 'push keys made');
  const A = 'aaaaaaaaaaaaaaaaaaaa', B = 'bbbbbbbbbbbbbbbbbbbb';
  const watching = { [A]: false, [B]: true };
  const t = new Table(() => push.check(t, tok => watching[tok]));
  t.isOnline = i => !!(t.seats[i] && !t.seats[i].cpu);
  t.checkIn(A, 0, 'Lance'); t.checkIn(B, 1, 'Rita'); t.fillCpu();
  push.setSub(A, { endpoint: 'https://push.example.invalid/a', keys: { p256dh: 'x'.repeat(80), auth: 'y'.repeat(20) } });
  push.setSub(B, { endpoint: 'https://push.example.invalid/b', keys: { p256dh: 'x'.repeat(80), auth: 'y'.repeat(20) } });
  push.setSub('cccccccccccccccccccc', { endpoint: 'javascript:alert(1)', keys: {} }); // refused
  t.dealForPartners();
  for (let i = 0; i < 200 && !(t.draw && t.draw.done); i++) await sleep(5);
  t.startGame();
  // wait until the game waits on one of the people
  let who = -1;
  for (let i = 0; i < 400; i++) { who = [0, 1, 2, 3].find(p => t.needs(p)); if (who != null && who >= 0) break; await sleep(5); }
  assert.ok(who >= 0, 'the game waits on a person');
  const tok = t.seats[who].token, ep = tok === A ? '/a' : '/b', n = () => sent.filter(x => x.sub.endpoint.endsWith(ep)).length;
  // 1) watching: no alert
  watching[tok] = true; await sleep(500);
  assert.strictEqual(n(), 0, 'no alert while watching');
  // 2) looks away, then the game waits on them again: one alert
  watching[tok] = false;
  t.act(tok, { t: 'bid', amt: 0 }); // pass; the bidding comes round again or moves on
  for (let i = 0; i < 400 && !t.needs(who); i++) await sleep(5);
  if (t.needs(who)) {
    await sleep(500);
    assert.strictEqual(n(), 1, 'one alert when not watching');
    assert.match(sent.at(-1).body.body, /turn|trump|ready/i);
    // 3) still away: no second alert until they come back
    const before = n(); const k = t.needs(who);
    if (k === 'bid') t.act(tok, { t: 'bid', amt: 0 });
    for (let i = 0; i < 400 && !t.needs(who); i++) await sleep(5);
    await sleep(500);
    assert.strictEqual(n(), before, 'no repeat alert while still away');
    push.seen(tok);
  }
  assert.ok(!sent.some(x => x.sub.endpoint.startsWith('javascript')), 'bad sign-up ignored');
  console.log(`ok: alerts (${sent.length} sent; waited on ${t.seats[who].name}, ${t.needs(who)})`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
