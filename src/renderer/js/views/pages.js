// Kaset's music views: Home, Explore, Charts, Moods & Genres, New Releases, Podcasts,
// Library, History, Search, Playlist/Album detail, Artist detail, Mood category.
import { html, useState, useEffect, useRef, useCallback } from '../lib.js';
import { Icon } from '../icons.js';
import { Glass, Img, LoadingView, ErrorView, StateView, SkeletonShelves, Spinner, openMenu, Explicit } from '../components/common.js';
import { Sections, Shelf, TrackRow, Card, ListSection, songMenuItems, collectionMenuItems, rateSong } from '../components/items.js';
import { useStore, navigate, setState, state, toast, selectSection } from '../store.js';
import { api, player, call, openItem, isPlayable, pinToSidebar, unpinFromSidebar, report, copyLink } from '../api.js';

// ───────────── data hook ─────────────

const pageCache = new Map();

// Home is also kept on disk so the next launch shows it instantly, then refreshes it.
const DISK = 'kaset:page:';
const persistable = (key) => key.startsWith('home:') && key !== 'home:initializing';
function readDisk(key) {
  try {
    return persistable(key) ? JSON.parse(localStorage.getItem(DISK + key)) : null;
  } catch {
    return null;
  }
}
function writeDisk(key, data) {
  if (!persistable(key)) return;
  try {
    localStorage.setItem(DISK + key, JSON.stringify(data));
  } catch {}
}

export function useLoader(key, fn, deps = []) {
  const cached = pageCache.get(key) || readDisk(key);
  const [st, setSt] = useState(cached ? { status: 'loaded', data: cached } : { status: 'loading', data: null });
  const alive = useRef(true);
  const load = useCallback(
    async (force) => {
      if (!force && pageCache.has(key)) {
        setSt({ status: 'loaded', data: pageCache.get(key) });
        return;
      }
      const stale = force ? null : readDisk(key);
      setSt((s) => (stale ? { status: 'loaded', data: stale } : { status: s.data && force ? 'refreshing' : 'loading', data: force ? s.data : null }));
      try {
        const data = await fn(force);
        pageCache.set(key, data);
        writeDisk(key, data);
        if (alive.current) setSt({ status: 'loaded', data });
      } catch (error) {
        if (alive.current && !stale) setSt({ status: 'error', error, data: null });
      }
    },
    [key, ...deps]
  );
  useEffect(() => {
    alive.current = true;
    load(false);
    return () => (alive.current = false);
  }, [load]);
  return { ...st, reload: () => load(true), setData: (d) => (pageCache.set(key, d), setSt({ status: 'loaded', data: d })) };
}

export function invalidatePages(prefix = '') {
  for (const k of [...pageCache.keys()]) if (k.startsWith(prefix)) pageCache.delete(k);
  for (const k of Object.keys(localStorage)) if (k.startsWith(DISK + prefix)) localStorage.removeItem(k);
}

function Loadable({ loader, children, skeleton }) {
  if (loader.status === 'loading') return skeleton ? html`<${SkeletonShelves} />` : html`<${LoadingView} />`;
  if (loader.status === 'error') return html`<${ErrorView} error=${loader.error} onRetry=${loader.reload} />`;
  return children(loader.data);
}

function onMoreSection(section) {
  if (section.more?.browseId) {
    const id = section.more.browseId;
    if (id.startsWith('VL') || id.startsWith('MPRE')) navigate({ type: 'playlist', id, title: section.title });
    else if (id.startsWith('UC')) navigate({ type: 'artist', id, title: section.title });
    else navigate({ type: 'browse', id, params: section.more.params, title: section.title });
  }
}

/** LoadMoreFooter with auto-load. */
function LoadMore({ onLoad, label = 'Load More' }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onLoad();
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && run(), { rootMargin: '400px' });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  });
  return html`<div ref=${ref} style="display:flex;justify-content:center;padding:12px 0 24px">
    ${busy ? html`<${Spinner} />` : html`<button class="chip" onClick=${run}>${label}</button>`}
  </div>`;
}

