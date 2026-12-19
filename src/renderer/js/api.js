// Thin wrappers over the main-process services.
import { state, setState, toast, navigate } from './store.js';

const call = (method, ...args) => window.kaset.invoke(method, ...args);
export { call };

export const api = {
  home: (force) => call('api.home', force),
  continuation: (t) => call('api.continuation', t),
  explore: () => call('api.explore'),
  charts: () => call('api.charts'),
  moods: () => call('api.moods'),
  newReleases: () => call('api.newReleases'),
  podcasts: () => call('api.podcasts'),
  history: () => call('api.history'),
  library: (kind) => call('api.library', kind),
  browse: (id, params) => call('api.browse', id, params),
  playlist: (id) => call('api.playlist', id),
  artist: (id) => call('api.artist', id),
  search: (q, f) => call('api.search', q, f),
  suggestions: (q) => call('api.suggestions', q),
  account: () => call('api.account'),
  rate: (v, r) => call('api.rate', v, r),
  ratePlaylist: (id, r) => call('api.ratePlaylist', id, r),
  subscribe: (id, v) => call('api.subscribe', id, v),
  createPlaylist: (t, d, p, ids) => call('api.createPlaylist', t, d, p, ids),
  deletePlaylist: (id) => call('api.deletePlaylist', id),
  addToPlaylist: (pid, vid) => call('api.addToPlaylist', pid, vid),
  removeFromPlaylist: (pid, vid, s) => call('api.removeFromPlaylist', pid, vid, s),
  playlistOptions: () => call('api.playlistOptions'),
  lyrics: (song) => call('lyrics.get', song),
};

const report = (err) => {
  console.error(err);
  toast(err?.message?.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') || 'Something went wrong', 'warning');
};

export const player = {
  playQueue: (songs, i = 0, opts) => call('player.playQueue', clean(songs), i, opts).catch(report),
  playSong: (song) => call('player.playSong', clean(song)).catch(report),
  playPlaylist: (opts) => call('player.playPlaylist', opts).catch(report),
  startRadio: (song) => call('player.startRadio', clean(song)).catch(report),
  playNext: (songs) => call('player.playNext', clean(songs)).then(() => toast('Playing Next', 'playNext')).catch(report),
  addToQueue: (songs) => call('player.addToQueue', clean(songs)).then(() => toast('Added to Queue', 'addQueue')).catch(report),
  removeFromQueue: (id) => call('player.removeFromQueue', id),
  moveInQueue: (a, b) => call('player.moveInQueue', a, b),
  clearQueue: () => call('player.clearQueue'),
  playFromQueue: (id) => call('player.playFromQueue', id),
  toggle: () => call('player.toggle'),
  next: () => call('player.next'),
  previous: () => call('player.previous'),
  seek: (t) => call('player.seek', t),
  setVolume: (v) => call('player.setVolume', v),
  cycleShuffle: () => call('player.cycleShuffle'),
  toggleShuffle: () => call('player.toggleShuffle'),
  cycleRepeat: () => call('player.cycleRepeat'),
  rate: (r) => call('player.rate', r).catch(report),
  setShowVideo: (v) => call('player.setShowVideo', v),
  toggleMini: () => call('player.toggleMini'),
};

export const airplay = {
  scan: () => call('airplay.scan').catch(report),
  connect: (id) => call('airplay.connect', id).catch(report),
  disconnect: () => call('airplay.disconnect').catch(report),
};

/** Strips UI-only fields so songs survive structured cloning. */
function clean(x) {
  return JSON.parse(JSON.stringify(x ?? null));
}

export { report };

// ───────────── shared item actions (Kaset's SongActionsHelper) ─────────────

export function isPlayable(item) {
  return item && (item.kind === 'song' || item.kind === 'video' || item.kind === 'episode') && item.videoId;
}

export function openItem(item) {
  if (!item) return;
  switch (item.kind) {
    case 'album':
    case 'playlist':
      return navigate({ type: 'playlist', id: item.browseId || `VL${item.playlistId}`, item });
    case 'artist':
      return navigate({ type: 'artist', id: item.browseId || item.id, item });
    case 'podcast':
      return navigate({ type: 'playlist', id: item.browseId, item });
    case 'mood':
      if (item.browseId === 'FEmusic_charts') return navigate({ type: 'section', section: 'charts' });
      if (item.browseId === 'FEmusic_new_releases') return navigate({ type: 'section', section: 'newReleases' });
      if (item.browseId === 'FEmusic_moods_and_genres') return navigate({ type: 'section', section: 'moodsAndGenres' });
      return navigate({ type: 'mood', id: item.browseId, params: item.params, title: item.title, color: item.color });
    default:
      if (isPlayable(item)) return player.playSong(item);
  }
}

export function quickPlay(item) {
  if (isPlayable(item)) return player.playSong(item);
  if ((item.kind === 'playlist' || item.kind === 'album') && (item.playlistId || item.browseId)) {
    return player.playPlaylist({ playlistId: item.playlistId || item.browseId });
  }
  if (item.kind === 'artist') {
    return api.artist(item.browseId).then((a) => a.shuffle && player.playPlaylist(a.shuffle)).catch(report);
  }
}

export function goToArtist(song) {
  const a = (song.artists || []).find((x) => x.id);
  if (a) navigate({ type: 'artist', id: a.id, item: { title: a.name } });
}

export function goToAlbum(song) {
  if (song.album && song.album.id) navigate({ type: 'playlist', id: song.album.id, item: { title: song.album.name } });
}

export function shareUrl(item) {
  if (item.videoId && (item.kind === 'song' || item.kind === 'video' || item.kind === 'episode')) return `https://music.youtube.com/watch?v=${item.videoId}`;
  if (item.kind === 'artist') return `https://music.youtube.com/channel/${item.browseId || item.id}`;
  if (item.playlistId) return `https://music.youtube.com/playlist?list=${item.playlistId}`;
  if (item.browseId) return `https://music.youtube.com/browse/${item.browseId}`;
  return 'https://music.youtube.com';
}

export function copyLink(item) {
  call('clipboard.write', shareUrl(item)).then(() => toast('Link Copied', 'link'));
}

export function isLoggedIn() {
  return state.auth === 'loggedIn';
}

export function pinToSidebar(item) {
  const items = state.settings.sidebarPinnedItems || [];
  if (items.some((i) => i.id === (item.browseId || item.id))) return toast('Already in Sidebar', 'pin');
  const pinned = {
    id: item.browseId || item.id,
    kind: item.kind,
    title: item.title,
    thumbnail: item.thumbnail,
    playlistId: item.playlistId || null,
  };
  const next = [...items, pinned];
  setState({ settings: { sidebarPinnedItems: next } });
  call('settings.set', 'sidebarPinnedItems', next);
  toast('Added to Sidebar', 'pin');
}

export function unpinFromSidebar(id) {
  const next = (state.settings.sidebarPinnedItems || []).filter((i) => i.id !== id);
  setState({ settings: { sidebarPinnedItems: next } });
  call('settings.set', 'sidebarPinnedItems', next);
}

export function setSetting(key, value) {
  setState({ settings: { [key]: value } });
  return call('settings.set', key, value);
}
