'use strict';
// Kaset for Windows — main process. Mirrors Kaset's KasetApp / AppDelegate:
// a single main window, background audio when the window closes, a mini player,
// a kaset:// URL scheme and media integration.
const { app, BrowserWindow, ipcMain, nativeTheme, Menu, Notification, Tray, shell, clipboard, nativeImage, dialog, screen } = require('electron');
const path = require('path');
const { Store } = require('./store');
const { AuthService } = require('./auth');
const { YTMusicClient } = require('./ytmusic');
const { PlayerService } = require('./player');
const { getLyrics } = require('./lyrics');
const { Updater } = require('./updater');
const { AirPlayService } = require('./airplay');

const isDev = process.argv.includes('--dev');
const ICON = path.join(__dirname, '../renderer/icon.png');

app.setAppUserModelId('com.kaset.windows');
// Media keys + SMTC come from the playback page's Media Session.
app.commandLine.appendSwitch('enable-features', 'HardwareMediaKeyHandling,MediaSessionService');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

// Portable mode: keep all app data (settings, sign-in session, cache) in a `data`
// folder next to Kaset.exe instead of %APPDATA%. When running from source it goes
// in the project's own `data` folder. Falls back to the default only if the
// folder can't be written to (for example under Program Files).
(function usePortableDataFolder() {
  const fs = require('fs');
  const base = app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '../..');
  const dir = path.join(base, 'data');
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    app.setPath('userData', dir);
    app.setPath('sessionData', dir);
    app.setPath('crashDumps', path.join(dir, 'Crashpad'));
    app.setAppLogsPath(path.join(dir, 'logs'));
  } catch (err) {
    console.warn('[app] portable data folder unavailable, using default', err.message);
  }
})();

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let store, auth, api, player, updater, airplay;
let mainWindow = null;
let miniWindow = null;
let tray = null;
let quitting = false;

function rendererFile() {
  return path.join(__dirname, '../renderer/index.html');
}

function broadcast(channel, payload) {
  for (const w of [mainWindow, miniWindow]) {
    if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
  }
}

function applyTheme() {
  const pref = store.get('appearance');
  nativeTheme.themeSource = pref === 'light' || pref === 'dark' ? pref : 'system';
}

function createMainWindow() {
  const saved = store.get('windowBounds');
  const display = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.min(saved?.width || 1280, display.width);
  const height = Math.min(saved?.height || 820, display.height);
  mainWindow = new BrowserWindow({
    width,
    height,
    x: saved?.x,
    y: saved?.y,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    show: false,
    title: 'Kaset',
    icon: ICON,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#191919' : '#f5f5f7',
    roundedCorners: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/app-preload.js'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });
  if (saved?.maximized) mainWindow.maximize();
  mainWindow.loadFile(rendererFile());
  mainWindow.once('ready-to-show', () => mainWindow.show());
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });

  const sendWindowState = () =>
    mainWindow.webContents.send('window:state', {
      maximized: mainWindow.isMaximized(),
      fullscreen: mainWindow.isFullScreen(),
      focused: mainWindow.isFocused(),
    });
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'focus', 'blur']) mainWindow.on(ev, sendWindowState);

  const saveBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) return;
    store.set('windowBounds', { ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() });
  };
  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);

  mainWindow.on('close', (e) => {
    // Background audio: closing the window keeps music playing (Kaset behaviour).
    if (!quitting && store.get('closeToTray')) {
      e.preventDefault();
      mainWindow.hide();
      showTrayHint();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    if (!quitting && !store.get('closeToTray')) app.quit();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });
}

