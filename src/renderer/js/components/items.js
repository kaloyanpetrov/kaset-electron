// HomeSectionItemCard, CarouselShelf, PlaylistTrackRow and Kaset's item context menus.
import { html, useRef, useState, useEffect } from '../lib.js';
import { Icon } from '../icons.js';
import { Glass, Img, Explicit, openMenu } from './common.js';
import { useStore, navigate, toast, state, setState } from '../store.js';
import { api, player, openItem, quickPlay, isPlayable, goToArtist, goToAlbum, copyLink, pinToSidebar, isLoggedIn, report } from '../api.js';

// ───────────── context menus ─────────────

export function songMenuItems(song, extra = []) {
  const logged = isLoggedIn();
  return [
    { label: 'Play Next', icon: 'playNext', action: () => player.playNext(song) },
    { label: 'Add to Queue', icon: 'addQueue', action: () => player.addToQueue(song) },
    '-',
    { label: 'Start Radio', icon: 'radio', action: () => player.startRadio(song) },
    logged && '-',
    logged && { label: song.likeStatus === 'LIKE' ? 'Unlike' : 'Like', icon: 'thumbsUp', action: () => rateSong(song, song.likeStatus === 'LIKE' ? 'none' : 'like') },
    logged && { label: 'Add to Playlist…', icon: 'plus', action: () => setState({ ui: { modal: { type: 'addToPlaylist', song } } }) },
    '-',
    (song.artists || []).some((a) => a.id) && { label: 'Go to Artist', icon: 'person', action: () => goToArtist(song) },
    song.album && song.album.id && { label: 'Go to Album', icon: 'disc', action: () => goToAlbum(song) },
    '-',
    { label: 'Copy Link', icon: 'link', action: () => copyLink(song) },
    { label: 'Open in Browser', icon: 'externalLink', action: () => window.kaset.invoke('shell.openExternal', `https://music.youtube.com/watch?v=${song.videoId}`) },
    ...extra,
  ];
}

export function collectionMenuItems(item) {
  const logged = isLoggedIn();
  const items = [];
  if (item.kind === 'playlist' || item.kind === 'album') {
    items.push({ label: 'Play', icon: 'play', action: () => quickPlay(item) });
    items.push({ label: 'Shuffle', icon: 'shuffle', action: () => player.playPlaylist({ playlistId: item.playlistId || item.browseId, shuffle: true }) });
    items.push('-');
  }
  if (item.kind === 'artist') {
    items.push({ label: 'Shuffle', icon: 'shuffle', action: () => quickPlay(item) });
    items.push('-');
  }
  if (logged && (item.kind === 'playlist' || item.kind === 'album') && item.playlistId) {
    items.push({ label: 'Add to Library', icon: 'plus', action: () => api.ratePlaylist(item.playlistId, 'like').then(() => toast('Added to Library')).catch(report) });
  }
  if (logged) items.push({ label: 'Add to Sidebar', icon: 'pin', action: () => pinToSidebar(item) });
  items.push({ label: 'Add to Favorites', icon: 'heart', action: () => addFavorite(item) });
  items.push('-');
  items.push({ label: 'Copy Link', icon: 'link', action: () => copyLink(item) });
  return items;
}

export function itemMenu(e, item) {
  if (isPlayable(item)) return openMenu(e, songMenuItems(item));
  if (item.kind === 'mood') return;
  return openMenu(e, collectionMenuItems(item));
}

function addFavorite(item) {
  const favs = state.settings.favorites || [];
  if (favs.some((f) => f.id === item.id)) return toast('Already in Favorites', 'heart');
  const next = [{ ...item }, ...favs].slice(0, 30);
  setState({ settings: { favorites: next } });
  window.kaset.invoke('settings.set', 'favorites', next);
  toast('Added to Favorites', 'heartFill');
}

export function rateSong(song, rating) {
  return api
    .rate(song.videoId, rating)
    .then(() => toast(rating === 'like' ? 'Added to Liked Music' : rating === 'dislike' ? 'Disliked' : 'Removed from Liked Music', rating === 'like' ? 'thumbsUpFill' : 'thumbsUp'))
    .catch(report);
}

// ───────────── Card ─────────────

