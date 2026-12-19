'use strict';
// Port of Kaset's PlayerService + SingletonPlayerWebView.
// One hidden Chromium page keeps the YouTube Music app shell alive and plays audio;
// Kaset owns the queue, shuffle/repeat and metadata, and drives the page through
// its in-page router.
const { BrowserWindow, ipcMain, Notification } = require('electron');
const { EventEmitter } = require('events');
const crypto = require('crypto');
const path = require('path');
const { PARTITION, chromeUserAgent } = require('./auth');
const S = require('./player-scripts');

const uid = () => crypto.randomUUID();

class PlayerService extends EventEmitter {
  constructor({ auth, api, store }) {
    super();
    this.auth = auth;
    this.api = api;
    this.store = store;
    this.win = null;
    this.videoWindowVisible = false;
    this.pending = null; // { videoId, at }
    this.likeOverride = null; // { videoId, status, until }
    this.output = null; // AirPlay speaker in use: { volume, delay, setVolume }
    this.state = {
      currentTrack: null,
      queue: [], // [{ id, song, source: 'user' | 'suggested' }]
      index: -1,
      isPlaying: false,
      isBuffering: false,
      isLoading: false,
      progress: 0,
      duration: 0,
      volume: store.get('volume') ?? 1,
      shuffleMode: store.get('shuffleMode') || 'off',
      repeatMode: store.get('repeatMode') || 'off',
      likeStatus: 'INDIFFERENT',
      isShowingAd: false,
      hasVideo: false,
      showVideo: false,
      outputDelay: 0, // seconds between the page playing a sound and it being heard
      error: null,
      queueVersion: 0,
    };
    this._restoreSession();
    ipcMain.on('kaset-player', (e, msg) => {
      if (!this.win || e.sender !== this.win.webContents) return;
      this._onBridgeMessage(msg);
    });
  }

  // ───────────── playback page ─────────────

  ensureWindow() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.win = new BrowserWindow({
      show: false,
      width: 960,
      height: 540,
      title: 'Kaset Video',
      // Hidden title bar with native window controls, so this window can always be closed
      // when it is on screen (video mode or Google's verification page).
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#000000', symbolColor: '#ffffff', height: 32 },
      autoHideMenuBar: true,
      backgroundColor: '#000000',
      icon: path.join(__dirname, '../renderer/icon.png'),
      skipTaskbar: true,
      webPreferences: {
        partition: PARTITION,
        preload: path.join(__dirname, '../preload/player-preload.js'),
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
      },
    });
    const wc = this.win.webContents;
    wc.setUserAgent(chromeUserAgent());
    wc.setAudioMuted(false);
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('dom-ready', () => this._inject());
    wc.on('did-navigate-in-page', () => this._inject());
    wc.on('did-navigate', async (_e, url) => {
      // Consent interstitial: record "reject all" and continue to where we were going.
      if (/^https:\/\/consent\.(youtube|google)\.com\//.test(url)) {
        await this.auth.ensureConsent();
        let next = 'https://music.youtube.com/';
        try {
          const c = new URL(url).searchParams.get('continue');
          if (c && /^https:\/\/music\.youtube\.com\//.test(c)) next = c;
        } catch {}
        this.win.loadURL(next);
        return;
      }
      // Google's "unusual traffic" check: it needs a human, so bring the window forward
      // and let the user complete it there. Kaset resumes once YouTube Music loads.
      if (/^https:\/\/www\.google\.[a-z.]+\/sorry\//.test(url)) {
        this._set({ isPlaying: false, isLoading: false, error: 'YouTube Music needs you to confirm you are not a robot. Complete the check in the window that opened.' });
        this.win.setSize(520, 640);
        this.win.center();
        this.win.setSkipTaskbar(false);
        this.win.show();
        this._verifying = true;
        return;
      }
      if (this._verifying && /^https:\/\/music\.youtube\.com\//.test(url)) {
        this._verifying = false;
        this._set({ error: null });
        if (!this.state.showVideo) this.win.hide();
      }
    });
    wc.on('render-process-gone', () => {
      this.win = null;
      this._set({ isPlaying: false, error: 'Playback engine stopped. Press play to retry.' });
    });
    this.win.on('close', (e) => {
      if (!this._quitting) {
        e.preventDefault();
        this.setShowVideo(false);
      }
    });
    // Double-click toggles full screen in the video window, like Kaset's video window.
    this.win.loadURL('https://music.youtube.com/');
    return this.win;
  }