// ───────────── Home ─────────────

export function HomeView() {
  const auth = useStore((s) => s.auth);
  const favorites = useStore((s) => s.settings.favorites || []);
  const loader = useLoader('home:' + auth, (force) => api.home(force), [auth]);
  const [extra, setExtra] = useState({ sections: [], continuation: undefined });
  useEffect(() => setExtra({ sections: [], continuation: undefined }), [loader.data]);
  useEffect(() => {
    const onRefresh = () => loader.reload();
    window.addEventListener('kaset:refresh-home', onRefresh);
    return () => window.removeEventListener('kaset:refresh-home', onRefresh);
  }, [loader]);
  return html`<${Loadable} loader=${loader} skeleton>
    ${(data) => {
      const token = extra.continuation === undefined ? data.continuation : extra.continuation;
      const sections = [...data.sections, ...extra.sections];
      return html`<div class="page-stack stagger">
        ${auth === 'loggedIn' && favorites.length > 0 && html`<${Shelf} section=${{ id: 'favorites', title: 'Favorites', type: 'carousel', items: favorites }} />`}
        <${Sections} sections=${sections} onMore=${onMoreSection} />
        ${token &&
        html`<${LoadMore}
          label="Load More"
          onLoad=${async () => {
            const more = await api.continuation(token);
            setExtra({ sections: [...extra.sections, ...(more.sections || [])], continuation: more.continuation || null });
          }}
        />`}
      </div>`;
    }}
  </${Loadable}>`;
}

// ───────────── Explore / Charts / New releases / Podcasts / generic browse ─────────────

export function BrowseView({ cacheKey, fetcher, hideNavButtons }) {
  const loader = useLoader(cacheKey, fetcher);
  return html`<${Loadable} loader=${loader} skeleton>
    ${(data) => {
      let sections = data.sections;
      if (hideNavButtons) sections = sections.filter((s) => !(s.type === 'grid' && s.items.every((i) => i.kind === 'mood') && !s.title));
      if (!sections.length) return html`<${StateView} icon="musicNote" title="Nothing here yet" message="YouTube Music didn't return any content for this page." />`;
      return html`<div class="page-stack stagger">
        ${data.chips?.length > 0 &&
        html`<div class="chips">
          ${data.chips.map((c) => html`<button class="chip" onClick=${() => c.browseId && navigate({ type: 'browse', id: c.browseId, params: c.params, title: c.title })}>${c.title}</button>`)}
        </div>`}
        <${Sections} sections=${sections} onMore=${onMoreSection} />
      </div>`;
    }}
  </${Loadable}>`;
}

export const ExploreView = () => html`<${BrowseView} cacheKey="explore" fetcher=${() => api.explore()} />`;
export const ChartsView = () => html`<${BrowseView} cacheKey="charts" fetcher=${() => api.charts()} />`;
export const NewReleasesView = () => html`<${BrowseView} cacheKey="newReleases" fetcher=${() => api.newReleases()} />`;
export const MoodsView = () => html`<${BrowseView} cacheKey="moods" fetcher=${() => api.moods()} />`;
export function PodcastsView() {
  const loader = useLoader('podcasts', () => api.podcasts());
  useEffect(() => {
    if (loader.status === 'error') setState({ ui: { podcastsAvailable: false } });
  }, [loader.status]);
  if (loader.status === 'error')
    return html`<${StateView} icon="mic" title="Podcasts aren't available" message="YouTube Music podcasts aren't available for this account or region." />`;
  return html`<${BrowseView} cacheKey="podcasts" fetcher=${() => api.podcasts()} />`;
}
export const GenericBrowseView = ({ route }) => html`<${BrowseView} cacheKey=${'browse:' + route.id + ':' + (route.params || '')} fetcher=${() => api.browse(route.id, route.params)} />`;

