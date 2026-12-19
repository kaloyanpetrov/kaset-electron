'use strict';
// Runs in its own utility process: holds the AirPlay 2 session with one speaker and streams
// audio to it. The speaker follows this process's clock, so it must not share a thread with
// the app's windows and parsing.
require('./crypto-shim').install();
const { PcmQueue } = require('./pcm-queue');

const LEAD_MS = 2000; // how long the speaker buffers before it plays
const TICK_MS = 8;
const STALL_MS = 1500; // a longer gap than this leaves a hole in what the speaker plays
const CLOCK_CHECK_MS = 8000;

const post = (type, payload) => process.parentPort.postMessage({ type, payload });
const log = (message) => post('log', message);

let lib = null;
let session = null;
let queue = new PcmQueue();

async function connect({ host, port, identity, volume }) {
  lib ||= await import('@sonn-audio/node-airplay');
  const s = (session = { timers: [] });
  let failedKeepalives = 0;
  s.conn = await lib.AirPlayConnection.open({
    host,
    port,
    identity: Buffer.from(identity, 'hex'),
    timeoutMs: 6000,
    onEvent: (event) => {
      if (s !== session) return;
      log(event);
      if (event.startsWith('receiver closed')) end('closed');
      else if (event.startsWith('feedback failed') && ++failedKeepalives >= 5) end('lost');
    },
  });
  if (s !== session) return dispose(s);
  if (typeof volume !== 'number') volume = speakerVolume(s.conn.info);

  // The clock has to be running before the session names it.
  s.ptp = new lib.PtpEngine({ clockId: s.conn.identity.clockId, peers: [host], onLog: (m) => m.startsWith('RX Announce') || log(m) });
  try {
    await s.ptp.start();
  } catch (err) {
    throw Object.assign(err, { reason: 'ports' });
  }
  const setup = await s.conn.setupSession('Kaset');
  if (setup.wantsNtpTiming) throw Object.assign(new Error('receiver needs NTP timing'), { reason: 'unsupported' });

  s.sockets = await lib.RealtimeSender.bindSockets();
  for (const socket of [s.sockets.data, s.sockets.control]) socket.on('error', (err) => log(`socket: ${err.message}`));
  const audioKey = s.conn.hap.sharedSecret;
  const stream = await lib.setupRealtimeStream(s.conn.rtsp, s.conn.sessionUrl, {
    audioKey,
    localDataPort: s.sockets.dataPort,
    localControlPort: s.sockets.controlPort,
    streamConnectionId: Math.floor(Math.random() * 0x7fffffff),
  });
  // Set the level before any audio goes out, so it can't start at whatever it was left on.
  await lib.setVolume(s.conn.rtsp, s.conn.sessionUrl, volume * 100);
  if (s !== session) return dispose(s);

  s.sender = new lib.RealtimeSender(
    { host, dataPort: stream.dataPort, controlPort: stream.controlPort, audioKey, ptp: s.ptp, leadMs: LEAD_MS, onLog: log },
    s.sockets.data,
    s.sockets.control
  );
  queue = new PcmQueue();
  s.sender.start();
  s.startedAt = s.ptp.now();
  s.timers.push(setInterval(() => pump(s), TICK_MS));
  s.timers.push(
    setTimeout(() => {
      // Speakers that can't reach our clock accept everything and play nothing.
      if (s !== session) return;
      log(`clock probes answered: ${s.ptp.exchanges}`);
      if (s.ptp.exchanges === 0) post('noClock');
    }, CLOCK_CHECK_MS)
  );
  post('connected', { volume, delay: LEAD_MS / 1000 });
}

function pump(s) {
  const frames = lib.FRAMES_PER_PACKET;
  const elapsed = Number(s.ptp.now() - s.startedAt) / 1e9;
  const due = Math.floor((elapsed * 44100) / frames);
  const behind = due - s.sender.packetsSent;
  if ((behind * frames) / 44.1 > STALL_MS) return end('stalled');
  for (let i = 0; i < behind; i++) s.sender.sendPacket(queue.read(frames * 4));
}

/** The level the speaker reports for itself, or a quiet default. */
function speakerVolume(info) {
  const db = info && info.initialVolume;
  const level = typeof db === 'number' ? lib.dbToVolume(db) / 100 : 0;
  return level > 0 ? Math.min(level, 0.5) : 0.25;
}

/** Closes a session from this side, telling the app why unless it asked. */
function end(reason) {
  const s = session;
  session = null;
  dispose(s);
  post('ended', { reason });
}

function dispose(s) {
  if (!s) return;
  s.timers.forEach(clearInterval);
  s.sender?.stop();
  if (!s.sender && s.sockets) {
    s.sockets.data.close();
    s.sockets.control.close();
  }
  s.ptp?.stop();
  s.conn?.close();
}

async function disconnect() {
  const s = session;
  session = null;
  if (s) {
    s.timers.forEach(clearInterval);
    if (s.sender) log(`sent ${s.sender.packetsSent} packets, resent ${s.sender.rtxAnswered} of ${s.sender.rtxRequested} asked for`);
    if (s.sender) await s.conn.rtsp.request('TEARDOWN', { uri: s.conn.sessionUrl, timeoutMs: 1000 }).catch(() => {});
    dispose(s);
  }
  post('disconnected');
}

function reasonFor(err) {
  if (err.reason) return err.reason;
  if (err.httpStatus || err.tlvError || err.name === 'HapError') return 'pairing';
  if (/status (401|403|453|470)/.test(err.message)) return 'refused';
  if (/timed out|ECONN|EHOST|ENET/.test(`${err.code || ''} ${err.message}`)) return 'unreachable';
  return 'failed';
}

process.parentPort.on('message', ({ data, ports }) => {
  const { type, payload } = data;
  const quiet = (promise) => promise.catch((err) => log(`${type}: ${err.message}`));
  if (type === 'audio') {
    ports[0].on('message', (e) => queue.push(Buffer.from(e.data)));
    ports[0].start();
  } else if (type === 'connect') {
    connect(payload).catch((err) => {
      dispose(session);
      session = null;
      log(`connect: ${err.stack}`);
      post('failed', { reason: reasonFor(err) });
    });
  } else if (type === 'disconnect') {
    disconnect();
  } else if (type === 'volume' && session?.sender) {
    quiet(lib.setVolume(session.conn.rtsp, session.conn.sessionUrl, payload * 100));
  } else if (type === 'metadata' && session?.sender) {
    quiet(lib.setMetadata(session.conn.rtsp, session.conn.sessionUrl, payload, session.sender.rtpPosition));
  }
});
