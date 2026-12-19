// Root: MainWindow.swift equivalent — layout, routing, global shortcuts, mini-player mode.
import { html, render, useEffect } from './lib.js';
import { useStore, setState, state, currentStack, selectSection, goBack, toast } from './store.js';
import { call, player } from './api.js';
import { setGlassEnabled } from './glass.js';
import { TitleBar, Sidebar, toggleSidebar, pageTitleFor } from './components/chrome.js';
import { PlayerBar, QueuePanel, LyricsPanel, FullScreenPlayer, MiniPlayer } from './components/player.js';
import { AirPlayMenu } from './components/airplay.js';
import { ContextMenu, Toast } from './components/common.js';
import { Modals } from './components/modals.js';
import {
  HomeView,
  ExploreView,
  ChartsView,
  NewReleasesView,
  MoodsView,
  PodcastsView,
  GenericBrowseView,
  HistoryView,
  LibraryView,
  SearchView,
  PlaylistDetailView,
  ArtistDetailView,
  MoodCategoryView,
  SignInRequired,
  invalidatePages,
} from './views/pages.js';

const isMini = new URLSearchParams(location.search).has('mini');
const PERSONAL = new Set(['library', 'likedMusic', 'history']);

// ───────────── bootstrap: pull state from the main process ─────────────

async function bootstrap() {
  const [auth, settings, playerState] = await Promise.all([call('auth.state'), call('settings.all'), call('player.state')]);
  setGlassEnabled(!settings.reduceTransparency);
  setState({
    auth,
    settings,
    player: playerState,
    ui: { sidebarCollapsed: !!settings.sidebarCollapsed },
  });
  if (auth === 'loggedIn') loadAccount();

  window.kaset.onPlayerState((p) => {
    if (p.error && p.error !== state.player.error) toast(p.error, 'warning');
    // The main process omits the queue when it hasn't changed.
    setState({ player: p.queue ? p : { ...p, queue: state.player.queue } });
  });
  window.kaset.onAuthState((a) => {
    const prev = state.auth;
    setState({ auth: a, ...(a !== 'loggedIn' ? { account: null } : {}) });
    if (a !== prev && (a === 'loggedIn' || a === 'loggedOut')) {
      invalidatePages();
      if (a === 'loggedIn') loadAccount();
      // Force views to remount so they refetch with the new identity.
      setState({ nav: { reselect: state.nav.reselect + 1 } });
    }
  });
  window.kaset.onSettings((s) => {
    setGlassEnabled(!s.reduceTransparency);
    setState({ settings: s });
  });
  window.kaset.window?.onState((w) => setState({ ui: { windowState: w } }));
  call('update.state').then((u) => u && setState({ update: u })).catch(() => {});
  window.kaset.onUpdate?.((u) => setState({ update: u }));
  call('airplay.state').then((a) => setState({ airplay: a })).catch(() => {});
  window.kaset.onAirPlay?.((a) => {
    if (a.error && a.error !== state.airplay.error && !state.ui.airplayMenu) toast(a.error, 'warning', 6000);
    setState({ airplay: a });
  });
  window.kaset.onCommand?.((cmd) => runCommand(cmd));
}

function loadAccount() {
  call('api.account')
    .then((account) => setState({ account }))
    .catch(() => {});
}

// ───────────── routing ─────────────

function routeView(route) {
  switch (route.type) {
    case 'playlist':
      return html`<${PlaylistDetailView} key=${route.id} id=${route.id} />`;
    case 'artist':
      return html`<${ArtistDetailView} key=${route.id} id=${route.id} />`;
    case 'mood':
      return html`<${MoodCategoryView} key=${route.id + route.params} route=${route} />`;
    case 'browse':
      return html`<${GenericBrowseView} key=${route.id + (route.params || '')} route=${route} />`;
    case 'section':
      return sectionView(route.section, true);
    default:
      return null;
  }
}

