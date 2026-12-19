'use strict';
// Casts Kaset's audio to an AirPlay 2 speaker such as a HomePod.
//   discovery.js  finds speakers on the network
//   capture.*     hidden page that records the playback page's audio
//   worker.js     separate process that runs the AirPlay session
const { BrowserWindow, MessageChannelMain, ipcMain, powerMonitor, session, utilityProcess } = require('electron');
const { EventEmitter } = require('events');
const crypto = require('crypto');
const path = require('path');
const { scan } = require('./discovery');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const PROBLEMS = {
  pairing: (n) => `${n} refused the connection. In the Home app on your iPhone, open Home Settings > Speakers & TV and allow everyone on the same network.`,
  ports: () => 'Another app is using the AirPlay timing ports (UDP 319 and 320). Close other AirPlay apps and try again.',
  unsupported: (n) => `${n} uses a kind of AirPlay that Kaset doesn't support yet.`,
  unreachable: (n) => `Couldn't reach ${n}. Check that this PC is on the same network and that Windows Firewall allows Kaset.`,
  capture: () => "Couldn't capture Kaset's audio for AirPlay.",
  failed: (n) => `Couldn't connect to ${n}.`,
};
PROBLEMS.refused = PROBLEMS.pairing;

class AirPlayService extends EventEmitter {
  constructor({ player, store }) {
    super();
    this.player = player;
    this.store = store;
    this.state = { scanning: false, devices: [], device: null, status: 'off', error: null }; // status: off | connecting | on
    this.worker = null;
    this.captureWin = null;
    this._job = Promise.resolve(); // connects and disconnects run one after the other
    player.on('track', () => this._sendMetadata());
    ipcMain.on('airplay-capture-ended', (e) => {
      if (this.captureWin && e.sender === this.captureWin.webContents) this._restartCapture();
    });
    powerMonitor.on('suspend', () => this.disconnect());
  }

  _set(patch) {
    Object.assign(this.state, patch);
    this.emit('state', this.state);
  }

  async scan() {
    if (this.state.scanning) return;
    this._set({ scanning: true, error: null });
    try {
      const devices = await scan({ onDevices: (found) => this._set({ devices: merge(this.state.devices, found) }) });
      this._set({ devices });
    } catch (err) {
      console.warn('[airplay] scan failed', err.message);
    } finally {
      this._set({ scanning: false });
    }
  }

  connect(id) {
    const device = this.state.devices.find((d) => d.id === id);
    if (!device) throw new Error('That speaker is no longer available.');
    return this._queue(async () => {
      await this._stop();
      this._set({ device, status: 'connecting', error: null });
      try {
        await this._start(device);
      } catch (err) {
        console.warn('[airplay] connect failed', err.message);
        await this._stop();
        this._set({ error: (PROBLEMS[err.reason] || PROBLEMS.failed)(device.name) });
      }
    });
  }

  disconnect() {
    return this._queue(() => this._stop());
  }

  destroy() {
    const { worker } = this;
    this.worker = null;
    worker?.kill();
    if (this.captureWin && !this.captureWin.isDestroyed()) this.captureWin.destroy();
  }

  _queue(job) {
    this._job = this._job.then(job).catch((err) => console.warn('[airplay]', err.message));
    return this._job;
  }

  async _start(device) {
    const worker = (this.worker = utilityProcess.fork(path.join(__dirname, 'worker.js'), [], { serviceName: 'Kaset AirPlay' }));
    const volumes = this.store.get('airplayVolumes') || {};
    const { volume, delay } = await new Promise((resolve, reject) => {
      const fail = (reason) => reject(Object.assign(new Error(reason), { reason }));
      worker.on('message', ({ type, payload }) => {
        if (type === 'connected') resolve(payload);
        else if (type === 'failed') fail(payload.reason);
        else if (type === 'ended') this._onLost(worker, payload.reason), fail('failed');
        else if (type === 'noClock') this._onNoClock(worker);
        else if (type === 'log') console.log('[airplay]', payload);
      });
      worker.on('exit', () => (this._onLost(worker, 'exit'), fail('failed')));
      worker.postMessage({
        type: 'connect',
        payload: { host: device.host, port: device.port, identity: this._identity(), volume: volumes[device.id] },
      });
    });
    try {
      await this._startCapture();
    } catch (err) {
      throw Object.assign(err, { reason: 'capture' });
    }
    if (worker.lost) throw new Error('speaker left');
    // Capturing has silenced the PC's own speakers, so only now is it safe for the playback
    // page to go to full volume: from here on the speaker's level is the volume.
    await this.player.setOutput({
      volume,
      delay,
      setVolume: (v) => {
        worker.postMessage({ type: 'volume', payload: v });
        this.store.set('airplayVolumes', { ...this.store.get('airplayVolumes'), [device.id]: v });
      },
    });
    this._set({ status: 'on' });
    this._sendMetadata();
  }

