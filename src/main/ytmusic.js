'use strict';
// Port of Kaset's YTMusicClient: authenticated InnerTube (WEB_REMIX) requests.
const crypto = require('crypto');
const P = require('./parsers');
const { chromeUserAgent } = require('./auth');

const ORIGIN = 'https://music.youtube.com';
const BASE = `${ORIGIN}/youtubei/v1`;
const CLIENT_VERSION = '1.20250101.01.00';

const SEARCH_FILTERS = {
  songs: 'EgWKAQIIAWoSEAQQAxAFEAkQChAQEBUQDhAR',
  videos: 'EgWKAQIQAWoSEAQQAxAFEAkQChAQEBUQDhAR',
  albums: 'EgWKAQIYAWoSEAQQAxAFEAkQChAQEBUQDhAR',
  artists: 'EgWKAQIgAWoSEAQQAxAFEAkQChAQEBUQDhAR',
  playlists: 'EgeKAQQoAEABahIQBBADEAUQCRAKEBAQFRAOEBE%3D',
  podcasts: 'EgWKAQJQAWoSEAQQAxAFEAkQChAQEBUQDhAR',
  episodes: 'EgWKAQJIAWoSEAQQAxAFEAkQChAQEBUQDhAR',
};

class APICache {
  constructor() {
    this.map = new Map();
  }
  get(key) {
    const e = this.map.get(key);
    if (!e) return null;
    if (Date.now() > e.expires) {
      this.map.delete(key);
      return null;
    }
    return e.value;
  }
  set(key, value, ttlMs) {
    this.map.set(key, { value, expires: Date.now() + ttlMs });
    if (this.map.size > 300) this.map.delete(this.map.keys().next().value);
  }
  invalidate(prefix) {
    for (const k of this.map.keys()) if (!prefix || k.startsWith(prefix)) this.map.delete(k);
  }
}

class YTMusicClient {
  constructor(auth, store) {
    this.auth = auth;
    this.store = store;
    this.cache = new APICache();
    this.visitorData = null;
  }

  async headers() {
    const h = {
      'Content-Type': 'application/json',
      'User-Agent': chromeUserAgent(),
      Accept: '*/*',
      'Accept-Language': `${this.store.get('contentLanguage') || 'en'},en;q=0.9`,
      Origin: ORIGIN,
      Referer: ORIGIN + '/',
      'X-Origin': ORIGIN,
      'X-Goog-AuthUser': '0',
      'X-YouTube-Client-Name': '67',
      'X-YouTube-Client-Version': CLIENT_VERSION,
    };
    if (this.auth.state === 'loggedIn') {
      const sapisid = await this.auth.sapisid();
      const cookie = await this.auth.cookieHeader();
      if (cookie) h.Cookie = cookie;
      if (sapisid) {
        const ts = Math.floor(Date.now() / 1000);
        const hash = crypto.createHash('sha1').update(`${ts} ${sapisid} ${ORIGIN}`).digest('hex');
        h.Authorization = `SAPISIDHASH ${ts}_${hash} SAPISID1PHASH ${ts}_${hash} SAPISID3PHASH ${ts}_${hash}`;
      }
    } else if (this.visitorData) {
      h['X-Goog-Visitor-Id'] = this.visitorData;
    }
    return h;
  }