// ───────────── History ─────────────

export function HistoryView() {
  const loader = useLoader('history', () => api.history());
  return html`<${Loadable} loader=${loader}>
    ${(data) => {
      const lists = data.sections.filter((s) => s.type === 'list');
      if (!lists.length) return html`<${StateView} icon="history" title="No History" message="Songs you play will appear here." />`;
      const today = lists[0]?.items.length || 0;
      return html`<div class="page-stack stagger" style="gap:24px">
        <div class="page-inner" style="padding-bottom:0;padding-top:0">
          <h1 class="large-title" style="font-size:22px">History</h1>
          <div class="detail-meta" style="margin-top:4px">${today} songs listened ${lists[0]?.title?.toLowerCase() === 'today' ? 'today' : 'recently'}</div>
        </div>
        ${lists.map((s) => html`<${ListSection} key=${s.id} section=${s} />`)}
      </div>`;
    }}
  </${Loadable}>`;
}

// ───────────── Library ─────────────

const LIBRARY_FILTERS = [
  ['playlists', 'Playlists', 'playlist'],
  ['albums', 'Albums', 'disc'],
  ['artists', 'Artists', 'person'],
  ['podcasts', 'Podcasts', 'mic'],
];

export function LibraryView() {
  const [filter, setFilter] = useState('playlists');
  const loader = useLoader('library:' + filter, () => api.library(filter), [filter]);
  return html`<div class="page-stack" style="gap:20px">
    <div class="chips">
      ${LIBRARY_FILTERS.map(
        ([k, label, icon]) => html`<button class=${`chip ${filter === k ? 'selected' : ''}`} onClick=${() => setFilter(k)} style="display:flex;gap:6px;align-items:center">
          <${Icon} name=${icon} size=${12} weight=${2} />${label}
        </button>`
      )}
    </div>
    <${Loadable} loader=${loader}>
      ${(data) => {
        const items = data.sections.flatMap((s) => s.items || []).filter((i) => i.kind !== 'mood' && i.title);
        if (!items.length) return html`<${StateView} icon="library" title="Nothing in your library yet" message="Playlists, albums and artists you save on YouTube Music show up here." />`;
        return html`<div class="card-grid stagger">${items.map((it, i) => html`<${Card} key=${it.id + i} item=${it} />`)}</div>`;
      }}
    </${Loadable}>
  </div>`;
}

// ───────────── Search ─────────────

const FILTERS = [
  [null, 'All'],
  ['songs', 'Songs'],
  ['albums', 'Albums'],
  ['artists', 'Artists'],
  ['playlists', 'Playlists'],
  ['videos', 'Videos'],
  ['podcasts', 'Podcasts'],
];

const searchState = { query: '', submitted: '', filter: null };