  reload() {
    if (this.win && !this.win.isDestroyed()) this.win.loadURL('https://music.youtube.com/');
  }

  destroy() {
    this._quitting = true;
    this._persistSession();
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
  }

  async _inject() {
    if (!this.win) return;
    try {
      await this.win.webContents.executeJavaScript(S.OBSERVER, true);
      await this.win.webContents.executeJavaScript(S.CONTROL.volume(this.output ? 1 : this.state.volume), true);
      if (this.state.showVideo) await this.win.webContents.executeJavaScript(S.VIDEO_MODE_ON, true);
    } catch (err) {
      console.warn('[player] inject failed', err.message);
    }
  }

  async _exec(code) {
    const win = this.ensureWindow();
    const wc = win.webContents;
    // Scripts only make sense on YouTube Music; while another page (consent, robot check) or a
    // navigation is in progress, executeJavaScript would queue up waiting for it to finish.
    if (!/^https:\/\/music\.youtube\.com\//.test(wc.getURL())) return null;
    try {
      return await Promise.race([wc.executeJavaScript(code, true), new Promise((r) => setTimeout(() => r(null), 8000))]);
    } catch (err) {
      console.warn('[player] exec failed', err.message);
      return null;
    }
  }

  _onBridgeMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    const { type, payload } = msg;
    if (type === 'state' || type === 'ready') this._applyObserved(payload || {});
    else if (type === 'ended') this._onEnded(payload || {});
    else if (type === 'media') {
      if (payload === 'next') this.next();
      else if (payload === 'previous') this.previous();
    }
  }

  _applyObserved(s) {
    const track = this.state.currentTrack;
    // A load that the page answered with the same song under another id (e.g. its music video)
    // still counts as loaded once it has been playing a while.
    if (this.pending && track && s.videoId && s.videoId !== track.videoId && s.isPlaying && !s.isAd && sameTitle(s.title, track.title) && Date.now() - this.pending.at > 8000) {
      (this._aliases ||= new Set()).add(s.videoId);
      this.pending = null;
      this._set({ isLoading: false });
    }
    if (this._handleDrift(s)) return;
    const patch = {
      isShowingAd: !!s.isAd,
      isBuffering: !!s.isBuffering,
    };
    const matches = track && (!s.videoId || s.videoId === track.videoId || this._aliases?.has(s.videoId) || (this.pending && Date.now() - this.pending.at > 2500));
    if (this.pending && track && s.videoId === track.videoId && (s.isPlaying || s.duration > 0)) {
      this.pending = null;
      patch.isLoading = false;
    } else if (this.pending && s.videoId && s.videoId !== track?.videoId && s.isPlaying && !s.isAd && Date.now() - this.pending.at > 15000) {
      // Still some other song after the retry: give up on this load and let drift handling act.
      this.pending = null;
      patch.isLoading = false;
      this._set(patch);
      return;
    }
    if (matches && !s.isAd && this._resumeAt && !this.pending && s.isPlaying) {
      const at = this._resumeAt;
      this._resumeAt = 0;
      this._set(patch);
      this.seek(at);
      return;
    }
    if (matches && !s.isAd) {
      patch.isPlaying = !!s.isPlaying;
      if (!this.pending) {
        patch.progress = s.progress || 0;
        if (s.duration) patch.duration = s.duration;
      }
    } else if (s.isAd) {
      patch.isPlaying = !!s.isPlaying;
    }
    if (track && s.videoId === track.videoId) {
      if (this.likeOverride && this.likeOverride.videoId === track.videoId && Date.now() < this.likeOverride.until) {
        patch.likeStatus = this.likeOverride.status;
      } else if (s.likeStatus) {
        patch.likeStatus = s.likeStatus;
      }
      patch.hasVideo = !!s.hasVideoToggle || isVideoType(track);
    }
    this._set(patch);
  }

