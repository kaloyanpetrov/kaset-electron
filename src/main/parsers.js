'use strict';
// Port of Kaset's Services/API/Parsers: turns YouTube Music InnerTube responses into
// plain view models. Parsing is defensive and tree-search based so that small
// server-side layout changes don't break whole pages.

// ───────────────────────── helpers ─────────────────────────

function text(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.simpleText) return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r.text).join('');
  if (node.content) return node.content;
  return '';
}

function runs(node) {
  return (node && Array.isArray(node.runs) && node.runs) || [];
}

function dig(obj, ...keys) {
  let cur = obj;
  for (const k of keys) {
    if (cur == null) return undefined;
    cur = cur[k];
  }
  return cur;
}

/** Depth-first search for every value stored under `key`. */
function findAll(obj, key, out = [], depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 40) return out;
  if (Array.isArray(obj)) {
    for (const v of obj) findAll(v, key, out, depth + 1);
    return out;
  }
  for (const k of Object.keys(obj)) {
    if (k === key) out.push(obj[k]);
    else findAll(obj[k], key, out, depth + 1);
  }
  return out;
}

function findFirst(obj, key) {
  return findAll(obj, key)[0];
}

function upscale(url, size = 544) {
  if (!url) return null;
  if (url.startsWith('//')) url = 'https:' + url;
  if (/googleusercontent\.com|ggpht\.com/.test(url)) {
    return url.replace(/=w\d+-h\d+[^&]*$/, `=w${size}-h${size}-l90-rj`).replace(/=s\d+[^&]*$/, `=s${size}`);
  }
  return url;
}

function thumbnail(node, size = 544) {
  if (!node) return null;
  const lists = findAll(node, 'thumbnails');
  for (const list of lists) {
    if (Array.isArray(list) && list.length) {
      const best = list[list.length - 1];
      if (best && best.url) return upscale(best.url, size);
    }
  }
  return null;
}

function pageTypeOf(endpoint) {
  return dig(endpoint, 'browseEndpoint', 'browseEndpointContextSupportedConfigs', 'browseEndpointContextMusicConfig', 'pageType') || '';
}

function navOf(node) {
  if (!node) return {};
  const ep = node.navigationEndpoint || node.onTap || node.clickCommand || node;
  if (ep.browseEndpoint) {
    return {
      browseId: ep.browseEndpoint.browseId,
      params: ep.browseEndpoint.params,
      pageType: pageTypeOf(ep),
    };
  }
  if (ep.watchEndpoint) {
    return {
      videoId: ep.watchEndpoint.videoId,
      playlistId: ep.watchEndpoint.playlistId,
      params: ep.watchEndpoint.params,
      musicVideoType: dig(ep.watchEndpoint, 'watchEndpointMusicSupportedConfigs', 'watchEndpointMusicConfig', 'musicVideoType'),
    };
  }
  if (ep.watchPlaylistEndpoint) {
    return { playlistId: ep.watchPlaylistEndpoint.playlistId, params: ep.watchPlaylistEndpoint.params };
  }
  return {};
}

function kindFromPageType(pageType) {
  switch (pageType) {
    case 'MUSIC_PAGE_TYPE_ALBUM':
    case 'MUSIC_PAGE_TYPE_AUDIOBOOK':
      return 'album';
    case 'MUSIC_PAGE_TYPE_PLAYLIST':
      return 'playlist';
    case 'MUSIC_PAGE_TYPE_ARTIST':
    case 'MUSIC_PAGE_TYPE_USER_CHANNEL':
    case 'MUSIC_PAGE_TYPE_LIBRARY_ARTIST':
      return 'artist';
    case 'MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE':
      return 'podcast';
    case 'MUSIC_PAGE_TYPE_NON_MUSIC_AUDIO_TRACK_PAGE':
      return 'episode';
    default:
      return null;
  }
}