export function SearchView() {
  const [query, setQuery] = useState(searchState.query);
  const [submitted, setSubmitted] = useState(searchState.submitted);
  const [filter, setFilter] = useState(searchState.filter);
  const [suggestions, setSuggestions] = useState([]);
  const [showSug, setShowSug] = useState(false);
  const [sel, setSel] = useState(-1);
  const [results, setResults] = useState({ status: 'idle' });
  const inputRef = useRef(null);
  const reselect = useStore((s) => s.nav.reselect);

  useEffect(() => {
    inputRef.current?.focus();
  }, [reselect]);
  useEffect(() => {
    const focus = () => inputRef.current?.focus();
    window.addEventListener('kaset:focus-search', focus);
    return () => window.removeEventListener('kaset:focus-search', focus);
  }, []);
  useEffect(() => {
    searchState.query = query;
    if (!query.trim() || query === submitted) return setSuggestions([]);
    const t = setTimeout(() => {
      api
        .suggestions(query)
        .then((s) => setSuggestions(s.filter((x) => x.type === 'query').slice(0, 7)))
        .catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => {
    searchState.submitted = submitted;
    searchState.filter = filter;
    if (!submitted.trim()) return setResults({ status: 'idle' });
    let alive = true;
    setResults({ status: 'loading' });
    api
      .search(submitted, filter)
      .then((r) => alive && setResults({ status: 'loaded', data: r }))
      .catch((error) => alive && setResults({ status: 'error', error }));
    return () => (alive = false);
  }, [submitted, filter]);

  const submit = (q) => {
    setQuery(q);
    setSubmitted(q);
    setShowSug(false);
    setSel(-1);
  };

  const fieldRef = useRef(null);
  return html`<div class="page-stack" style="padding-top:0;gap:8px">
    <div class="search-bar">
      <${Glass} class="search-field" radius="capsule" bezel=${12} scale=${26}>
        <${Icon} name="magnifyingglass" size=${15} weight=${2} />
        <input
          ref=${inputRef}
          value=${query}
          placeholder="Search songs, albums, artists..."
          spellcheck="false"
          onInput=${(e) => (setQuery(e.currentTarget.value), setShowSug(true))}
          onFocus=${() => setShowSug(true)}
          onBlur=${() => setTimeout(() => setShowSug(false), 150)}
          onKeyDown=${(e) => {
            if (e.key === 'ArrowDown' && suggestions.length) (e.preventDefault(), setSel(Math.min(sel + 1, suggestions.length - 1)));
            else if (e.key === 'ArrowUp' && suggestions.length) (e.preventDefault(), setSel(Math.max(sel - 1, -1)));
            else if (e.key === 'Escape') setShowSug(false);
            else if (e.key === 'Enter') submit(sel >= 0 && suggestions[sel] ? suggestions[sel].query : query);
          }}
        />
        ${query && html`<button onClick=${() => (setQuery(''), setSubmitted(''), inputRef.current.focus())} aria-label="Clear search"><${Icon} name="xmarkCircle" size=${15} style="color:var(--label-3)" /></button>`}
      </${Glass}>
      ${showSug &&
      suggestions.length > 0 &&
      html`<${Glass} class="suggestions strong" radius=${16} bezel=${10} scale=${20}>
        ${suggestions.map(
          (s, i) => html`<button class=${`suggestion ${i === sel ? 'selected' : ''}`} onMouseDown=${(e) => (e.preventDefault(), submit(s.query))}>
            <${Icon} name="magnifyingglass" size=${12} /><span class="grow">${s.query}</span><${Icon} name="arrowUpLeft" size=${10} />
          </button>`
        )}
      </${Glass}>`}
      ${submitted &&
      html`<div class="chips" style="padding:0">
        ${FILTERS.map(([k, label]) => html`<button class=${`chip ${filter === k ? 'selected' : ''}`} onClick=${() => setFilter(k)}>${label}</button>`)}
      </div>`}
    </div>
    ${results.status === 'idle' && html`<${StateView} icon="magnifyingglass" title="Search YouTube Music" message="Find songs, albums, artists, playlists, and podcasts." />`}
    ${results.status === 'loading' && html`<${LoadingView} label="Searching..." />`}
    ${results.status === 'error' && html`<${ErrorView} error=${results.error} onRetry=${() => setSubmitted(submitted + '')} />`}
    ${results.status === 'loaded' && html`<${SearchResults} data=${results.data} />`}
  </div>`;
}

function SearchResults({ data }) {
  const sections = data.sections || [];
  if (!sections.some((s) => s.items?.length || s.top)) return html`<${StateView} icon="magnifyingglass" title="No Results" message="Try a different search term." />`;
  return html`<div class="page-stack stagger" style="padding-top:4px">
    ${sections.map((s) => {
      if (s.type === 'top-result') {
        const t = s.top;
        return html`<section key=${s.id}>
          <div class="list-section-title"><h2 class="section-title">Top Result</h2></div>
          <button class="top-result" onClick=${() => openItem(t)} onContextMenu=${(e) => (isPlayable(t) ? openMenu(e, songMenuItems(t)) : openMenu(e, collectionMenuItems(t)))}>
            <${Img} src=${t.thumbnail} size=${96} class=${t.kind === 'artist' ? 'circle' : ''} />
            <div style="min-width:0">
              <div class="title">${t.title}</div>
              <div class="detail-meta">${t.subtitle}</div>
            </div>
            <div style="flex:1"></div>
            ${isPlayable(t) && html`<${Glass} as="button" class="circle-button" radius="capsule" bezel=${10} scale=${22} interactive onClick=${(e) => (e.stopPropagation(), player.playSong(t))}><${Icon} name="play" size=${16} /></${Glass}>`}
          </button>
          ${s.items.length > 0 && html`<div style="margin-top:12px"><${ListSection} section=${{ ...s, title: '', type: 'list' }} /></div>`}
        </section>`;
      }
      return html`<${Sections} key=${s.id} sections=${[s]} onMore=${onMoreSection} />`;
    })}
  </div>`;
}

// ───────────── Playlist / Album detail ─────────────

export function PlaylistDetailView({ id, liked }) {
  const auth = useStore((s) => s.auth);
  const pinned = useStore((s) => s.settings.sidebarPinnedItems || []);
  const loader = useLoader('playlist:' + id, () => api.playlist(id), [id]);
  const [more, setMore] = useState({ tracks: [], continuation: undefined });
  const [descOpen, setDescOpen] = useState(false);
  useEffect(() => setMore({ tracks: [], continuation: undefined }), [loader.data]);
  return html`<${Loadable} loader=${loader}>
    ${(d) => {
      const tracks = [...d.tracks, ...more.tracks];
      const token = more.continuation === undefined ? d.continuation : more.continuation;
      const playable = tracks.filter((t) => t.videoId && !t.unavailable);
      const isAlbum = d.kind === 'album';
      const isPinned = pinned.some((p) => p.id === id);
      const item = { kind: d.kind, id, browseId: id, title: d.title, thumbnail: d.thumbnail, playlistId: d.playlistId };
      const meta = [isAlbum ? (d.subtitle || 'Album').split('•')[0].trim() : 'Playlist', d.secondSubtitle].filter(Boolean).join(' • ');
      return html`<div class="stagger">
        <div class="detail-header">
          <${Img} src=${d.thumbnail} size=${232} class="detail-art" />
          <div class="detail-info">
            <h1 class="large-title">${liked ? 'Liked Music' : d.title}</h1>
            ${d.artists && d.artists.length
              ? html`<div class=${`detail-author ${isAlbum ? '' : 'plain'}`} style=${isAlbum ? '' : 'font-size:26px;font-weight:400;color:var(--label-2)'}>
                  ${d.artists.map(
                    (a, i) => html`${i ? ', ' : ''}<span class=${a.id ? 'link' : ''} role="button" onClick=${() => a.id && navigate({ type: 'artist', id: a.id, item: { title: a.name } })}>${a.name}</span>`
                  )}
                </div>`
              : d.author && html`<div class="detail-author" style="font-size:26px;font-weight:400;color:var(--label-2)">${d.author}</div>`}
            <div class="detail-meta" style="font-size:13px;font-weight:600;margin-top:6px">${meta || d.subtitle}</div>
            ${d.description && html`<div class=${`detail-description ${descOpen ? 'expanded' : ''}`} onClick=${() => setDescOpen(!descOpen)}>${d.description}</div>`}
            <div class="detail-buttons">
              <button class="bordered-button" disabled=${!playable.length} onClick=${() => player.playQueue(playable, 0)}><${Icon} name="play" size=${13} />Play</button>
              <button class="bordered-button" disabled=${!playable.length} onClick=${() => player.playQueue(playable, 0, { shuffle: true })}><${Icon} name="shuffle" size=${14} />Shuffle</button>
              <button class="bordered-button icon-only" title="Play Next" disabled=${!playable.length} onClick=${() => player.playNext(playable)}><${Icon} name="playNext" size=${15} /></button>
              <button class="bordered-button icon-only" title="Add to Queue" disabled=${!playable.length} onClick=${() => player.addToQueue(playable)}><${Icon} name="addQueue" size=${15} /></button>
              ${auth === 'loggedIn' &&
              !liked &&
              html`<button class="bordered-button icon-only" title=${isPinned ? 'Remove from Sidebar' : 'Add to Sidebar'} onClick=${() => (isPinned ? unpinFromSidebar(id) : pinToSidebar(item))}>
                <${Icon} name=${isPinned ? 'check' : 'sidebar'} size=${15} />
              </button>`}
              ${auth === 'loggedIn' &&
              !liked &&
              !d.isEditable &&
              d.playlistId &&
              html`<button class="bordered-button icon-only" title="Add to Library" onClick=${() => api.ratePlaylist(d.playlistId, 'like').then(() => toast('Added to Library')).catch(report)}><${Icon} name="plus" size=${15} /></button>`}
              ${d.isEditable &&
              !liked &&
              html`<button
                class="bordered-button icon-only"
                title="Delete Playlist"
                onClick=${async () => {
                  const r = await call('app.confirm', { type: 'warning', message: `Delete “${d.title}”?`, detail: 'This playlist will be permanently deleted from your YouTube Music library.', buttons: ['Delete', 'Cancel'] });
                  if (r !== 0) return;
                  await api.deletePlaylist(d.playlistId).catch(report);
                  unpinFromSidebar(id);
                  invalidatePages('library');
                  toast('Playlist Deleted', 'trash');
                  history.back?.();
                  selectSection('library');
                }}
              ><${Icon} name="trash" size=${15} /></button>`}
              <button class="bordered-button icon-only" title="More" onClick=${(e) => openMenu(e, collectionMenuItems(item))}><${Icon} name="ellipsis" size=${15} /></button>
            </div>
          </div>
        </div>
        ${!tracks.length && html`<${StateView} icon="playlist" title="No Songs" message="This playlist is empty." />`}
        <div class="track-list">
          ${tracks.map(
            (t, i) => html`<${TrackRow}
              key=${(t.setVideoId || t.videoId) + i}
              item=${t}
              index=${i + 1}
              album=${isAlbum}
              onPlay=${() => player.playQueue(playable, Math.max(0, playable.indexOf(t)))}
              extraMenu=${d.isEditable && t.setVideoId
                ? [
                    '-',
                    {
                      label: 'Remove from Playlist',
                      icon: 'minus',
                      destructive: true,
                      action: () =>
                        api
                          .removeFromPlaylist(d.playlistId, t.videoId, t.setVideoId)
                          .then(() => {
                            invalidatePages('playlist:' + id);
                            loader.reload();
                            toast('Removed from Playlist', 'minus');
                          })
                          .catch(report),
                    },
                  ]
                : []}
            />`
          )}
        </div>
        ${token &&
        html`<${LoadMore}
          label="Load More Songs"
          onLoad=${async () => {
            const r = await api.continuation(token);
            const items = (r.items || []).filter((x) => x.videoId);
            setMore({ tracks: [...more.tracks, ...items], continuation: r.continuation || null });
          }}
        />`}
        ${d.more?.length > 0 && html`<div class="page-stack"><${Sections} sections=${d.more} onMore=${onMoreSection} /></div>`}
      </div>`;
    }}
  </${Loadable}>`;
}

// ───────────── Artist detail ─────────────

export function ArtistDetailView({ id }) {
  const auth = useStore((s) => s.auth);
  const loader = useLoader('artist:' + id, () => api.artist(id), [id]);
  return html`<${Loadable} loader=${loader}>
    ${(a) => {
      const sections = a.sections;
      const songs = sections.find((s) => s.type === 'list');
      const rest = sections.filter((s) => s !== songs);
      return html`<div class="stagger">
        <div class="detail-header" style="align-items:flex-start;gap:20px">
          <${Img} src=${a.thumbnail} size=${180} class="detail-art" style="width:180px;height:180px;border-radius:50%" />
          <div class="detail-info" style="gap:8px;min-height:180px">
            <div class="section-strapline">Artist</div>
            <h1 class="large-title" style="font-size:22px">${a.name}</h1>
            ${(a.monthlyListeners || a.subscriberCount) && html`<div class="detail-meta">${a.monthlyListeners || a.subscriberCount + ' subscribers'}</div>`}
            ${a.description && html`<div class="detail-description" style="-webkit-line-clamp:3">${a.description}</div>`}
            <div style="flex:1"></div>
            <div class="detail-buttons" style="margin-top:6px">
              ${a.shuffle && html`<button class="bordered-button" onClick=${() => player.playPlaylist(a.shuffle)}><${Icon} name="shuffle" size=${14} />Shuffle</button>`}
              ${a.radio && html`<button class="bordered-button" onClick=${() => player.playPlaylist(a.radio)}><${Icon} name="radio" size=${14} />Mix</button>`}
              ${auth === 'loggedIn' &&
              html`<button
                class=${`bordered-button ${a.subscribed ? '' : 'prominent'}`}
                onClick=${() =>
                  api
                    .subscribe(a.channelId, !a.subscribed)
                    .then(() => (loader.setData({ ...a, subscribed: !a.subscribed }), toast(a.subscribed ? 'Unsubscribed' : 'Subscribed', 'check')))
                    .catch(report)}
              >
                ${a.subscribed ? 'Subscribed' : 'Subscribe'}${a.subscriberCount ? ` ${a.subscriberCount}` : ''}
              </button>`}
              <button class="bordered-button icon-only" title="More" onClick=${(e) => openMenu(e, collectionMenuItems({ kind: 'artist', id, browseId: id, title: a.name, thumbnail: a.thumbnail }))}>
                <${Icon} name="ellipsis" size=${15} />
              </button>
            </div>
          </div>
        </div>
        <div class="page-stack" style="padding-top:8px">
          ${songs &&
          html`<section>
            <div class="list-section-title" style="display:flex;justify-content:space-between;align-items:center">
              <h2 class="section-title">${songs.title || 'Top songs'}</h2>
              ${songs.more && html`<button class="chip" onClick=${() => onMoreSection(songs)}>See all</button>`}
            </div>
            <div class="track-list">
              ${songs.items.map((t, i) => html`<${TrackRow} key=${t.id + i} item=${t} onPlay=${() => player.playQueue(songs.items.filter(isPlayable), i)} />`)}
            </div>
          </section>`}
          <${Sections} sections=${rest} onMore=${onMoreSection} />
        </div>
      </div>`;
    }}
  </${Loadable}>`;
}

// ───────────── Mood category ─────────────

export function MoodCategoryView({ route }) {
  return html`<${BrowseView} cacheKey=${'mood:' + route.params} fetcher=${() => api.browse(route.id, route.params)} />`;
}

// ───────────── Sign in required ─────────────

export function SignInRequired({ title = 'Sign in to see your library' }) {
  return html`<div class="state-view">
    <${Glass} class="sign-in-card strong" radius=${24} bezel=${20} scale=${40}>
      <img src="icon.png" class="logo" alt="" />
      <h2>${title}</h2>
      <p>Sign in with your Google account to access your YouTube Music library, liked songs, history and personalized recommendations.</p>
      <button class="pill-button primary" style="background:var(--accent)" onClick=${() => call('auth.login')}>Sign In</button>
      <button class="link-button" onClick=${() => setState({ ui: { modal: { type: 'cookieLogin' } } })}>Can't sign in? Import cookies from your browser</button>
    </${Glass}>
  </div>`;
}