function showMainWindow() {
  if (!mainWindow) createMainWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function toggleMiniPlayer() {
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.close();
    showMainWindow();
    return false;
  }
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  miniWindow = new BrowserWindow({
    width: 320,
    height: 380,
    x: width - 340,
    y: height - 400,
    frame: false,
    resizable: true,
    minWidth: 260,
    minHeight: 300,
    alwaysOnTop: true,
    skipTaskbar: false,
    title: 'Kaset Mini Player',
    icon: ICON,
    backgroundColor: '#00000000',
    transparent: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/app-preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  miniWindow.loadFile(rendererFile(), { query: { mini: '1' } });
  miniWindow.on('closed', () => {
    miniWindow = null;
    broadcast('player:state', { ...player.snapshot(false), isMiniPlayerVisible: false });
  });
  if (mainWindow) mainWindow.hide();
  return true;
}

function ensureTray() {
  if (tray) return;
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Kaset');
  tray.on('click', showMainWindow);
  updateTrayMenu();
}

/** Windows tucks new tray icons away, so say once where Kaset went. */
function showTrayHint() {
  if (store.get('trayHintShown') || !Notification.isSupported()) return;
  store.set('trayHintShown', true);
  const note = new Notification({ title: 'Kaset is still running', body: 'Find it in the system tray. Right-click the icon there to quit.', silent: true });
  note.on('click', showMainWindow);
  note.show();
}

let trayShows = '';
function updateTrayMenu() {
  if (!tray) return;
  const s = player.state;
  const track = s.currentTrack;
  // This runs several times a second during playback, and replacing the menu closes it
  // under the pointer. Only touch it when something in it changes.
  const shows = JSON.stringify([track?.title, track?.subtitle, s.isPlaying]);
  if (shows === trayShows) return;
  trayShows = shows;
  tray.setToolTip(track ? `${track.title} — ${track.subtitle || ''}` : 'Kaset');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(track ? [{ label: track.title, enabled: false }, { type: 'separator' }] : []),
      { label: s.isPlaying ? 'Pause' : 'Play', enabled: !!track, click: () => player.togglePlayPause() },
      { label: 'Next', enabled: !!track, click: () => player.next() },
      { label: 'Previous', enabled: !!track, click: () => player.previous() },
      { type: 'separator' },
      { label: 'Show Kaset', click: showMainWindow },
      { label: 'Mini Player', click: toggleMiniPlayer },
      { type: 'separator' },
      { label: 'Quit Kaset', click: () => app.quit() },
    ])
  );
}

function handleUrl(url) {
  // kaset://play?v=VIDEO_ID  (docs/url-scheme.md)
  try {
    const u = new URL(url);
    const v = u.searchParams.get('v') || u.searchParams.get('id');
    if ((u.host === 'play' || u.pathname.includes('play')) && v && /^[A-Za-z0-9_-]{11}$/.test(v)) {
      player.playSong({ videoId: v, title: 'Loading…', subtitle: '', artists: [], kind: 'song' }).catch(() => {});
    }
  } catch {
    /* ignore */
  }
}

// ───────────── IPC ─────────────