  context() {
    return {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: CLIENT_VERSION,
        hl: this.store.get('contentLanguage') || 'en',
        gl: 'US',
        platform: 'DESKTOP',
        userAgent: chromeUserAgent(),
        ...(this.visitorData ? { visitorData: this.visitorData } : {}),
      },
      user: { lockedSafetyMode: false },
    };
  }

  async request(endpoint, body = {}, { query = {}, cacheTtl = 0 } = {}) {
    const qs = new URLSearchParams({ prettyPrint: 'false', ...query }).toString();
    const url = `${BASE}/${endpoint}?${qs}`;
    const payload = { context: this.context(), ...body };
    const cacheKey = cacheTtl ? `${this.auth.state}:${endpoint}:${qs}:${JSON.stringify(body)}` : null;
    if (cacheKey) {
      const hit = this.cache.get(cacheKey);
      if (hit) return hit;
    }
    const res = await fetch(url, { method: 'POST', headers: await this.headers(), body: JSON.stringify(payload) });
    if (res.status === 401 || res.status === 403) {
      const err = new Error('Your session has expired. Please sign in again.');
      err.code = 'authExpired';
      throw err;
    }
    if (!res.ok) {
      const err = new Error(`YouTube Music returned ${res.status}`);
      err.code = 'http';
      throw err;
    }
    const json = await res.json();
    const vd = json?.responseContext?.visitorData;
    if (vd && !this.visitorData) this.visitorData = vd;
    if (cacheKey) this.cache.set(cacheKey, json, cacheTtl);
    return json;
  }

  browse(browseId, params, opts = {}) {
    const body = { browseId };
    if (params) body.params = params;
    return this.request('browse', body, opts);
  }

  continuation(endpoint, token) {
    return this.request(endpoint, { continuation: token });
  }

  // ── pages ──
  async getHome(force) {
    if (force) this.cache.invalidate();
    return P.parseBrowsePage(await this.browse('FEmusic_home', null, { cacheTtl: force ? 0 : 5 * 60e3 }));
  }
  async getBrowsePage(browseId, params) {
    return P.parseBrowsePage(await this.browse(browseId, params, { cacheTtl: 10 * 60e3 }));
  }
  async getContinuation(token, endpoint = 'browse') {
    return P.parseContinuation(await this.continuation(endpoint, token));
  }
  getExplore() {
    return this.getBrowsePage('FEmusic_explore');
  }
  getCharts() {
    return this.getBrowsePage('FEmusic_charts');
  }
  getMoodsAndGenres() {
    return this.getBrowsePage('FEmusic_moods_and_genres');
  }
  getNewReleases() {
    return this.getBrowsePage('FEmusic_new_releases');
  }
  getPodcasts() {
    return this.getBrowsePage('FEmusic_podcasts');
  }
  async getHistory() {
    return P.parseBrowsePage(await this.browse('FEmusic_history'));
  }
  async getLibrary(kind = 'playlists') {
    const ids = {
      playlists: 'FEmusic_liked_playlists',
      albums: 'FEmusic_liked_albums',
      artists: 'FEmusic_library_corpus_track_artists',
      subscriptions: 'FEmusic_library_corpus_artists',
      podcasts: 'FEmusic_library_non_music_audio_list',
      songs: 'FEmusic_liked_videos',
    };
    return P.parseBrowsePage(await this.browse(ids[kind] || ids.playlists));
  }
  async getPlaylist(browseId) {
    const id = browseId.startsWith('VL') || browseId.startsWith('MPRE') || browseId.startsWith('FE') ? browseId : `VL${browseId}`;
    return P.parsePlaylistOrAlbum(await this.browse(id), id);
  }
  async getArtist(browseId) {
    return P.parseArtist(await this.browse(browseId), browseId);
  }
  async search(query, filter) {
    const body = { query };
    if (filter && SEARCH_FILTERS[filter]) body.params = decodeURIComponent(SEARCH_FILTERS[filter]);
    return P.parseSearch(await this.request('search', body));
  }
  async searchSuggestions(input) {
    if (!input.trim()) return [];
    return P.parseSuggestions(await this.request('music/get_search_suggestions', { input }));
  }
  async getWatchNext({ videoId, playlistId, params, radio } = {}) {
    const body = {
      enablePersistentPlaylistPanel: true,
      isAudioOnly: true,
      tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
    };
    if (videoId) body.videoId = videoId;
    if (playlistId) body.playlistId = playlistId.replace(/^VL/, '');
    if (radio && videoId && !playlistId) {
      body.playlistId = `RDAMVM${videoId}`;
      body.params = 'wAEB';
    }
    if (params) body.params = params;
    return P.parseWatchNext(await this.request('next', body));
  }
  async getLyrics(videoId) {
    const next = await this.getWatchNext({ videoId });
    if (!next.lyricsBrowseId) return null;
    return P.parseLyrics(await this.browse(next.lyricsBrowseId));
  }
  async getAccount() {
    if (this.auth.state !== 'loggedIn') return null;
    return P.parseAccount(await this.request('account/account_menu', {}));
  }

  // ── mutations ──
  async rate(videoId, rating) {
    const endpoint = rating === 'like' ? 'like/like' : rating === 'dislike' ? 'like/dislike' : 'like/removelike';
    await this.request(endpoint, { target: { videoId } });
    this.cache.invalidate();
  }
  async ratePlaylist(playlistId, rating) {
    const endpoint = rating === 'like' ? 'like/like' : 'like/removelike';
    await this.request(endpoint, { target: { playlistId: playlistId.replace(/^VL/, '') } });
    this.cache.invalidate();
  }
  async subscribe(channelId, subscribed) {
    await this.request(subscribed ? 'subscription/subscribe' : 'subscription/unsubscribe', { channelIds: [channelId] });
    this.cache.invalidate();
  }
  async createPlaylist(title, description = '', privacyStatus = 'PRIVATE', videoIds = []) {
    const res = await this.request('playlist/create', { title, description, privacyStatus, videoIds });
    this.cache.invalidate();
    return res.playlistId;
  }
  async deletePlaylist(playlistId) {
    await this.request('playlist/delete', { playlistId: playlistId.replace(/^VL/, '') });
    this.cache.invalidate();
  }
  async addToPlaylist(playlistId, videoId) {
    await this.request('browse/edit_playlist', {
      playlistId: playlistId.replace(/^VL/, ''),
      actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: videoId, dedupeOption: 'DEDUPE_OPTION_SKIP' }],
    });
    this.cache.invalidate();
  }
  async removeFromPlaylist(playlistId, videoId, setVideoId) {
    await this.request('browse/edit_playlist', {
      playlistId: playlistId.replace(/^VL/, ''),
      actions: [{ action: 'ACTION_REMOVE_VIDEO', removedVideoId: videoId, setVideoId }],
    });
    this.cache.invalidate();
  }
  async getAddToPlaylistOptions() {
    const lib = await this.getLibrary('playlists');
    const items = lib.sections.flatMap((s) => s.items).filter((i) => i.kind === 'playlist' && i.browseId && i.browseId !== 'VLLM');
    return items;
  }
}

module.exports = { YTMusicClient, SEARCH_FILTERS };