export function Card({ item, rank, onActivate }) {
  const wide = item.aspect === 'wide' || (item.kind === 'video' && !item.aspect);
  const circle = item.kind === 'artist';
  const canQuickPlay = item.kind !== 'mood' && (isPlayable(item) || item.playlistId || item.kind === 'artist');
  return html`<div
    class=${`card ${wide ? 'wide' : ''} ${circle ? 'circle' : ''}`}
    role="button"
    tabindex="0"
    onClick=${() => (onActivate ? onActivate(item) : openItem(item))}
    onKeyDown=${(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onActivate ? onActivate(item) : openItem(item))}
    onContextMenu=${(e) => itemMenu(e, item)}
    title=${item.title}
  >
    <div class="card-art">
      <${Img} src=${item.thumbnail} size=${wide ? null : 160} />
      <div class="dim"></div>
      ${rank != null && html`<div class="card-rank">${rank}</div>`}
      ${canQuickPlay &&
      !circle &&
      html`<${Glass}
        as="button"
        class="card-play"
        radius="capsule"
        bezel=${8}
        scale=${16}
        onClick=${(e) => {
          e.stopPropagation();
          quickPlay(item);
        }}
        title="Play"
      ><${Icon} name="play" size=${16} /></${Glass}>`}
    </div>
    <div class="card-text">
      <div class="card-title"><span>${item.title}</span>${item.explicit && html`<${Explicit} />`}</div>
      ${item.subtitle && html`<div class="card-subtitle">${item.subtitle}</div>`}
    </div>
  </div>`;
}

// ───────────── Shelf (CarouselShelf + HomeItemShelfArrows) ─────────────