function sectionView(section, loggedIn) {
  if (PERSONAL.has(section) && !loggedIn) {
    return html`<${SignInRequired} title=${section === 'library' ? 'Sign in to see your library' : section === 'likedMusic' ? 'Sign in to see your liked music' : 'Sign in to see your history'} />`;
  }
  switch (section) {
    case 'search':
      return html`<${SearchView} />`;
    case 'home':
      return html`<${HomeView} />`;
    case 'explore':
      return html`<${ExploreView} />`;
    case 'charts':
      return html`<${ChartsView} />`;
    case 'moodsAndGenres':
      return html`<${MoodsView} />`;
    case 'newReleases':
      return html`<${NewReleasesView} />`;
    case 'podcasts':
      return html`<${PodcastsView} />`;
    case 'library':
      return html`<${LibraryView} />`;
    case 'likedMusic':
      return html`<${PlaylistDetailView} key="VLLM" id="VLLM" liked />`;
    case 'history':
      return html`<${HistoryView} />`;
    default:
      return null;
  }
}

function pinnedView(id, pinned) {
  if (!pinned) return null;
  if (pinned.kind === 'artist' || id.startsWith('UC')) return html`<${ArtistDetailView} key=${id} id=${id} />`;
  return html`<${PlaylistDetailView} key=${id} id=${id} />`;
}

// ───────────── layout ─────────────

function App() {
  const section = useStore((s) => s.nav.section);
  const stack = useStore((s) => s.nav.stacks[s.nav.section] || []);
  const reselect = useStore((s) => s.nav.reselect);
  const auth = useStore((s) => s.auth);
  const pinnedItems = useStore((s) => s.settings.sidebarPinnedItems || []);
  const ui = useStore((s) => ({
    collapsed: s.ui.sidebarCollapsed,
    lyrics: s.ui.showLyrics,
    queue: s.ui.showQueue,
    fullScreen: s.ui.showFullScreen,
    focused: s.ui.windowState.focused,
  }));

  const loggedIn = auth === 'loggedIn';
  const route = stack[stack.length - 1];
  const pinnedId = section.startsWith('pinned:') ? section.slice(7) : null;
  const pinned = pinnedId ? pinnedItems.find((p) => p.id === pinnedId) : null;
  const title = pageTitleFor(section, route, pinned);

  let view;
  if (route) view = routeView(route);
  else if (pinnedId) view = pinnedView(pinnedId, pinned);
  else view = sectionView(section, loggedIn);

  if (auth === 'initializing') view = null;

  const pageKey = `${section}|${stack.length}|${reselect}|${route ? route.type + ':' + (route.id || route.section || '') : ''}`;

  return html`<div class=${`window ${ui.collapsed ? 'sidebar-collapsed' : ''} ${ui.focused ? 'focused' : ''}`}>
    <div class="content">
      <div class="content-scroll" key=${section}>
        <div class="page" key=${pageKey}>${view}</div>
      </div>
    </div>
    <div class="titlebar-fade" aria-hidden="true"><i></i><i></i><i></i></div>
    <${TitleBar} title=${title} />
    <${Sidebar} />
    <div class="player-area-fade"></div>
    <${PlayerBar} />
    ${ui.lyrics && html`<${LyricsPanel} />`}
    ${ui.queue && !ui.lyrics && html`<${QueuePanel} />`}
    ${ui.fullScreen && html`<${FullScreenPlayer} />`}
    <${Modals} />
    <${ContextMenu} />
    <${AirPlayMenu} />
    <${Toast} />
  </div>`;
}

function MiniApp() {
  return html`<${MiniPlayer} />
    <${ContextMenu} />`;
}

// ───────────── keyboard shortcuts (Kaset's menu commands, Ctrl for ⌘) ─────────────