const DURATION_RE = /^(\d+:)?\d{1,2}:\d{2}$/;

function parseDuration(str) {
  if (!str || !DURATION_RE.test(str.trim())) return 0;
  return str
    .trim()
    .split(':')
    .map(Number)
    .reduce((acc, n) => acc * 60 + n, 0);
}

function formatDuration(seconds) {
  if (!seconds || !isFinite(seconds)) return '';
  const s = Math.floor(seconds % 60);
  const m = Math.floor((seconds / 60) % 60);
  const h = Math.floor(seconds / 3600);
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** Splits subtitle runs into artists / album / misc, the way Kaset's ParsingHelpers does. */
function splitSubtitleRuns(rs) {
  const artists = [];
  let album = null;
  let duration = '';
  const misc = [];
  for (const r of rs) {
    const t = r.text;
    if (!t || t === ' • ' || t === ' & ' || t === ', ' || t.trim() === '•') continue;
    const pt = pageTypeOf(r.navigationEndpoint);
    const id = dig(r, 'navigationEndpoint', 'browseEndpoint', 'browseId');
    if ((pt === 'MUSIC_PAGE_TYPE_ARTIST' || pt === 'MUSIC_PAGE_TYPE_USER_CHANNEL' || (id && id.startsWith('UC'))) && !(id || '').startsWith('FE')) {
      artists.push({ name: t, id });
    } else if (pt === 'MUSIC_PAGE_TYPE_ALBUM') {
      album = { name: t, id };
    } else if (DURATION_RE.test(t.trim())) {
      duration = t.trim();
    } else {
      misc.push(t);
    }
  }
  return { artists, album, duration, misc };
}

function isExplicit(node) {
  return findAll(node, 'iconType').some((t) => t === 'MUSIC_EXPLICIT_BADGE');
}

// ───────────────────────── item renderers ─────────────────────────

function parseTwoRowItem(r) {
  const titleRun = runs(r.title)[0] || {};
  const nav = { ...navOf(titleRun), ...navOf(r) };
  const subtitleRuns = runs(r.subtitle);
  const sub = splitSubtitleRuns(subtitleRuns);
  const playNav = navOf(
    dig(r, 'thumbnailOverlay', 'musicItemThumbnailOverlayRenderer', 'content', 'musicPlayButtonRenderer', 'playNavigationEndpoint') || {}
  );
  let kind = kindFromPageType(nav.pageType);
  if (!kind && nav.videoId) kind = nav.musicVideoType === 'MUSIC_VIDEO_TYPE_ATV' ? 'song' : 'video';
  if (!kind && nav.browseId) {
    if (nav.browseId.startsWith('VL') || nav.browseId.startsWith('PL') || nav.browseId.startsWith('RD')) kind = 'playlist';
    else if (nav.browseId.startsWith('MPRE')) kind = 'album';
    else if (nav.browseId.startsWith('UC')) kind = 'artist';
  }
  const square = !!dig(r, 'thumbnailRenderer', 'musicThumbnailRenderer') && r.aspectRatio !== 'MUSIC_TWO_ROW_ITEM_THUMBNAIL_ASPECT_RATIO_RECTANGLE_16_9';
  return {
    kind: kind || 'playlist',
    id: nav.videoId || nav.browseId || nav.playlistId || text(r.title),
    title: text(r.title),
    subtitle: text(r.subtitle),
    artists: sub.artists,
    album: sub.album,
    thumbnail: thumbnail(r.thumbnailRenderer),
    videoId: nav.videoId || null,
    browseId: nav.browseId || null,
    playlistId: nav.playlistId || playNav.playlistId || (nav.browseId && nav.browseId.startsWith('VL') ? nav.browseId.slice(2) : null),
    params: nav.params || null,
    pageType: nav.pageType || null,
    musicVideoType: nav.musicVideoType || null,
    aspect: r.aspectRatio === 'MUSIC_TWO_ROW_ITEM_THUMBNAIL_ASPECT_RATIO_RECTANGLE_16_9' || (kind === 'video' && !square) ? 'wide' : 'square',
    explicit: isExplicit(r.subtitleBadges),
    circle: kind === 'artist',
  };
}

function parseResponsiveItem(r, context = {}) {
  const cols = (r.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer || c);
  const titleNode = cols[0] && cols[0].text;
  const titleRun = runs(titleNode)[0] || {};
  const subtitleRuns = cols.slice(1).flatMap((c, i) => (i > 0 ? [{ text: ' • ' }, ...runs(c.text)] : runs(c.text)));
  const sub = splitSubtitleRuns(subtitleRuns);
  const fixed = (r.fixedColumns || []).map((c) => text((c.musicResponsiveListItemFixedColumnRenderer || c).text));
  const durationText = sub.duration || fixed.find((f) => DURATION_RE.test(f)) || '';
  const overlayNav = navOf(
    dig(r, 'overlay', 'musicItemThumbnailOverlayRenderer', 'content', 'musicPlayButtonRenderer', 'playNavigationEndpoint') || {}
  );
  const titleNav = navOf(titleRun);
  const ownNav = navOf(r);
  const videoId = dig(r, 'playlistItemData', 'videoId') || titleNav.videoId || overlayNav.videoId || ownNav.videoId || null;
  const browse = ownNav.browseId ? ownNav : titleNav.browseId ? titleNav : {};

  let kind = kindFromPageType(browse.pageType);
  if (!kind && videoId) {
    const mvt = titleNav.musicVideoType || overlayNav.musicVideoType;
    kind = mvt && mvt !== 'MUSIC_VIDEO_TYPE_ATV' && mvt !== 'MUSIC_VIDEO_TYPE_OFFICIAL_SOURCE_MUSIC' ? 'video' : 'song';
    if (mvt === 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE') kind = 'episode';
  }
  // First subtitle run is often the result type ("Song", "Video", "Album" …) in search.
  const typeLabel = (sub.misc[0] || '').toLowerCase();
  const typeMap = { song: 'song', video: 'video', album: 'album', single: 'album', ep: 'album', artist: 'artist', playlist: 'playlist', podcast: 'podcast', episode: 'episode', profile: 'artist' };
  if (typeMap[typeLabel] && (!kind || context.preferTypeLabel)) kind = typeMap[typeLabel];
  if (!kind && context.kind) kind = context.kind;

  const subtitleParts = [];
  if (sub.artists.length) subtitleParts.push(sub.artists.map((a) => a.name).join(', '));
  const extra = sub.misc.filter((m, i) => !(i === 0 && typeMap[m.toLowerCase()]));
  if (!sub.artists.length && extra.length) subtitleParts.push(extra.join(' • '));
  else if (kind !== 'song' && extra.length) subtitleParts.push(...extra);

  const seconds = parseDuration(durationText);
  const playlistId = overlayNav.playlistId || titleNav.playlistId || (browse.browseId && browse.browseId.startsWith('VL') ? browse.browseId.slice(2) : null);
  return {
    kind: kind || 'song',
    id: videoId || browse.browseId || text(titleNode),
    title: text(titleNode),
    subtitle: subtitleParts.join(' • '),
    typeLabel: typeMap[typeLabel] ? sub.misc[0] : '',
    artists: sub.artists,
    album: sub.album,
    thumbnail: thumbnail(r.thumbnail, 226),
    videoId,
    browseId: browse.browseId || null,
    pageType: browse.pageType || null,
    playlistId,
    params: browse.params || null,
    setVideoId: dig(r, 'playlistItemData', 'playlistSetVideoId') || null,
    duration: durationText,
    durationSeconds: seconds,
    explicit: isExplicit(r.badges),
    circle: kind === 'artist',
    rank: r.customIndexColumn ? text(dig(r, 'customIndexColumn', 'musicCustomIndexColumnRenderer', 'text')) : null,
    unavailable: r.musicItemRendererDisplayPolicy === 'MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT',
    likeStatus: findLikeStatus(r.menu),
    feedbackTokens: findFeedbackTokens(r.menu),
  };
}

function findLikeStatus(menu) {
  const s = findFirst(menu, 'likeStatus');
  return s || null;
}

function findFeedbackTokens(menu) {
  const items = findAll(menu, 'toggleMenuServiceItemRenderer');
  for (const it of items) {
    const add = dig(it, 'defaultServiceEndpoint', 'feedbackEndpoint', 'feedbackToken');
    const remove = dig(it, 'toggledServiceEndpoint', 'feedbackEndpoint', 'feedbackToken');
    if (add || remove) return { add, remove };
  }
  return null;
}

function parseNavigationButton(r) {
  const nav = navOf(r.clickCommand || {});
  const color = dig(r, 'solid', 'leftStripeColor');
  const argb = typeof color === 'number' ? color >>> 0 : null;
  return {
    kind: 'mood',
    id: (nav.browseId || '') + ':' + (nav.params || text(r.buttonText)),
    title: text(r.buttonText),
    browseId: nav.browseId,
    params: nav.params,
    color: argb != null ? `#${(argb & 0xffffff).toString(16).padStart(6, '0')}` : null,
  };
}

function parsePlaylistPanelVideo(r) {
  if (!r) return null;
  const byline = runs(r.longBylineText);
  const sub = splitSubtitleRuns(byline);
  const nav = navOf(r);
  return {
    kind: 'song',
    id: r.videoId,
    videoId: r.videoId,
    title: text(r.title),
    subtitle: sub.artists.map((a) => a.name).join(', ') || text(r.shortBylineText),
    artists: sub.artists.length ? sub.artists : [{ name: text(r.shortBylineText), id: null }],
    album: sub.album,
    thumbnail: thumbnail(r.thumbnail, 226),
    duration: text(r.lengthText),
    durationSeconds: parseDuration(text(r.lengthText)),
    playlistId: nav.playlistId || null,
    explicit: isExplicit(r.badges),
    musicVideoType: nav.musicVideoType || null,
    selected: !!r.selected,
  };
}

function parseItem(container, context) {
  if (!container) return null;
  if (container.musicTwoRowItemRenderer) return parseTwoRowItem(container.musicTwoRowItemRenderer);
  if (container.musicResponsiveListItemRenderer) return parseResponsiveItem(container.musicResponsiveListItemRenderer, context);
  if (container.musicNavigationButtonRenderer) return parseNavigationButton(container.musicNavigationButtonRenderer);
  if (container.musicMultiRowListItemRenderer) {
    const r = container.musicMultiRowListItemRenderer;
    const nav = navOf(dig(r, 'onTap') || {});
    return {
      kind: 'episode',
      id: nav.videoId || text(r.title),
      videoId: nav.videoId || null,
      title: text(r.title),
      subtitle: text(r.subtitle),
      description: text(r.description),
      thumbnail: thumbnail(r.thumbnail),
      artists: [],
    };
  }
  if (container.playlistPanelVideoRenderer) return parsePlaylistPanelVideo(container.playlistPanelVideoRenderer);
  return null;
}

// ───────────────────────── shelves / sections ─────────────────────────

const CHART_WORDS = /chart|top \d+|trending|top songs|top music videos|top artists/i;

function continuationToken(node) {
  const t =
    findFirst(node, 'nextContinuationData')?.continuation ||
    findFirst(node, 'continuationCommand')?.token ||
    findFirst(node, 'nextRadioContinuationData')?.continuation;
  return t || null;
}

function parseShelf(key, shelf) {
  switch (key) {
    case 'musicCarouselShelfRenderer':
    case 'musicImmersiveCarouselShelfRenderer': {
      const header = dig(shelf, 'header', 'musicCarouselShelfBasicHeaderRenderer') || dig(shelf, 'header', 'musicImmersiveCarouselShelfBasicHeaderRenderer') || {};
      const title = text(header.title);
      const items = (shelf.contents || []).map((c) => parseItem(c)).filter(Boolean);
      const moreNav = navOf(dig(header, 'moreContentButton', 'buttonRenderer') || {}) || {};
      const titleNav = navOf(runs(header.title)[0] || {});
      const listLayout = items.length && shelf.contents[0].musicResponsiveListItemRenderer;
      return {
        type: listLayout ? 'list-carousel' : 'carousel',
        title,
        strapline: text(header.strapline),
        thumbnail: thumbnail(header.thumbnail, 120),
        items,
        isChart: CHART_WORDS.test(title),
        more: moreNav.browseId ? moreNav : titleNav.browseId ? titleNav : null,
      };
    }
    case 'musicShelfRenderer': {
      const title = text(shelf.title);
      const items = (shelf.contents || []).map((c) => parseItem(c, { kind: shelfKindFromTitle(title) })).filter(Boolean);
      const bottom = navOf(dig(shelf, 'bottomEndpoint') ? { navigationEndpoint: shelf.bottomEndpoint } : {});
      return { type: 'list', title, items, more: bottom.browseId ? bottom : null, continuation: continuationToken(shelf.continuations || shelf.contents?.slice(-1)) };
    }
    case 'musicPlaylistShelfRenderer':
      return { type: 'list', title: '', items: (shelf.contents || []).map((c) => parseItem(c)).filter(Boolean), continuation: continuationToken(shelf.continuations || shelf.contents?.slice(-1)), playlistId: shelf.playlistId };
    case 'gridRenderer': {
      const title = text(dig(shelf, 'header', 'gridHeaderRenderer', 'title'));
      return { type: 'grid', title, items: (shelf.items || []).map((c) => parseItem(c)).filter(Boolean), continuation: continuationToken(shelf.continuations) };
    }
    case 'musicCardShelfRenderer': {
      const nav = navOf(shelf.title ? runs(shelf.title)[0] || {} : {});
      const navAll = { ...nav, ...navOf(shelf.onTap || {}) };
      const sub = splitSubtitleRuns(runs(shelf.subtitle));
      let kind = kindFromPageType(navAll.pageType) || (navAll.videoId ? 'song' : 'artist');
      const typeLabel = (sub.misc[0] || '').toLowerCase();
      if (typeLabel === 'video') kind = 'video';
      const top = {
        kind,
        id: navAll.videoId || navAll.browseId,
        title: text(shelf.title),
        subtitle: text(shelf.subtitle),
        typeLabel: sub.misc[0] || '',
        artists: sub.artists,
        album: sub.album,
        thumbnail: thumbnail(shelf.thumbnail),
        videoId: navAll.videoId || null,
        browseId: navAll.browseId || null,
        pageType: navAll.pageType || null,
        circle: kind === 'artist',
      };
      const items = (shelf.contents || []).map((c) => parseItem(c)).filter(Boolean);
      return { type: 'top-result', title: text(dig(shelf, 'header', 'musicCardShelfHeaderBasicRenderer', 'title')) || 'Top result', top, items };
    }
    case 'musicDescriptionShelfRenderer':
      return { type: 'description', title: text(shelf.header), text: text(shelf.description), footer: text(shelf.footer) };
    case 'musicResponsiveHeaderRenderer':
    case 'musicDetailHeaderRenderer':
    case 'musicImmersiveHeaderRenderer':
    case 'musicVisualHeaderRenderer':
      return null;
    default:
      return null;
  }
}

function shelfKindFromTitle(title) {
  const t = (title || '').toLowerCase();
  if (t.includes('song')) return 'song';
  if (t.includes('video')) return 'video';
  if (t.includes('album') || t.includes('single')) return 'album';
  if (t.includes('artist') || t.includes('profile')) return 'artist';
  if (t.includes('playlist')) return 'playlist';
  if (t.includes('episode')) return 'episode';
  if (t.includes('podcast')) return 'podcast';
  return null;
}

const SHELF_KEYS = [
  'musicCarouselShelfRenderer',
  'musicImmersiveCarouselShelfRenderer',
  'musicShelfRenderer',
  'musicPlaylistShelfRenderer',
  'gridRenderer',
  'musicCardShelfRenderer',
  'musicDescriptionShelfRenderer',
];

function parseSectionList(contents) {
  const sections = [];
  for (const c of contents || []) {
    for (const key of SHELF_KEYS) {
      if (c[key]) {
        const s = parseShelf(key, c[key]);
        if (s && (s.items?.length || s.type === 'description' || s.top)) {
          s.id = `${key}:${s.title}:${sections.length}`;
          sections.push(s);
        }
      }
    }
    // Some pages nest shelves or bare items inside itemSectionRenderer (new search layout)
    if (c.itemSectionRenderer) {
      const inner = c.itemSectionRenderer.contents || [];
      const bareItems = inner.map((x) => parseItem(x, { preferTypeLabel: true })).filter(Boolean);
      if (bareItems.length) {
        const last = sections[sections.length - 1];
        if (last && last.type === 'list' && last.merged) last.items.push(...bareItems);
        else sections.push({ type: 'list', title: '', items: bareItems, merged: true, id: `items:${sections.length}` });
      } else {
        sections.push(...parseSectionList(inner));
      }
    }
  }
  return sections;
}

function sectionListContents(resp) {
  const lists = findAll(resp, 'sectionListRenderer');
  return lists.flatMap((l) => l.contents || []);
}

// ───────────────────────── pages ─────────────────────────

function parseBrowsePage(resp) {
  const tabs = dig(resp, 'contents', 'singleColumnBrowseResultsRenderer', 'tabs');
  const sectionList = tabs ? findFirst(tabs[0], 'sectionListRenderer') : findFirst(resp, 'sectionListRenderer');
  const sections = parseSectionList(sectionList?.contents);
  const chips = (findFirst(sectionList?.header, 'chipCloudRenderer')?.chips || []).map((c) => {
    const r = c.chipCloudChipRenderer || {};
    const nav = navOf(r.navigationEndpoint || {});
    return { title: text(r.text), browseId: nav.browseId, params: nav.params };
  });
  const title = text(dig(resp, 'header', 'musicHeaderRenderer', 'title')) || text(findFirst(resp.header, 'title'));
  return {
    title,
    sections,
    chips,
    continuation: continuationToken(sectionList?.continuations),
  };
}

function parseContinuation(resp) {
  const cont = resp.continuationContents || {};
  if (cont.sectionListContinuation) {
    return { sections: parseSectionList(cont.sectionListContinuation.contents), continuation: continuationToken(cont.sectionListContinuation.continuations) };
  }
  const shelf = cont.musicShelfContinuation || cont.musicPlaylistShelfContinuation || cont.gridContinuation;
  if (shelf) {
    const items = (shelf.contents || shelf.items || []).map((c) => parseItem(c)).filter(Boolean);
    return { items, continuation: continuationToken(shelf.continuations) };
  }
  // New-style continuation: onResponseReceivedActions.appendContinuationItemsAction
  const appended = findAll(resp, 'continuationItems')[0];
  if (appended) {
    const items = appended.map((c) => parseItem(c)).filter(Boolean);
    const sections = parseSectionList(appended);
    return { items, sections, continuation: continuationToken(appended.slice(-1)) };
  }
  if (resp.contents) {
    const page = parseBrowsePage(resp);
    return { items: [], sections: page.sections, continuation: page.continuation };
  }
  return { items: [], sections: [], continuation: null };
}

function parseDetailHeader(resp) {
  const h =
    findFirst(resp, 'musicResponsiveHeaderRenderer') ||
    findFirst(resp, 'musicDetailHeaderRenderer') ||
    findFirst(resp, 'musicEditablePlaylistDetailHeaderRenderer')?.header?.musicDetailHeaderRenderer ||
    findFirst(resp, 'musicEditablePlaylistDetailHeaderRenderer')?.header?.musicResponsiveHeaderRenderer;
  if (!h) return null;
  const strap = runs(h.straplineTextOne);
  const subtitleRuns = runs(h.subtitle);
  const sub = splitSubtitleRuns([...strap, ...subtitleRuns]);
  const description = text(dig(h, 'description', 'musicDescriptionShelfRenderer', 'description')) || text(h.description);
  return {
    title: text(h.title),
    author: text(h.straplineTextOne) || sub.artists.map((a) => a.name).join(', '),
    authorId: sub.artists[0]?.id || null,
    artists: sub.artists,
    subtitle: text(h.subtitle),
    secondSubtitle: text(h.secondSubtitle),
    description,
    thumbnail: thumbnail(h.thumbnail, 720),
    isEditable: !!findFirst(resp, 'musicEditablePlaylistDetailHeaderRenderer'),
    inLibrary: findAll(h, 'toggleButtonRenderer').some((t) => t.isToggled) || null,
  };
}

function parsePlaylistOrAlbum(resp, browseId) {
  const header = parseDetailHeader(resp) || {};
  const secondary = dig(resp, 'contents', 'twoColumnBrowseResultsRenderer', 'secondaryContents');
  const source = secondary || resp.contents;
  const shelves = findAll(source, 'musicPlaylistShelfRenderer').concat(findAll(source, 'musicShelfRenderer'));
  let tracks = [];
  let continuation = null;
  for (const shelf of shelves) {
    tracks = tracks.concat((shelf.contents || []).map((c) => parseItem(c)).filter((x) => x && x.videoId));
    continuation = continuation || continuationToken(shelf.continuations || shelf.contents?.slice(-1));
  }
  const isAlbum = browseId.startsWith('MPRE');
  if (isAlbum) {
    tracks = tracks.map((t) => ({
      ...t,
      album: t.album || { name: header.title, id: browseId },
      thumbnail: t.thumbnail || header.thumbnail,
      artists: t.artists.length ? t.artists : header.artists || [],
      subtitle: t.subtitle || header.author,
    }));
  }
  const albumPlaylistId =
    findFirst(resp, 'watchPlaylistEndpoint')?.playlistId || findFirst(resp, 'audioPlaylistId') || null;
  const more = secondary ? parseSectionList(findFirst(secondary, 'sectionListRenderer')?.contents).filter((s) => s.type === 'carousel') : [];
  return {
    id: browseId,
    kind: isAlbum ? 'album' : 'playlist',
    playlistId: isAlbum ? albumPlaylistId : browseId.replace(/^VL/, ''),
    ...header,
    tracks,
    continuation,
    more,
  };
}

function parseArtist(resp, browseId) {
  const h = findFirst(resp.header, 'musicImmersiveHeaderRenderer') || findFirst(resp.header, 'musicVisualHeaderRenderer') || findFirst(resp, 'musicImmersiveHeaderRenderer') || {};
  const sub = findFirst(h, 'subscribeButtonRenderer') || {};
  const radioNav = navOf(dig(h, 'startRadioButton', 'buttonRenderer') || {});
  const shuffleNav = navOf(dig(h, 'playButton', 'buttonRenderer') || {});
  const sections = parseBrowsePage(resp).sections;
  return {
    id: browseId,
    kind: 'artist',
    name: text(h.title),
    description: text(h.description),
    thumbnail: thumbnail(h.thumbnail, 1200),
    subscribed: !!sub.subscribed,
    subscriberCount: text(sub.subscriberCountText) || text(sub.longSubscriberCountText),
    channelId: sub.channelId || browseId,
    radio: radioNav.playlistId ? radioNav : null,
    shuffle: shuffleNav.playlistId ? shuffleNav : null,
    monthlyListeners: text(h.monthlyListenerCount),
    sections,
  };
}

function parseSearch(resp) {
  const tab = findFirst(resp, 'tabbedSearchResultsRenderer');
  const sectionList = tab ? findFirst(tab.tabs[0], 'sectionListRenderer') : findFirst(resp, 'sectionListRenderer');
  const sections = parseSectionList(sectionList?.contents).map((s) => {
    if (s.type === 'list') s.items = s.items.map((i) => ({ ...i, kind: shelfKindFromTitle(s.title) && i.kind === 'song' ? shelfKindFromTitle(s.title) : i.kind }));
    return s;
  });
  return { sections, continuation: continuationToken(sections.length ? sectionList.contents.slice(-1) : null) };
}

function parseSuggestions(resp) {
  const out = [];
  for (const sec of resp.contents || []) {
    for (const c of dig(sec, 'searchSuggestionsSectionRenderer', 'contents') || []) {
      if (c.searchSuggestionRenderer) {
        out.push({ type: 'query', query: text(c.searchSuggestionRenderer.suggestion), id: text(c.searchSuggestionRenderer.suggestion) });
      } else if (c.musicResponsiveListItemRenderer) {
        const item = parseResponsiveItem(c.musicResponsiveListItemRenderer, { preferTypeLabel: true });
        out.push({ type: 'item', id: item.id, item });
      }
    }
  }
  return out;
}

function parseWatchNext(resp) {
  const tabs = findFirst(resp, 'watchNextTabbedResultsRenderer')?.tabs || [];
  const panel = findFirst(tabs[0], 'playlistPanelRenderer') || {};
  const tracks = (panel.contents || [])
    .map((c) => c.playlistPanelVideoRenderer || dig(c, 'playlistPanelVideoWrapperRenderer', 'primaryRenderer', 'playlistPanelVideoRenderer'))
    .map(parsePlaylistPanelVideo)
    .filter((t) => t && t.videoId);
  const lyricsTab = tabs.find((t) => String(dig(t, 'tabRenderer', 'endpoint', 'browseEndpoint', 'browseId') || '').startsWith('MPLY'));
  const relatedTab = tabs.find((t) => String(dig(t, 'tabRenderer', 'endpoint', 'browseEndpoint', 'browseId') || '').startsWith('MPTRt'));
  return {
    tracks,
    playlistId: panel.playlistId || null,
    title: panel.title || '',
    continuation: continuationToken(panel.continuations),
    lyricsBrowseId: dig(lyricsTab, 'tabRenderer', 'endpoint', 'browseEndpoint', 'browseId') || null,
    relatedBrowseId: dig(relatedTab, 'tabRenderer', 'endpoint', 'browseEndpoint', 'browseId') || null,
  };
}

function parseLyrics(resp) {
  const shelf = findFirst(resp, 'musicDescriptionShelfRenderer');
  if (!shelf) return null;
  return { text: text(shelf.description), source: text(shelf.footer) };
}

function parseAccount(resp) {
  const h = findFirst(resp, 'activeAccountHeaderRenderer');
  if (!h) return null;
  return {
    name: text(h.accountName),
    handle: text(h.channelHandle) || null,
    email: text(h.email) || null,
    photo: thumbnail(h.accountPhoto, 120),
  };
}

module.exports = {
  text,
  findAll,
  findFirst,
  thumbnail,
  formatDuration,
  parseDuration,
  parseBrowsePage,
  parseContinuation,
  parsePlaylistOrAlbum,
  parseArtist,
  parseSearch,
  parseSuggestions,
  parseWatchNext,
  parseLyrics,
  parseAccount,
  parseSectionList,
};