  /**
   * The page has a queue of its own and can move to another song by itself. Kaset owns the
   * queue, so when the page drifts we go on with ours. Returns true when it took over the update.
   */
  _handleDrift(s) {
    const track = this.state.currentTrack;
    if (!track || !s.videoId || s.isAd || this.pending) return false;
    if (s.videoId === track.videoId || (this._aliases && this._aliases.has(s.videoId))) {
      this._drift = null;
      return false;
    }
    // Same song under a different id (audio track vs. music video): remember it, don't skip.
    if (sameTitle(s.title, track.title)) {
      (this._aliases ||= new Set()).add(s.videoId);
      return false;
    }
    if (!s.isPlaying && !(s.duration > 0)) return false;
    const finished = this._nearEnd();
    if (!finished) {
      // Debounce brief mismatches while the router swaps tracks.
      const now = Date.now();
      if (!this._drift || this._drift.videoId !== s.videoId) {
        this._drift = { videoId: s.videoId, since: now };
        return true;
      }
      if (now - this._drift.since < 1200) return true;
    }
    this._drift = null;
    const { queue, index, progress, repeatMode } = this.state;
    const upcoming = queue[index + 1]?.song;
    if (finished && repeatMode !== 'one' && upcoming && upcoming.videoId === s.videoId) {
      // The page is already playing our next song: adopt it without reloading.
      const song = upcoming;
      this._aliases = null;
      this._set({
        index: index + 1,
        currentTrack: song,
        progress: s.progress || 0,
        duration: s.duration || song.durationSeconds || 0,
        isPlaying: !!s.isPlaying,
        isLoading: false,
        likeStatus: s.likeStatus || song.likeStatus || 'INDIFFERENT',
        hasVideo: !!s.hasVideoToggle || isVideoType(song),
      });
      this.emit('track', song);
      this._persistSessionSoon();
      if (index + 1 >= queue.length - 2) this._appendRadio(song).catch(() => {});
      return true;
    }
    const entry = queue[index];
    if (finished) {
      this._finishTrack();
    } else if (this._recovered !== entry?.id) {
      // Our song was cut short: return to it. If the page leaves it again it can't be played.
      this._recovered = entry?.id;
      this._loadIndex(index, { resumeAt: progress }).catch(() => {});
    } else {
      this.next({ auto: true }).catch(() => {});
    }
    return true;
  }

  /** Whether the current song had played to its end when last heard from. */
  _nearEnd() {
    const { progress, duration } = this.state;
    return duration > 0 && progress >= duration - 2;
  }

  _finishTrack() {
    if (this.state.repeatMode === 'one') this._loadIndex(this.state.index).catch(() => {});
    else this.next({ auto: true }).catch(() => {});
  }

  _onEnded(s) {
    const track = this.state.currentTrack;
    if (!track || this.pending || (s.videoId && s.videoId !== track.videoId && !this._aliases?.has(s.videoId))) return;
    this._finishTrack();
  }

  // ───────────── state ─────────────

  _set(patch, { queueChanged = false } = {}) {
    let changed = false;
    for (const k of Object.keys(patch)) {
      if (this.state[k] !== patch[k]) {
        this.state[k] = patch[k];
        changed = true;
      }
    }
    if (queueChanged) {
      this.state.queueVersion++;
      changed = true;
    }
    if (changed) this.emit('state', this.snapshot(queueChanged));
  }

  snapshot(includeQueue = true) {
    const s = { ...this.state };
    if (!includeQueue) delete s.queue;
    return s;
  }

  _persistSession() {
    const { queue, index, progress } = this.state;
    this.store.set('lastSession', queue.length ? { queue: queue.slice(0, 300), index, progress } : null);
    this.store.flush();
  }

  _restoreSession() {
    const last = this.store.get('lastSession');
    if (!last || !Array.isArray(last.queue) || !last.queue.length) return;
    const index = Math.min(Math.max(0, last.index || 0), last.queue.length - 1);
    this.state.queue = last.queue;
    this.state.index = index;
    this.state.currentTrack = last.queue[index]?.song || null;
    this.state.progress = last.progress || 0;
    this.state.duration = this.state.currentTrack?.durationSeconds || 0;
    this._restoredNeedsLoad = true;
  }

  // ───────────── public API (IPC) ─────────────

