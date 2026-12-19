'use strict';
// Finds AirPlay receivers with one-shot mDNS queries. The queries go out from an ordinary
// port, so receivers answer us directly (RFC 6762 §6.7) and nothing has to own port 5353,
// which Windows and other apps often hold.
const dgram = require('dgram');
const os = require('os');

const SERVICE = '_airplay._tcp.local';
const GROUP = '224.0.0.251';
const PORT = 5353;
const TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33 };

// `features` bits that mean the receiver speaks AirPlay 2.
const FEATURE_UNIFIED_MEDIA_CONTROL = 38n;
const FEATURE_COREUTILS_PAIRING = 48n;
// `flags` bits that mean it insists on a PIN or an older pairing.
const FLAGS_NEED_PAIRING = 0x8 | 0x200;

function encodeName(name) {
  // Only used for names without dots inside a label, or labels passed as an array.
  const labels = Array.isArray(name) ? name : name.split('.');
  const parts = [];
  for (const label of labels) {
    const b = Buffer.from(label, 'utf8');
    parts.push(Buffer.from([b.length]), b);
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

function buildQuery(questions) {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(questions.length, 4);
  const body = questions.map(({ name, type }) => {
    const tail = Buffer.alloc(4);
    tail.writeUInt16BE(type, 0);
    tail.writeUInt16BE(1, 2);
    return Buffer.concat([encodeName(name), tail]);
  });
  return Buffer.concat([head, ...body]);
}

/** Reads a possibly compressed name. Returns its labels and the offset after it. */
function readName(buf, offset) {
  const labels = [];
  let next = -1;
  for (let hops = 0; hops < 64; ) {
    const len = buf.readUInt8(offset);
    if (len === 0) return { labels, next: next < 0 ? offset + 1 : next };
    if ((len & 0xc0) === 0xc0) {
      if (next < 0) next = offset + 2;
      offset = buf.readUInt16BE(offset) & 0x3fff;
      hops++;
      continue;
    }
    if (len > 63 || offset + 1 + len > buf.length) throw new Error('bad name');
    labels.push(buf.toString('utf8', offset + 1, offset + 1 + len));
    offset += 1 + len;
    if (labels.length > 128) throw new Error('bad name');
  }
  throw new Error('name loops');
}

function parseTxt(buf) {
  const txt = {};
  for (let i = 0; i < buf.length; ) {
    const len = buf[i];
    const entry = buf.toString('utf8', i + 1, i + 1 + len);
    const eq = entry.indexOf('=');
    if (eq > 0) txt[entry.slice(0, eq).toLowerCase()] = entry.slice(eq + 1);
    i += 1 + len;
  }
  return txt;
}

function parseResponse(buf) {
  if (buf.length < 12 || !(buf[2] & 0x80)) return [];
  const records = [];
  try {
    let offset = 12;
    for (let i = 0; i < buf.readUInt16BE(4); i++) offset = readName(buf, offset).next + 4;
    const count = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10);
    for (let i = 0; i < count; i++) {
      const { labels, next } = readName(buf, offset);
      const type = buf.readUInt16BE(next);
      const start = next + 10;
      const end = start + buf.readUInt16BE(next + 8);
      if (end > buf.length) break;
      offset = end;
      const record = { name: labels, type };
      if (type === TYPE.A && end - start === 4) record.data = [...buf.subarray(start, end)].join('.');
      else if (type === TYPE.PTR) record.data = readName(buf, start).labels;
      else if (type === TYPE.TXT) record.data = parseTxt(buf.subarray(start, end));
      else if (type === TYPE.SRV) record.data = { port: buf.readUInt16BE(start + 4), target: readName(buf, start + 6).labels };
      else continue;
      records.push(record);
    }
  } catch {
    /* a malformed packet: keep what was readable */
  }
  return records;
}

const key = (labels) => labels.join('.').toLowerCase();

function big(value) {
  try {
    return BigInt(value || 0);
  } catch {
    return 0n;
  }
}

function describe({ name, host, port, txt }) {
  const [low, high] = String(txt.features || '').split(',');
  const features = (big(high) << 32n) | big(low);
  const has = (bit) => ((features >> bit) & 1n) === 1n;
  const model = txt.model || '';
  return {
    id: txt.deviceid || name,
    name,
    host,
    port,
    model,
    kind: model.startsWith('AudioAccessory') ? 'homepod' : /^(AppleTV|.*TV)/.test(model) ? 'tv' : 'speaker',
    airplay2: has(FEATURE_UNIFIED_MEDIA_CONTROL) || has(FEATURE_COREUTILS_PAIRING),
    needsPairing: (Number(txt.flags || 0) & FLAGS_NEED_PAIRING) !== 0,
  };
}

/** Collects records from any number of packets into complete devices. */
class DeviceTable {
  constructor() {
    this.instances = new Map(); // key -> { labels, from, srv, txt }
    this.addresses = new Map();
  }

  add(packet, from) {
    for (const r of parseResponse(packet)) {
      if (r.type === TYPE.A) this.addresses.set(key(r.name), r.data);
      const labels = r.type === TYPE.PTR ? r.data : r.name;
      if (key(labels.slice(1)) !== SERVICE) continue;
      const entry = this.instances.get(key(labels)) || { labels, from };
      if (r.type === TYPE.SRV) entry.srv = r.data;
      if (r.type === TYPE.TXT) entry.txt = r.data;
      this.instances.set(key(labels), entry);
    }
  }

  /** Follow-up questions for instances whose SRV or TXT has not arrived. */
  missing() {
    const questions = [];
    for (const { labels, srv, txt } of this.instances.values()) {
      if (!srv) questions.push({ name: labels, type: TYPE.SRV });
      if (!txt) questions.push({ name: labels, type: TYPE.TXT });
    }
    return questions;
  }

  devices() {
    const out = new Map();
    for (const { labels, from, srv, txt } of this.instances.values()) {
      if (!srv || !txt) continue;
      const d = describe({ name: labels[0], host: this.addresses.get(key(srv.target)) || from, port: srv.port, txt });
      if (d.airplay2) out.set(d.id, d);
    }
    return [...out.values()].sort((a, b) => (a.kind === 'homepod' ? 0 : 1) - (b.kind === 'homepod' ? 0 : 1) || a.name.localeCompare(b.name));
  }
}

/** Searches for `ms`, calling `onDevices` whenever the list grows or changes. */
async function scan({ ms = 4000, onDevices } = {}) {
  const table = new DeviceTable();
  const locals = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
  const sockets = [];
  let last = '';
  const report = () => {
    const devices = table.devices();
    const now = JSON.stringify(devices);
    if (now !== last) {
      last = now;
      onDevices?.(devices);
    }
  };
  const send = (questions) => {
    if (!questions.length) return;
    const query = buildQuery(questions);
    for (const s of sockets) s.send(query, PORT, GROUP, () => {});
  };
  // One socket per network adapter: with a VPN or virtual switch installed, the system's
  // default multicast route is often not the Wi-Fi the speaker is on.
  await Promise.all(
    locals.map(
      (address) =>
        new Promise((resolve) => {
          const s = dgram.createSocket({ type: 'udp4' });
          s.on('error', () => {
            try {
              s.close();
            } catch {}
            const i = sockets.indexOf(s);
            if (i >= 0) sockets.splice(i, 1);
            resolve();
          });
          s.on('message', (msg, rinfo) => {
            table.add(msg, rinfo.address);
            report();
          });
          s.bind(0, address, () => {
            try {
              s.setMulticastInterface(address);
              s.setMulticastTTL(255);
              sockets.push(s);
            } catch {
              s.close();
            }
            resolve();
          });
        })
    )
  );
  const browse = [{ name: SERVICE, type: TYPE.PTR }];
  send(browse);
  const timers = [
    setTimeout(() => send([...browse, ...table.missing()]), ms * 0.2),
    setTimeout(() => send([...browse, ...table.missing()]), ms * 0.55),
  ];
  await new Promise((r) => setTimeout(r, ms));
  timers.forEach(clearTimeout);
  for (const s of sockets) s.close();
  return table.devices();
}

module.exports = { scan, DeviceTable, buildQuery, encodeName, TYPE };