const handlers = {
  // auth
  'auth.state': () => auth.state,
  'auth.login': () => auth.startLogin(mainWindow),
  'auth.logout': async () => {
    await auth.signOut();
    api.cache.invalidate();
    player.reload();
  },
  'auth.importCookies': (header) => auth.importCookieHeader(header),
  // api
  'api.account': () => api.getAccount(),
  'api.home': (force) => api.getHome(force),
  'api.continuation': (token) => api.getContinuation(token),
  'api.explore': () => api.getExplore(),
  'api.charts': () => api.getCharts(),
  'api.moods': () => api.getMoodsAndGenres(),
  'api.newReleases': () => api.getNewReleases(),
  'api.podcasts': () => api.getPodcasts(),
  'api.history': () => api.getHistory(),
  'api.library': (kind) => api.getLibrary(kind),
  'api.browse': (id, params) => api.getBrowsePage(id, params),
  'api.playlist': (id) => api.getPlaylist(id),
  'api.artist': (id) => api.getArtist(id),
  'api.search': (q, filter) => api.search(q, filter),
  'api.suggestions': (q) => api.searchSuggestions(q),
  'api.watchNext': (opts) => api.getWatchNext(opts),
  'api.rate': (videoId, rating) => api.rate(videoId, rating),
  'api.ratePlaylist': (id, rating) => api.ratePlaylist(id, rating),
  'api.subscribe': (channelId, v) => api.subscribe(channelId, v),
  'api.createPlaylist': (title, desc, privacy, ids) => api.createPlaylist(title, desc, privacy, ids),
  'api.deletePlaylist': (id) => api.deletePlaylist(id),
  'api.addToPlaylist': (pid, vid) => api.addToPlaylist(pid, vid),
  'api.removeFromPlaylist': (pid, vid, setVid) => api.removeFromPlaylist(pid, vid, setVid),
  'api.playlistOptions': () => api.getAddToPlaylistOptions(),
  // player
  'player.state': () => ({ ...player.snapshot(true), isMiniPlayerVisible: !!miniWindow }),
  'player.playQueue': (songs, i, opts) => player.playQueue(songs, i, opts),
  'player.playSong': (song) => player.playSong(song),
  'player.playPlaylist': (opts) => player.playPlaylist(opts),
  'player.startRadio': (song) => player.startRadio(song),
  'player.playNext': (songs) => player.playNext(songs),
  'player.addToQueue': (songs) => player.addToQueue(songs),
  'player.removeFromQueue': (id) => player.removeFromQueue(id),
  'player.moveInQueue': (a, b) => player.moveInQueue(a, b),
  'player.clearQueue': () => player.clearQueue(),
  'player.playFromQueue': (id) => player.playFromQueue(id),
  'player.toggle': () => player.togglePlayPause(),
  'player.next': () => player.next(),
  'player.previous': () => player.previous(),
  'player.seek': (t) => player.seek(t),
  'player.setVolume': (v) => player.setVolume(v),
  'player.cycleShuffle': () => player.cycleShuffle(),
  'player.toggleShuffle': () => player.toggleShuffle(),
  'player.cycleRepeat': () => player.cycleRepeat(),
  'player.rate': (r) => player.rate(r),
  'player.setShowVideo': (v) => player.setShowVideo(v),
  'player.toggleMini': () => toggleMiniPlayer(),
  // airplay
  'airplay.state': () => airplay.state,
  'airplay.scan': () => airplay.scan(),
  'airplay.connect': (id) => airplay.connect(id),
  'airplay.disconnect': () => airplay.disconnect(),
  'lyrics.get': (song) => getLyrics(api, song),
  // settings
  'settings.all': () => store.all(),
  'settings.set': (key, value) => {
    store.set(key, value);
    if (key === 'appearance') applyTheme();
    if (key === 'contentLanguage') api.cache.invalidate();
    if (key === 'autoCheckUpdates' && updater) value === false ? updater.stopAutoCheck() : updater.startAutoCheck(0);
    broadcast('settings:changed', store.all());
    return true;
  },
  // updates
  'update.state': () => updater.state,
  'update.check': () => updater.check(),
  'update.install': () => updater.install(),
  'update.openPage': () => updater.openReleasePage(),
  // shell
  'shell.openExternal': (url) => (/^https?:\/\//.test(url) ? shell.openExternal(url) : null),
  'clipboard.write': (text) => clipboard.writeText(String(text)),
  'app.showMain': () => showMainWindow(),
  'app.quit': () => app.quit(),
  'app.version': () => app.getVersion(),
  'app.confirm': async (opts) => {
    const res = await dialog.showMessageBox(BrowserWindow.getFocusedWindow() || mainWindow, {
      type: opts.type || 'question',
      buttons: opts.buttons || ['OK', 'Cancel'],
      defaultId: 0,
      cancelId: (opts.buttons || ['OK', 'Cancel']).length - 1,
      title: 'Kaset',
      message: opts.message,
      detail: opts.detail,
    });
    return res.response;
  },
};

ipcMain.handle('kaset:call', async (e, method, ...args) => {
  // Only the app's own local UI may call into the main process.
  if (!e.senderFrame || !e.senderFrame.url.startsWith('file:')) throw new Error('Forbidden');
  const fn = Object.prototype.hasOwnProperty.call(handlers, method) ? handlers[method] : null;
  if (!fn) throw new Error(`Unknown method ${method}`);
  try {
    return await fn(...args);
  } catch (err) {
    if (err && err.code === 'authExpired') auth.checkLoginStatus();
    throw new Error((err && err.message) || String(err));
  }
});

ipcMain.on('kaset:window', (e, action, value) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return;
  if (action === 'minimize') win.minimize();
  else if (action === 'toggleMaximize') (win.isMaximized() ? win.unmaximize() : win.maximize());
  else if (action === 'close') win.close();
  else if (action === 'fullscreen') win.setFullScreen(!!value);
});