  /** Replace the queue with `songs` and start at `startIndex`. */
  async playQueue(songs, startIndex = 0, { shuffle = false } = {}) {
    songs = (songs || []).filter((s) => s && s.videoId);
    if (!songs.length) return;
    let entries = songs.map((song) => ({ id: uid(), song, source: 'user' }));
    let index = Math.min(Math.max(0, startIndex), entries.length - 1);
    if (shuffle || this.state.shuffleMode !== 'off') {
      const first = shuffle ? entries[Math.floor(Math.random() * entries.length)] : entries[index];
      const rest = shuffleArray(entries.filter((e) => e !== first));
      entries = [first, ...rest];
      index = 0;
      if (shuffle && this.state.shuffleMode === 'off') this.store.set('shuffleMode', (this.state.shuffleMode = 'on'));
    }
    this._set({ queue: entries, index }, { queueChanged: true });
    await this._loadIndex(index);
    if (this.state.shuffleMode === 'smart') this._fillSmartShuffle();
  }

  async playSong(song) {
    // Like Kaset: playing a single song starts a radio queue seeded by it.
    await this.playQueue([song], 0);
    this._appendRadio(song).catch(() => {});
  }

  async playPlaylist({ playlistId, videoId, params, shuffle = false }) {
    this._set({ isLoading: true, error: null });
    try {
      const next = await this.api.getWatchNext({ playlistId, videoId, params });
      if (!next.tracks.length) throw new Error('This playlist has no playable songs.');
      await this.playQueue(next.tracks, 0, { shuffle });
    } catch (err) {
      this._set({ isLoading: false, error: err.message });
      throw err;
    }
  }

  async startRadio(song) {
    this._set({ isLoading: true });
    const next = await this.api.getWatchNext({ videoId: song.videoId, radio: true });
    const tracks = next.tracks.length ? next.tracks : [song];
    if (tracks[0].videoId !== song.videoId) tracks.unshift(song);
    await this.playQueue(tracks, 0);
  }

  playNext(songs) {
    songs = [].concat(songs).filter((s) => s && s.videoId);
    if (!songs.length) return;
    if (!this.state.currentTrack) return this.playQueue(songs, 0);
    const queue = [...this.state.queue];
    queue.splice(this.state.index + 1, 0, ...songs.map((song) => ({ id: uid(), song, source: 'user' })));
    this._set({ queue }, { queueChanged: true });
  }

  addToQueue(songs) {
    songs = [].concat(songs).filter((s) => s && s.videoId);
    if (!songs.length) return;
    if (!this.state.currentTrack) return this.playQueue(songs, 0);
    const queue = [...this.state.queue, ...songs.map((song) => ({ id: uid(), song, source: 'user' }))];
    this._set({ queue }, { queueChanged: true });
  }

  removeFromQueue(entryId) {
    const idx = this.state.queue.findIndex((e) => e.id === entryId);
    if (idx < 0 || idx === this.state.index) return;
    const queue = this.state.queue.filter((e) => e.id !== entryId);
    const index = idx < this.state.index ? this.state.index - 1 : this.state.index;
    this._set({ queue, index }, { queueChanged: true });
  }

  moveInQueue(from, to) {
    const queue = [...this.state.queue];
    if (from < 0 || from >= queue.length || to < 0 || to >= queue.length) return;
    const current = queue[this.state.index];
    const [item] = queue.splice(from, 1);
    queue.splice(to, 0, item);
    this._set({ queue, index: queue.indexOf(current) }, { queueChanged: true });
  }

  clearQueue() {
    const current = this.state.queue[this.state.index];
    this._set({ queue: current ? [current] : [], index: current ? 0 : -1 }, { queueChanged: true });
  }

  async playFromQueue(entryId) {
    const idx = this.state.queue.findIndex((e) => e.id === entryId);
    if (idx >= 0) await this._loadIndex(idx);
  }