  async _stop() {
    const { worker } = this;
    this.worker = null;
    if (this.player.output) {
      // Back to the PC's volume before its speakers are unmuted. The page glides for 90 ms.
      await this.player.setOutput(null);
      await wait(150);
    }
    await this._stopCapture();
    if (worker) await stopWorker(worker);
    this._set({ device: null, status: 'off' });
  }

  /** The speaker went away by itself: pause instead of carrying on out loud on the PC. */
  _onLost(worker, reason) {
    worker.lost = true;
    if (this.worker !== worker || this.state.status !== 'on') return;
    const { name } = this.state.device;
    console.warn('[airplay] lost', reason);
    this._queue(async () => {
      if (this.worker !== worker) return;
      await this.player.pause();
      await this._stop();
      this._set({ error: `Lost the connection to ${name}.` });
    });
  }

  _onNoClock(worker) {
    if (this.worker !== worker) return;
    this._set({ error: `${this.state.device.name} is connected but can't sync with this PC, so it may stay silent. Allow Kaset through Windows Firewall, then connect again.` });
  }

  /** Stable id, so the speaker sees the same sender every time. */
  _identity() {
    let id = this.store.get('airplayIdentity');
    if (!/^[0-9a-f]{16}$/.test(id || '')) {
      id = crypto.randomBytes(8).toString('hex');
      this.store.set('airplayIdentity', id);
    }
    return id;
  }

  _sendMetadata() {
    const track = this.player.state.currentTrack;
    if (!track || !this.worker || this.state.status !== 'on') return;
    this.worker.postMessage({
      type: 'metadata',
      payload: {
        title: track.title || '',
        artist: (track.artists || []).map((a) => a.name).join(', ') || track.subtitle || '',
        album: track.album?.name || '',
        durationMs: (track.durationSeconds || 0) * 1000,
      },
    });
  }

  async _startCapture() {
    const ses = session.fromPartition('kaset-airplay'); // in memory, separate from the sign-in
    ses.setDisplayMediaRequestHandler((_request, callback) => {
      const frame = this.player.ensureWindow().webContents.mainFrame;
      callback({ video: frame, audio: frame, enableLocalEcho: false });
    });
    const win = (this.captureWin = new BrowserWindow({
      show: false,
      width: 200,
      height: 100,
      webPreferences: {
        session: ses,
        preload: path.join(__dirname, '../../preload/capture-preload.js'),
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
      },
    }));
    await win.loadFile(path.join(__dirname, 'capture.html'));
    const { port1, port2 } = new MessageChannelMain();
    win.webContents.postMessage('airplay-audio-port', null, [port1]);
    this.worker.postMessage({ type: 'audio' }, [port2]);
    await win.webContents.executeJavaScript('startCapture()', true);
  }

  async _stopCapture() {
    const win = this.captureWin;
    this.captureWin = null;
    if (win && !win.isDestroyed()) win.destroy();
  }

  /** The playback page was replaced (a crash or a full reload): record the new one. */
  _restartCapture() {
    const win = this.captureWin;
    clearTimeout(this._restartTimer);
    this._restartTimer = setTimeout(() => {
      if (!win || win !== this.captureWin || win.isDestroyed()) return;
      win.webContents.executeJavaScript('startCapture()', true).catch((err) => {
        console.warn('[airplay] capture restart failed', err.message);
        this.disconnect().then(() => this._set({ error: PROBLEMS.capture() }));
      });
    }, 500);
  }
}

/** Keeps speakers already on the list while a new search is still filling in. */
function merge(known, found) {
  const ids = new Set(found.map((d) => d.id));
  return [...found, ...known.filter((d) => !ids.has(d.id))];
}

async function stopWorker(worker) {
  const gone = new Promise((r) => worker.once('exit', r));
  const bye = new Promise((r) => worker.on('message', (m) => m.type === 'disconnected' && r()));
  worker.postMessage({ type: 'disconnect' });
  await Promise.race([bye, gone, wait(1500)]);
  worker.kill();
  await Promise.race([gone, wait(1500)]);
}

module.exports = { AirPlayService };