ipcMain.on('kaset-video-dblclick', () => {
  if (player.win && player.state.showVideo) player.win.setFullScreen(!player.win.isFullScreen());
});
ipcMain.on('kaset-video-escape', () => {
  if (player.win && player.win.isFullScreen()) player.win.setFullScreen(false);
});

// ───────────── lifecycle ─────────────

app.on('second-instance', (_e, argv) => {
  const url = argv.find((a) => a.startsWith('kaset://'));
  if (url) handleUrl(url);
  showMainWindow();
});

app.whenReady().then(async () => {
  // When running from source on a Mac (npm start), show Kaset's icon instead of Electron's.
  if (process.platform === 'darwin' && app.dock) app.dock.setIcon(path.join(__dirname, '../../build/icon-mac.png'));
  Menu.setApplicationMenu(null);
  if (process.defaultApp) {
    if (process.argv.length >= 2) app.setAsDefaultProtocolClient('kaset', process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient('kaset');
  }

  store = new Store();
  applyTheme();
  auth = new AuthService();
  await auth.init();
  api = new YTMusicClient(auth, store);
  player = new PlayerService({ auth, api, store });

  let lastTrackId = null;
  let throttle = null;
  let pendingQueue = false;
  player.on('state', (snap) => {
    if (snap.queue) pendingQueue = true;
    if (throttle) return;
    throttle = setTimeout(() => {
      throttle = null;
      const payload = { ...player.snapshot(pendingQueue), isMiniPlayerVisible: !!miniWindow };
      pendingQueue = false;
      broadcast('player:state', payload);
      updateTrayMenu();
      if (mainWindow) {
        const t = player.state.currentTrack;
        mainWindow.setTitle(t ? `${t.title} — Kaset` : 'Kaset');
      }
    }, 60);
  });
  player.on('track', (song) => {
    if (song.videoId !== lastTrackId) {
      lastTrackId = song.videoId;
      const focused = BrowserWindow.getFocusedWindow();
      if (!focused) player.notifyTrack(song);
    }
  });

  airplay = new AirPlayService({ player, store });
  airplay.on('state', (s) => broadcast('airplay:state', s));

  auth.on('state', (state) => broadcast('auth:state', state));
  auth.on('login', () => {
    api.cache.invalidate();
    player.reload();
    showMainWindow();
  });

  updater = new Updater();
  updater.on('state', (s) => broadcast('update:state', s));
  if (store.get('autoCheckUpdates') !== false) updater.startAutoCheck();

  createMainWindow();
  ensureTray();
  // Preload the playback page so the router is warm before the first play (Kaset does the same),
  // but only after the UI is up so it doesn't compete with startup.
  mainWindow.webContents.once('did-finish-load', () => setTimeout(() => !quitting && player.ensureWindow(), 2500));

  const url = process.argv.find((a) => a.startsWith('kaset://'));
  if (url) setTimeout(() => handleUrl(url), 3000);
});

app.on('before-quit', () => {
  quitting = true;
  if (airplay) airplay.destroy();
  if (player) player.destroy();
  if (store) store.flush();
});

app.on('window-all-closed', () => {
  // Keep running for background audio; quit only when explicitly asked.
  if (!store || !store.get('closeToTray')) app.quit();
});