  async _loadIndex(index, { resumeAt = 0 } = {}) {
    const entry = this.state.queue[index];
    if (!entry) return;
    const song = entry.song;
    this.pending = { videoId: song.videoId, at: Date.now() };
    this._aliases = null;
    this._drift = null;
    this._resumeAt = resumeAt > 5 ? resumeAt : 0;
    if (this._recovered !== entry.id) this._recovered = null;
    this._restoredNeedsLoad = false;
    this._set({
      index,
      currentTrack: song,
      progress: this._resumeAt,
      duration: song.durationSeconds || 0,
      isLoading: true,
      isPlaying: false,
      error: null,
      likeStatus: song.likeStatus || 'INDIFFERENT',
      hasVideo: isVideoType(song),
    });
    this.emit('track', song);
    const win = this.ensureWindow();
    const loaded = !win.webContents.isLoading() && /music\.youtube\.com/.test(win.webContents.getURL());
    let mode = null;
    if (loaded) mode = await this._exec(S.loadVideoScript(song.videoId));
    if (mode !== 'router') {
      win.loadURL(`https://music.youtube.com/watch?v=${encodeURIComponent(song.videoId)}`);
    }
    // Fallback: if the router didn't take the command, do a full navigation.
    const requested = song.videoId;
    clearTimeout(this._routerFallback);
    this._routerFallback = setTimeout(() => {
      if (this.pending && this.pending.videoId === requested && this.state.currentTrack?.videoId === requested) {
        win.loadURL(`https://music.youtube.com/watch?v=${encodeURIComponent(requested)}`);
      }
    }, 6000);
    this._persistSessionSoon();
    if (this.state.index >= this.state.queue.length - 2) this._appendRadio(song).catch(() => {});
    if (this.state.shuffleMode === 'smart') this._fillSmartShuffle();
  }

  _persistSessionSoon() {
    clearTimeout(this._persistTimer);
    this._persistTimer = setTimeout(() => this._persistSession(), 1500);
  }

  async togglePlayPause() {
    if (!this.state.currentTrack) return;
    if (this._restoredNeedsLoad) {
      await this._loadIndex(this.state.index, { resumeAt: this.state.progress });
      return;
    }
    if (this.state.isPlaying) {
      this._set({ isPlaying: false });
      await this._exec(S.CONTROL.pause);
    } else {
      this._set({ isPlaying: true });
      await this._exec(S.CONTROL.play);
    }
  }

  async play() {
    if (!this.state.isPlaying) await this.togglePlayPause();
  }
  async pause() {
    if (this.state.isPlaying) await this.togglePlayPause();
  }

  async next({ auto = false } = {}) {
    const { queue, index, repeatMode } = this.state;
    if (!queue.length) return;
    if (index + 1 < queue.length) return this._loadIndex(index + 1);
    if (repeatMode === 'all') return this._loadIndex(0);
    // End of queue: continue with radio suggestions (YouTube Music autoplay behaviour).
    const last = queue[queue.length - 1]?.song;
    if (last) {
      const added = await this._appendRadio(last).catch(() => 0);
      if (added) return this._loadIndex(index + 1);
    }
    if (auto) this._set({ isPlaying: false });
  }

  async previous() {
    if (this.state.progress > 3) return this.seek(0);
    const { index } = this.state;
    if (index > 0) return this._loadIndex(index - 1);
    return this.seek(0);
  }

  async seek(seconds) {
    this._resumeAt = 0;
    this._set({ progress: seconds });
    await this._exec(S.CONTROL.seek(seconds));
  }

  async setVolume(volume) {
    volume = Math.max(0, Math.min(1, Number(volume) || 0));
    this._set({ volume });
    if (this.output) return this.output.setVolume(volume);
    this.store.set('volume', volume);
    await this._exec(S.CONTROL.volume(volume));
  }

  /**
   * Sends the sound to an AirPlay speaker, or back to this PC with null. While a speaker is
   * in use the volume control is the speaker's, and the PC's own volume is kept for later.
   */
  async setOutput(output) {
    this.output = output;
    const volume = output ? output.volume : this.store.get('volume') ?? 1;
    this._set({ volume, outputDelay: output ? output.delay : 0 });
    await this._exec(S.CONTROL.volume(output ? 1 : volume));
  }

  cycleShuffle() {
    const order = ['off', 'on', 'smart'];
    const next = order[(order.indexOf(this.state.shuffleMode) + 1) % order.length];
    this.setShuffleMode(next);
  }

  toggleShuffle() {
    this.setShuffleMode(this.state.shuffleMode === 'off' ? 'on' : 'off');
  }

  setShuffleMode(mode) {
    this.store.set('shuffleMode', mode);
    const { queue, index } = this.state;
    let newQueue = queue;
    if (mode === 'on' && queue.length > 1) {
      const head = queue.slice(0, index + 1);
      newQueue = [...head, ...shuffleArray(queue.slice(index + 1))];
    } else if (mode === 'off') {
      newQueue = queue.filter((e, i) => e.source !== 'suggested' || i <= index);
    }
    this._set({ shuffleMode: mode, queue: newQueue, index: newQueue.indexOf(queue[index]) }, { queueChanged: newQueue !== queue });
    if (mode === 'smart') this._fillSmartShuffle();
  }

