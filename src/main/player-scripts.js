'use strict';
// Scripts injected into the singleton YouTube Music playback page (main world).
// Ported from Kaset's SingletonPlayerWebView+ObserverScript / +RouterNavigation /
// +PlaybackControls / +VideoMode.

const OBSERVER = String.raw`
(() => {
  if (window.__kasetObserver) return 'already';
  window.__kasetObserver = true;
  const post = (type, payload) => window.postMessage({ __kaset: true, type, payload }, '*');
  const api = () => {
    const p = document.querySelector('ytmusic-player');
    return (p && p.playerApi) || document.getElementById('movie_player');
  };
  let boundVideo = null;
  let lastSent = 0;
  let endedFor = null;

  // The player's own clock. The <video> element's can be another one: an ad's, the previous
  // song's while the next one loads, or a running total across songs that were joined.
  function clock(v, a) {
    try {
      const duration = a.getDuration();
      if (duration > 0) return { progress: a.getCurrentTime() || 0, duration };
    } catch (e) {}
    return { progress: v ? v.currentTime : 0, duration: v && isFinite(v.duration) ? v.duration : 0 };
  }

  function snapshot() {
    const v = document.querySelector('video');
    const a = api();
    const time = clock(v, a);
    let vd = {};
    try { vd = (a && a.getVideoData && a.getVideoData()) || {}; } catch (e) {}
    const like = document.querySelector('ytmusic-player-bar ytmusic-like-button-renderer');
    const mp = document.getElementById('movie_player');
    const avToggle = document.querySelector('ytmusic-av-toggle, ytmusic-av-switcher');
    return {
      videoId: vd.video_id || new URLSearchParams(location.search).get('v') || null,
      title: vd.title || '',
      author: vd.author || '',
      isPlaying: !!v && !v.paused && !v.ended && v.readyState > 2,
      isBuffering: !!v && !v.paused && v.readyState <= 2,
      progress: time.progress,
      duration: time.duration,
      ended: !!v && v.ended,
      likeStatus: like ? like.getAttribute('like-status') : null,
      isAd: !!mp && (mp.classList.contains('ad-showing') || mp.classList.contains('ad-interrupting') ||
        (a && a.getPresentingPlayerType && a.getPresentingPlayerType(true) === 2)),
      hasVideoToggle: !!avToggle && !avToggle.hasAttribute('hidden') && getComputedStyle(avToggle).display !== 'none',
      url: location.href,
    };
  }

  function send(force) {
    const now = Date.now();
    if (!force && now - lastSent < 240) return;
    lastSent = now;
    post('state', snapshot());
  }

  // When a song ends the page would start one from its own queue, racing the one Kaset
  // starts. Switch that off in this page (it does not touch the account's setting). The page
  // can switch it back on with a new song, so this is checked along with everything else.
  function stopAutoplay() {
    try {
      const q = document.querySelector('ytmusic-player-queue').queue.store;
      const store = q.store || q;
      if (store.getState().queue.autoplay) store.dispatch({ type: 'SET_AUTOPLAY', payload: false });
    } catch (e) {}
  }

  window.addEventListener('ended', (e) => {
    const v = e.target;
    if (!v || v.tagName !== 'VIDEO') return;
    const s = snapshot();
    // At 0 it was an ad in front of the song that ended, not the song.
    if (s.isAd || (s.progress < 1 && s.duration > 3)) return;
    if (endedFor === s.videoId) return;
    endedFor = s.videoId;
    post('ended', s);
  }, true);

  function bindVideo() {
    const v = document.querySelector('video');
    if (!v || v === boundVideo) return;
    boundVideo = v;
    ['play', 'playing', 'pause', 'loadedmetadata', 'durationchange', 'seeked', 'volumechange', 'waiting'].forEach((e) =>
      v.addEventListener(e, () => send(true))
    );
    v.addEventListener('timeupdate', () => send(false));
    ['loadstart', 'seeking'].forEach((e) => v.addEventListener(e, () => { endedFor = null; }));
  }

  function claimMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler('nexttrack', () => post('media', 'next'));
      ms.setActionHandler('previoustrack', () => post('media', 'previous'));
    } catch (e) {}
  }

  function dismissInterruptions() {
    // "Video paused. Continue watching?" dialog
    const youThere = document.querySelector('ytmusic-you-there-renderer');
    if (youThere && youThere.offsetParent !== null) {
      const btn = youThere.querySelector('button, tp-yt-paper-button, yt-button-renderer');
      if (btn) btn.click();
    }
  }

  setInterval(() => {
    bindVideo();
    stopAutoplay();
    claimMediaSession();
    dismissInterruptions();
    send(true);
  }, 500);
  bindVideo();
  post('ready', snapshot());
  return 'installed';
})();
`;

