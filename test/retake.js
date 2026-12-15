// Your own seat from a second device (or the iPhone Home Screen app): same name takes it over even while the first is still connected.
// Anyone can reset the table.
'use strict';
const assert = require('assert');
const { Table } = require('../game');
const A = 'aaaaaaaaaaaaaaaaaaaa', A2 = 'cccccccccccccccccccc', B = 'bbbbbbbbbbbbbbbbbbbb';
const t = new Table(() => {});
t.isOnline = () => true;
t.checkIn(A, 0, 'Lance'); t.fillCpu();
assert.strictEqual(t.checkIn(B, 0, 'Rita'), 'That seat is taken.', 'another name cannot take it');
assert.strictEqual(t.checkIn(A2, 0, 'lance'), null, 'same name takes it back');
assert.strictEqual(t.seatOf(A2), 0); assert.strictEqual(t.seatOf(A), -1);
t.act(B, { t: 'clear' });
assert.ok(t.seats.every(s => !s), 'reset by someone without a seat');
console.log('ok: retake own seat, reset table');