export function Shelf({ section, onTitleClick }) {
  const scroller = useRef(null);
  const [arrows, setArrows] = useState({ left: false, right: false });
  const update = () => {
    const el = scroller.current;
    if (!el) return;
    setArrows({ left: el.scrollLeft > 8, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 8 });
  };
  useEffect(() => {
    update();
    const ro = new ResizeObserver(update);
    if (scroller.current) ro.observe(scroller.current);
    return () => ro.disconnect();
  }, [section]);
  const page = (dir) => {
    const el = scroller.current;
    el.scrollBy({ left: dir * (el.clientWidth - 260), behavior: 'smooth' });
  };
  const items = section.items || [];
  const isList = section.type === 'list-carousel';
  const isMoods = items.length > 0 && items.every((i) => i.kind === 'mood');
  const playable = items.filter(isPlayable);
  const activate = (item) => {
    if (isPlayable(item) && playable.length > 1) {
      // Playing a song from a shelf queues the shelf (Kaset playItem(in:section:at:))
      const idx = playable.indexOf(item);
      return player.playQueue(playable, idx);
    }
    openItem(item);
  };
  return html`<section class="shelf">
    <div class="shelf-header">
      <div>
        ${section.strapline && html`<div class="section-strapline">${section.strapline}</div>`}
        <h2 class=${`section-title ${section.more ? 'link' : ''}`} onClick=${() => section.more && onTitleClick && onTitleClick(section)} role=${section.more ? 'button' : undefined}>
          ${section.title}${section.more && html`<${Icon} name="chevronRight" size=${14} weight=${2.4} style="color:var(--label-2)" />`}
        </h2>
      </div>
      ${(arrows.left || arrows.right) &&
      html`<div class="shelf-arrows">
        <${Glass} as="button" class="shelf-arrow" radius="capsule" bezel=${8} scale=${16} disabled=${!arrows.left} onClick=${() => page(-1)} aria-label="Scroll left">
          <${Icon} name="chevronLeft" size=${14} weight=${2.4} />
        </${Glass}>
        <${Glass} as="button" class="shelf-arrow" radius="capsule" bezel=${8} scale=${16} disabled=${!arrows.right} onClick=${() => page(1)} aria-label="Scroll right">
          <${Icon} name="chevronRight" size=${14} weight=${2.4} />
        </${Glass}>
      </div>`}
    </div>
    ${isMoods
      ? html`<div class="shelf-scroller" ref=${scroller} onScroll=${update} style="gap:12px">
          ${chunk(items, 4).map(
            (col, ci) => html`<div key=${ci} style="flex:none;width:190px;display:flex;flex-direction:column;gap:10px">
              ${col.map((m) => html`<${MoodTile} key=${m.id} item=${m} />`)}
            </div>`
          )}
        </div>`
      : isList
      ? html`<div class="shelf-scroller" ref=${scroller} onScroll=${update}>
          ${chunk(items, 4).map(
            (col, ci) => html`<div key=${ci} style="flex:none;width:340px;display:flex;flex-direction:column">
              ${col.map((it, i) => html`<${TrackRow} key=${it.id + i} item=${it} compact onPlay=${() => activate(it)} rank=${section.isChart ? it.rank || ci * 4 + i + 1 : null} />`)}
            </div>`
          )}
        </div>`
      : html`<div class="shelf-scroller" ref=${scroller} onScroll=${update}>
          ${items.map((item, i) => html`<${Card} key=${item.id + ':' + i} item=${item} rank=${section.isChart ? i + 1 : null} onActivate=${activate} />`)}
        </div>`}
  </section>`;
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

export function Sections({ sections, onMore }) {
  return html`${sections.map((s) => {
    if (s.type === 'carousel' || s.type === 'list-carousel') return html`<${Shelf} key=${s.id} section=${s} onTitleClick=${onMore} />`;
    if (s.type === 'grid') return html`<${GridSection} key=${s.id} section=${s} />`;
    if (s.type === 'list') return html`<${ListSection} key=${s.id} section=${s} />`;
    if (s.type === 'description')
      return html`<section key=${s.id} class="page-inner" style="padding-top:0;padding-bottom:0">
        <h2 class="section-title" style="margin-bottom:10px">${s.title}</h2>
        <p class="detail-description expanded" style="max-width:820px">${s.text}</p>
      </section>`;
    return null;
  })}`;
}

export function GridSection({ section }) {
  const isMood = section.items.every((i) => i.kind === 'mood');
  return html`<section>
    ${section.title && html`<div class="shelf-header" style="margin-left:0"><h2 class="section-title">${section.title}</h2></div>`}
    ${isMood
      ? html`<div class="mood-grid">${section.items.map((m) => html`<${MoodTile} key=${m.id} item=${m} />`)}</div>`
      : html`<div class="card-grid">${section.items.map((it, i) => html`<${Card} key=${it.id + i} item=${it} />`)}</div>`}
  </section>`;
}

export function MoodTile({ item }) {
  return html`<button class="mood-tile" style=${{ '--stripe': item.color || 'var(--accent)' }} onClick=${() => openItem(item)}>${item.title}</button>`;
}

export function ListSection({ section, numbered }) {
  const playable = section.items.filter(isPlayable);
  return html`<section>
    ${section.title && html`<div class="list-section-title"><h2 class="section-title">${section.title}</h2></div>`}
    <div class="track-list">
      ${section.items.map(
        (it, i) => html`<${TrackRow}
          key=${it.id + ':' + i}
          item=${it}
          index=${numbered ? i + 1 : null}
          onPlay=${() => (isPlayable(it) ? player.playQueue(playable, playable.indexOf(it)) : openItem(it))}
        />`
      )}
    </div>
  </section>`;
}

// ───────────── Track row ─────────────

export function TrackRow({ item, index, onPlay, compact, album, rank, extraMenu, showAlbum = true }) {
  const currentId = useStore((s) => s.player.currentTrack?.videoId);
  const isPlaying = useStore((s) => s.player.isPlaying);
  const current = item.videoId && item.videoId === currentId;
  const playableRow = isPlayable(item);
  const sub = item.subtitle || (item.artists || []).map((a) => a.name).join(', ');
  const typeLabel = item.typeLabel && !compact ? `${item.typeLabel} • ` : '';
  const thumbCircle = item.kind === 'artist';
  const onClick = () => (onPlay ? onPlay(item) : openItem(item));
  return html`<div
    class=${`track-row ${album ? 'album' : ''} ${current ? 'current' : ''} ${item.unavailable ? 'unavailable' : ''}`}
    role="button"
    tabindex="0"
    onClick=${onClick}
    onKeyDown=${(e) => e.key === 'Enter' && onClick()}
    onContextMenu=${(e) => (playableRow ? openMenu(e, songMenuItems(item, extraMenu || [])) : itemMenu(e, item))}
  >
    ${(index != null || rank != null) &&
    html`<div class="track-index">
      ${current
        ? html`<div class=${`now-playing-bars ${isPlaying ? '' : 'paused'}`}><i></i><i></i><i></i></div>`
        : html`<span class="num">${rank ?? index}</span>`}
      ${!current &&
      playableRow &&
      html`<button class="hover-play" onClick=${(e) => (e.stopPropagation(), onClick())} aria-label="Play"><${Icon} name="play" size=${14} /></button>`}
    </div>`}
    ${!album && html`<${Img} src=${item.thumbnail} size=${40} class=${`track-thumb ${thumbCircle ? 'circle' : ''}`} />`}
    <div class="track-main">
      <div class="track-title"><span>${item.title}</span>${item.explicit && html`<${Explicit} />`}</div>
      ${sub &&
      html`<div class="track-sub">
        ${typeLabel}${item.artists && item.artists.some((a) => a.id) && playableRow
          ? item.artists.map(
              (a, i) => html`${i > 0 ? ', ' : ''}<span
                  class=${a.id ? 'link' : ''}
                  onClick=${(e) => {
                    if (!a.id) return;
                    e.stopPropagation();
                    navigate({ type: 'artist', id: a.id, item: { title: a.name } });
                  }}
                  >${a.name}</span
                >`
            )
          : sub}
      </div>`}
    </div>
    ${!compact &&
    showAlbum &&
    !album &&
    item.album &&
    html`<div class="track-album">
      <span class=${item.album.id ? 'link' : ''} onClick=${(e) => item.album.id && (e.stopPropagation(), goToAlbum(item))}>${item.album.name}</span>
    </div>`}
    ${!compact &&
    playableRow &&
    html`<div class="track-actions">
      <button class="icon-button" title="More" onClick=${(e) => (e.stopPropagation(), openMenu(e, songMenuItems(item, extraMenu || [])))}><${Icon} name="ellipsis" size=${15} /></button>
    </div>`}
    ${!compact && html`<div class="track-duration">${item.duration || ''}</div>`}
  </div>`;
}