  cycleRepeat() {
    const order = ['off', 'all', 'one'];
    const mode = order[(order.indexOf(this.state.repeatMode) + 1) % order.length];
    this.store.set('repeatMode', mode);
    this._set({ repeatMode: mode });
  }

  async rate(rating) {
    const track = this.state.currentTrack;
    if (!track) return;
    const current = this.state.likeStatus;
    const target = rating === 'like' ? (current === 'LIKE' ? 'none' : 'like') : current === 'DISLIKE' ? 'none' : 'dislike';
    const status = target === 'like' ? 'LIKE' : target === 'dislike' ? 'DISLIKE' : 'INDIFFERENT';
    this.likeOverride = { videoId: track.videoId, status, until: Date.now() + 8000 };
    this._set({ likeStatus: status });
    try {
      await this.api.rate(track.videoId, target);
    } catch (err) {
      this.likeOverride = null;
      this._set({ likeStatus: current });
      throw err;
    }
    if (target === 'dislike') this.next();
    return status;
  }

  async setShowVideo(show) {
    const win = this.ensureWindow();
    show = !!show;
    this._set({ showVideo: show });
    if (show) {
      await this._exec(S.VIDEO_MODE_ON);
      win.setSkipTaskbar(false);
      win.setTitle(`${this.state.currentTrack?.title || 'Video'} — Kaset`);
      win.show();
    } else {
      await this._exec(S.VIDEO_MODE_OFF);
      if (!win.isDestroyed()) {
        win.setFullScreen(false);
        win.hide();
        win.setSkipTaskbar(true);
      }
    }
  }

  // ───────────── radio / smart shuffle ─────────────

  async _appendRadio(seed) {
    if (this._radioInFlight) return 0;
    this._radioInFlight = true;
    try {
      const next = await this.api.getWatchNext({ videoId: seed.videoId, radio: true });
      const have = new Set(this.state.queue.map((e) => e.song.videoId));
      const fresh = next.tracks.filter((t) => !have.has(t.videoId));
      if (!fresh.length) return 0;
      const queue = [...this.state.queue, ...fresh.map((song) => ({ id: uid(), song, source: 'suggested' }))];
      this._set({ queue }, { queueChanged: true });
      return fresh.length;
    } finally {
      this._radioInFlight = false;
    }
  }

  /** Smart Shuffle: blend a recommendation after every two upcoming tracks (ADR-0025 cadence). */
  async _fillSmartShuffle() {
    if (this._smartInFlight || !this.state.currentTrack) return;
    this._smartInFlight = true;
    try {
      const { queue, index } = this.state;
      const upcoming = queue.slice(index + 1);
      if (upcoming.slice(0, 6).some((e) => e.source === 'suggested')) return;
      const next = await this.api.getWatchNext({ videoId: this.state.currentTrack.videoId, radio: true });
      const have = new Set(queue.map((e) => e.song.videoId));
      const suggestions = next.tracks.filter((t) => !have.has(t.videoId)).slice(0, 5);
      const blended = [];
      let s = 0;
      upcoming.forEach((e, i) => {
        blended.push(e);
        if ((i + 1) % 2 === 0 && s < suggestions.length) blended.push({ id: uid(), song: suggestions[s++], source: 'suggested' });
      });
      while (s < suggestions.length && blended.length < 4) blended.push({ id: uid(), song: suggestions[s++], source: 'suggested' });
      const newQueue = [...queue.slice(0, index + 1), ...blended];
      this._set({ queue: newQueue }, { queueChanged: true });
    } catch {
      /* ignore */
    } finally {
      this._smartInFlight = false;
    }
  }

  notifyTrack(song) {
    if (!this.store.get('showNotifications') || !Notification.isSupported()) return;
    try {
      new Notification({ title: song.title, body: song.subtitle || (song.artists || []).map((a) => a.name).join(', '), silent: true }).show();
    } catch {
      /* ignore */
    }
  }
}

function norm(t) {
  return String(t || '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function sameTitle(a, b) {
  return !!norm(a) && norm(a) === norm(b);
}

function isVideoType(song) {
  if (!song) return false;
  if (song.kind === 'video') return true;
  return !!song.musicVideoType && song.musicVideoType !== 'MUSIC_VIDEO_TYPE_ATV';
}

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

module.exports = { PlayerService };
