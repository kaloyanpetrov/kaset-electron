'use strict';
// Port of Kaset's lyrics providers: synced lyrics from LRCLib, plain lyrics from YouTube Music.

function parseLRC(lrc) {
  const lines = [];
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) {
      const ms = m[3] ? Number(m[3].padEnd(3, '0')) : 0;
      lines.push({ time: Number(m[1]) * 60 + Number(m[2]) + ms / 1000, text });
    }
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

const cache = new Map();

async function lrclib(song) {
  const artist = (song.artists && song.artists[0] && song.artists[0].name) || (song.subtitle || '').split(/[,•]/)[0].trim();
  const title = (song.title || '').replace(/\s*[([](official|lyric|audio|video|music video|visualizer)[^)\]]*[)\]]/gi, '').trim();
  if (!artist || !title) return null;
  const qs = new URLSearchParams({ track_name: title, artist_name: artist });
  if (song.album?.name) qs.set('album_name', song.album.name);
  if (song.durationSeconds) qs.set('duration', String(Math.round(song.durationSeconds)));
  const headers = { 'User-Agent': 'kaset-electron/1.0 (https://github.com/kaloyanpetrov/kaset-electron)' };
  let res = await fetch(`https://lrclib.net/api/get?${qs}`, { headers });
  let data = res.ok ? await res.json() : null;
  if (!data || (!data.syncedLyrics && !data.plainLyrics)) {
    res = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`, { headers });
    const list = res.ok ? await res.json() : [];
    data = (Array.isArray(list) && (list.find((l) => l.syncedLyrics) || list[0])) || null;
  }
  if (!data) return null;
  if (data.syncedLyrics) return { synced: parseLRC(data.syncedLyrics), text: data.plainLyrics || '', source: 'Source: LRCLIB' };
  if (data.plainLyrics) return { synced: null, text: data.plainLyrics, source: 'Source: LRCLIB' };
  return null;
}

async function getLyrics(api, song) {
  if (!song || !song.videoId) return null;
  if (cache.has(song.videoId)) return cache.get(song.videoId);
  let result = null;
  try {
    result = await lrclib(song);
  } catch {
    /* fall through */
  }
  if (!result || !result.synced) {
    try {
      const yt = await api.getLyrics(song.videoId);
      if (yt && yt.text) result = result && result.synced ? result : { synced: null, text: yt.text, source: yt.source };
    } catch {
      /* ignore */
    }
  }
  cache.set(song.videoId, result);
  if (cache.size > 100) cache.delete(cache.keys().next().value);
  return result;
}

module.exports = { getLyrics, parseLRC };
