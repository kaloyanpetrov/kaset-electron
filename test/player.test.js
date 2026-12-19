'use strict';
// The playback page can wander off to songs from its own queue. These replay what it reports.
const test = require('node:test');
const assert = require('node:assert');
const electron = require.resolve('electron');
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { ipcMain: { on() {} }, Notification: { isSupported: () => false } } };
const { PlayerService } = require('../src/main/player');

const song = (n, title = `Song ${n}`) => ({ videoId: `id-${n}`, title, durationSeconds: 200 });

async function playing(t, songs, index = 0) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1e6 });
  const data = {};
  const store = { get: (k) => data[k], set: (k, v) => (data[k] = v), flush() {} };
  const p = new PlayerService({ auth: {}, api: { getWatchNext: async () => ({ tracks: [] }) }, store });
  p.loads = [];
  p.seeks = [];
  p._exec = async (code) => {
    const load = /resolveCommand\(\{ watchEndpoint: (\{.*?\}) \}\)/.exec(code);
    if (load) p.loads.push(JSON.parse(load[1]).videoId);
    const seek = /const t = ([\d.]+)/.exec(code);
    if (seek) p.seeks.push(Number(seek[1]));
    return 'router';
  };
  p.ensureWindow = () => ({ webContents: { isLoading: () => false, getURL: () => 'https://music.youtube.com/' }, loadURL() {} });
  p.report = (videoId, progress, extra = {}) =>
    p._onBridgeMessage({ type: 'state', payload: { videoId, title: '', isPlaying: true, progress, duration: 200, ...extra } });
  p.tick = async (ms) => {
    t.mock.timers.tick(ms);
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  await p.playQueue(songs, index);
  p.report(songs[index].videoId, 1);
  p.loads.length = 0;
  return p;
}

test('a song that ends is followed by the next one in the queue, once', async (t) => {
  const p = await playing(t, [song(1), song(2), song(3)]);
  p.report('id-1', 199.8);
  p._onBridgeMessage({ type: 'ended', payload: { videoId: 'id-1' } });
  await p.tick(100);
  p.report('stranger', 0.5, { title: 'Stranger' });
  await p.tick(1500);
  p.report('id-2', 0.5);
  await p.tick(1500);
  assert.equal(p.state.currentTrack.videoId, 'id-2');
  assert.deepEqual(p.loads, ['id-2']);
});

test('the page starting its own song right after ours is cut off at once', async (t) => {
  const p = await playing(t, [song(1), song(2), song(3)]);
  p.report('id-1', 199.5);
  p.report('stranger', 0.1, { title: 'Stranger' });
  await p.tick(0);
  assert.deepEqual(p.loads, ['id-2']);
});

test('the page wandering off just after a song started does not skip that song', async (t) => {
  const p = await playing(t, [song(1), song(2), song(3)], 1);
  p.report('stranger', 0.5, { title: 'Stranger' });
  await p.tick(1300);
  p.report('stranger', 1.8, { title: 'Stranger' });
  await p.tick(0);
  assert.equal(p.state.currentTrack.videoId, 'id-2');
  assert.deepEqual(p.loads, ['id-2']);
  // It can't be played (the page leaves it again): only now move on.
  p.report('id-2', 1);
  p.report('stranger', 0.5, { title: 'Stranger' });
  await p.tick(1300);
  p.report('stranger', 1.8, { title: 'Stranger' });
  await p.tick(0);
  assert.equal(p.state.currentTrack.videoId, 'id-3');
});

test('a later song of the queue does not jump the line', async (t) => {
  const p = await playing(t, [song(1), song(2), song(3), song(4)]);
  p.report('id-1', 199.5);
  p.report('id-4', 0.2, { title: 'Song 4' });
  await p.tick(0);
  assert.equal(p.state.currentTrack.videoId, 'id-2');
});

test('another song answering a request never passes for the requested one', async (t) => {
  const p = await playing(t, [song(1), song(2)]);
  await p.next();
  await p.tick(9000);
  p.report('stranger', 9, { title: 'Stranger', duration: 431 });
  assert.notEqual(p.state.duration, 431);
  assert.equal(p._aliases?.has('stranger') || false, false);
});

test('returning to a song continues where it was', async (t) => {
  const p = await playing(t, [song(1), song(2)]);
  p.report('id-1', 90);
  p.report('stranger', 0.5, { title: 'Stranger' });
  await p.tick(1300);
  p.report('stranger', 1.8, { title: 'Stranger' });
  await p.tick(0);
  p.report('id-1', 0.2);
  await p.tick(0);
  assert.deepEqual(p.seeks, [90]);
});
