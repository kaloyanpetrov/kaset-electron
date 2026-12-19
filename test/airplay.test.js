'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { DeviceTable, buildQuery, encodeName, TYPE } = require('../src/main/airplay/discovery');
const { PcmQueue } = require('../src/main/airplay/pcm-queue');
const { Cipher, Decipher } = require('../src/main/airplay/crypto-shim');

const SERVICE = ['_airplay', '_tcp', 'local'];

function response(records) {
  const head = Buffer.alloc(12);
  head[2] = 0x84;
  head.writeUInt16BE(records.length, 6);
  return Buffer.concat([
    head,
    ...records.map(({ name, type, data }) => {
      const meta = Buffer.alloc(10);
      meta.writeUInt16BE(type, 0);
      meta.writeUInt16BE(0x8001, 2);
      meta.writeUInt16BE(data.length, 8);
      return Buffer.concat([encodeName(name), meta, data]);
    }),
  ]);
}
const txt = (o) => Buffer.concat(Object.entries(o).map(([k, v]) => Buffer.from([0, ...Buffer.from(`${k}=${v}`)])).map((b) => ((b[0] = b.length - 1), b)));
const srv = (port, target) => Buffer.concat([Buffer.from([0, 0, 0, 0, port >> 8, port & 255]), encodeName(target)]);

test('finds a HomePod, including a name with dots in it', () => {
  const name = ['St. Anna’s Room', ...SERVICE];
  const table = new DeviceTable();
  table.add(response([{ name: SERVICE, type: TYPE.PTR, data: encodeName(name) }]), '10.0.0.9');
  assert.deepEqual(table.devices(), []);
  assert.deepEqual(table.missing().map((q) => q.type), [TYPE.SRV, TYPE.TXT]);
  table.add(
    response([
      { name, type: TYPE.SRV, data: srv(7000, ['Anna', 'local']) },
      { name, type: TYPE.TXT, data: txt({ deviceid: 'AA:BB', features: '0x4A7FCA00,0x3C356BD0', flags: '0x80404', model: 'AudioAccessory5,1' }) },
      { name: ['Anna', 'local'], type: TYPE.A, data: Buffer.from([10, 0, 0, 7]) },
    ]),
    '10.0.0.9'
  );
  assert.deepEqual(table.devices(), [
    { id: 'AA:BB', name: 'St. Anna’s Room', host: '10.0.0.7', port: 7000, model: 'AudioAccessory5,1', kind: 'homepod', airplay2: true, needsPairing: false },
  ]);
});

test('survives broken packets', () => {
  const table = new DeviceTable();
  const good = response([{ name: SERVICE, type: TYPE.PTR, data: encodeName(['x', ...SERVICE]) }]);
  for (let i = 0; i <= good.length; i++) table.add(good.subarray(0, i), '10.0.0.1');
  const loop = Buffer.concat([good.subarray(0, 12), Buffer.from([0xc0, 12, 0, 12, 0, 1, 0, 0, 0, 0, 0, 0])]);
  table.add(loop, '10.0.0.1');
  table.add(buildQuery([{ name: '_airplay._tcp.local', type: TYPE.PTR }]), '10.0.0.1');
  assert.deepEqual(table.devices(), []);
});

test('audio queue waits for a cushion, then plays in order and never overfills', () => {
  const q = new PcmQueue({ startMs: 10, maxMs: 40 });
  const block = (v) => Buffer.alloc(441 * 4, v);
  q.push(block(1).subarray(0, 400));
  assert.ok(q.read(400).equals(Buffer.alloc(400)), 'silence while filling');
  q.push(block(1));
  assert.ok(q.read(400).equals(Buffer.alloc(400, 1)));
  for (let i = 2; i < 12; i++) q.push(block(i));
  assert.ok(q.length <= 1764 * 4);
  assert.equal(q.length % 4, 0);
  assert.ok(q.read(4)[0] >= 7, 'the oldest audio was dropped');
  for (let i = 0; i < 50; i++) assert.equal(q.read(400).length, 400);
  assert.ok(q.length < 400, 'drained, then silence again');
  assert.ok(q.read(400).equals(Buffer.alloc(400)));
});

test('the cipher stand-in matches Node’s own ChaCha20-Poly1305', () => {
  const key = crypto.randomBytes(32);
  const nonce = crypto.randomBytes(12);
  const aad = crypto.randomBytes(8);
  const text = crypto.randomBytes(1411);
  const opts = { authTagLength: 16 };
  const a = crypto.createCipheriv('chacha20-poly1305', key, nonce, opts).setAAD(aad, { plaintextLength: text.length });
  const expected = Buffer.concat([a.update(text), a.final()]);
  const b = new Cipher(key, nonce).setAAD(aad);
  assert.deepEqual(Buffer.concat([b.update(text), b.final()]), expected);
  assert.deepEqual(b.getAuthTag(), a.getAuthTag());
  const open = (tag) => new Decipher(key, nonce).setAAD(aad).setAuthTag(tag).update(expected);
  assert.deepEqual(open(a.getAuthTag()), text);
  assert.throws(() => open(Buffer.alloc(16)));
});