function loadVideoScript(videoId, playlistId) {
  const endpoint = { videoId };
  if (playlistId) endpoint.playlistId = playlistId;
  return `(() => {
    try {
      const v = document.querySelector('video');
      if (v && !v.paused) v.pause();
      const app = document.querySelector('ytmusic-app');
      if (app && typeof app.resolveCommand === 'function') {
        app.resolveCommand({ watchEndpoint: ${JSON.stringify(endpoint)} });
        return 'router';
      }
    } catch (e) { return 'error:' + e.message; }
    return 'no-router';
  })()`;
}

const CONTROL = {
  play: `(() => { const v = document.querySelector('video'); if (v) { v.play(); return true; } const p = document.querySelector('ytmusic-player'); p && p.playerApi && p.playerApi.playVideo(); return false; })()`,
  pause: `(() => { const v = document.querySelector('video'); if (v) v.pause(); return true; })()`,
  seek: (t) => `(() => {
    const t = ${Number(t) || 0};
    const p = document.getElementById('movie_player');
    if (p && p.seekTo) p.seekTo(t, true);
    else { const v = document.querySelector('video'); if (v) v.currentTime = t; }
    return true; })()`,
  volume: (vol) => `(() => {
    const value = ${Math.max(0, Math.min(1, Number(vol)))};
    const apply = (x) => {
      x = Math.max(0, Math.min(1, x));
      const v = document.querySelector('video'); if (v) { v.volume = x; v.muted = x === 0; }
      try { const mp = document.getElementById('movie_player'); mp && mp.setVolume && mp.setVolume(Math.round(x * 100)); } catch (e) {}
      try { const p = document.querySelector('ytmusic-player'); p && p.playerApi && p.playerApi.setVolume(Math.round(x * 100)); } catch (e) {}
    };
    // Glide to the new level instead of stepping, so dragging and the wheel sound smooth.
    const w = window;
    const from = typeof w.__kasetVol === 'number' ? w.__kasetVol : value;
    w.__kasetVol = value;
    cancelAnimationFrame(w.__kasetVolRaf);
    const start = performance.now();
    const dur = Math.abs(value - from) < 0.005 ? 0 : 90;
    const step = (now) => {
      const t = dur ? Math.max(0, Math.min(1, (now - start) / dur)) : 1;
      apply(from + (value - from) * t);
      if (t < 1) w.__kasetVolRaf = requestAnimationFrame(step);
    };
    step(start);
    return true; })()`,
};

const VIDEO_MODE_CSS = [
  'html, body { background: #000 !important; overflow: hidden !important; }',
  'body * { visibility: hidden !important; }',
  '.kaset-anc { visibility: visible !important; transform: none !important; contain: none !important; filter: none !important; }',
  'video.kaset-video { visibility: visible !important; position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; left: 0 !important; top: 0 !important; object-fit: contain !important; z-index: 2147483647 !important; background: #000 !important; }',
].join('\n');

const VIDEO_MODE_ON = `(() => {
  const switcher = document.querySelector('ytmusic-av-switcher, ytmusic-av-toggle');
  const videoBtn = switcher && switcher.querySelector('#video-button, [aria-label*="Video"]');
  if (videoBtn && !videoBtn.hasAttribute('active')) videoBtn.click();
  let style = document.getElementById('kaset-video-mode');
  if (!style) { style = document.createElement('style'); style.id = 'kaset-video-mode'; document.head.appendChild(style); }
  style.textContent = ${JSON.stringify(VIDEO_MODE_CSS)};
  const mark = () => {
    document.querySelectorAll('.kaset-anc').forEach((e) => e.classList.remove('kaset-anc'));
    const v = document.querySelector('video');
    if (!v) return;
    v.classList.add('kaset-video');
    let el = v.parentElement;
    while (el && el !== document.body) { el.classList.add('kaset-anc'); el = el.parentElement; }
  };
  mark();
  clearInterval(window.__kasetVideoMark);
  window.__kasetVideoMark = setInterval(mark, 1000);
  return true;
})()`;

const VIDEO_MODE_OFF = `(() => {
  clearInterval(window.__kasetVideoMark);
  const s = document.getElementById('kaset-video-mode'); if (s) s.remove();
  document.querySelectorAll('.kaset-anc').forEach((e) => e.classList.remove('kaset-anc'));
  document.querySelectorAll('video.kaset-video').forEach((e) => e.classList.remove('kaset-video'));
  const switcher = document.querySelector('ytmusic-av-switcher, ytmusic-av-toggle');
  const songBtn = switcher && switcher.querySelector('#song-button, [aria-label*="Song"]');
  if (songBtn && !songBtn.hasAttribute('active')) songBtn.click();
  return true;
})()`;

module.exports = { OBSERVER, loadVideoScript, CONTROL, VIDEO_MODE_ON, VIDEO_MODE_OFF };