function inTextField(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

function runCommand(cmd) {
  const p = state.player;
  switch (cmd) {
    case 'togglePlay':
      return player.toggle();
    case 'next':
      return player.next();
    case 'previous':
      return player.previous();
    case 'volumeUp':
      return player.setVolume(Math.min(1, (p.volume ?? 1) + 0.1));
    case 'volumeDown':
      return player.setVolume(Math.max(0, (p.volume ?? 1) - 0.1));
    case 'shuffle':
      return player.cycleShuffle();
    case 'repeat':
      return player.cycleRepeat();
    case 'like':
      return p.currentTrack && player.rate(p.likeStatus === 'LIKE' ? 'INDIFFERENT' : 'LIKE');
    case 'mini':
      return player.toggleMini();
    case 'video':
      return p.hasVideo && player.setShowVideo(!p.showVideo);
    case 'lyrics':
      return setState({ ui: { showLyrics: !state.ui.showLyrics, showQueue: false } });
    case 'queue':
      return setState({ ui: { showQueue: !state.ui.showQueue, showLyrics: false } });
    case 'search':
      if (state.nav.section !== 'search') selectSection('search');
      return setTimeout(() => window.dispatchEvent(new Event('kaset:focus-search')), 30);
    case 'refresh':
      invalidatePages('home');
      return window.dispatchEvent(new Event('kaset:refresh-home'));
    case 'settings':
      return setState({ ui: { modal: { type: 'settings' } } });
  }
}

function onKeyDown(e) {
  const ctrl = e.ctrlKey || e.metaKey;
  const typing = inTextField(e);
  const k = e.key;

  if (k === 'Escape') {
    if (state.ui.contextMenu) return setState({ ui: { contextMenu: null } });
    if (state.ui.modal) return setState({ ui: { modal: null } });
    if (state.ui.showFullScreen) return setState({ ui: { showFullScreen: false } });
    if (state.ui.showLyrics || state.ui.showQueue) return setState({ ui: { showLyrics: false, showQueue: false } });
    return;
  }
  if (k === ' ' && !typing && !ctrl) {
    e.preventDefault();
    return runCommand('togglePlay');
  }
  if ((k === 'MediaPlayPause' || k === 'MediaTrackNext' || k === 'MediaTrackPrevious') && !isMini) {
    // handled by the hidden player's Media Session; avoid double-firing
    return;
  }
  if (e.altKey && !ctrl && k === 'ArrowLeft') {
    e.preventDefault();
    return goBack();
  }
  if (!ctrl) return;
  const lower = k.toLowerCase();
  const map = {
    ArrowRight: 'next',
    ArrowLeft: 'previous',
    ArrowUp: 'volumeUp',
    ArrowDown: 'volumeDown',
  };
  if (map[k] && !typing) {
    e.preventDefault();
    return runCommand(map[k]);
  }
  if (e.shiftKey) {
    if (lower === 'm') return e.preventDefault(), runCommand('mini');
    if (lower === 'r') return e.preventDefault(), runCommand('refresh');
    if (lower === 'v') return e.preventDefault(), runCommand('video');
    if (lower === 'l') return e.preventDefault(), runCommand('like');
    return;
  }
  if (e.altKey && lower === 's') return e.preventDefault(), toggleSidebar();
  if (lower === 's') return e.preventDefault(), runCommand('shuffle');
  if (lower === 'r') return e.preventDefault(), runCommand('repeat');
  if (lower === 'f' || lower === 'k') return e.preventDefault(), runCommand('search');
  if (lower === 'l') return e.preventDefault(), runCommand('lyrics');
  if (lower === 'u') return e.preventDefault(), runCommand('queue');
  if (k === ',') return e.preventDefault(), runCommand('settings');
  if (k === '1') return e.preventDefault(), selectSection('home');
  if (k === '2') return e.preventDefault(), selectSection('explore');
  if (k === '3') return e.preventDefault(), selectSection('library');
  if (k === '[') return e.preventDefault(), goBack();
}

// ───────────── start ─────────────

if (isMini) document.body.classList.add('mini');
if (window.kaset.platform === 'darwin') document.documentElement.classList.add('platform-mac');
window.addEventListener('keydown', onKeyDown);
window.addEventListener('mousedown', (e) => {
  // Mouse back button (Windows convention)
  if (e.button === 3) goBack();
});

bootstrap()
  .catch((err) => {
    console.error(err);
    toast('Could not start Kaset', 'warning');
  })
  .finally(() => render(html`${isMini ? html`<${MiniApp} />` : html`<${App} />`}`, document.getElementById('app')));
