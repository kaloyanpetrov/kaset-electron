// PlayerBar.swift, QueueView, LyricsView, FullScreenPlayerView, MiniPlayer.
import { html, useState, useEffect, useRef, useMemo } from '../lib.js';
import { Icon, CassetteIcon } from '../icons.js';
import { Glass, CaptionButtons, Img, Slider, formatTime, openMenu, StateView, Spinner, Explicit, sizedImage } from './common.js';
import { useStore, setState, state, subscribe } from '../store.js';
import { player, api, goToArtist, goToAlbum } from '../api.js';
import { songMenuItems } from './items.js';
import { AirPlayButton } from './airplay.js';

// Smoothly interpolated playback position between main-process updates.
let progressBase = { value: 0, at: performance.now(), playing: false, id: null };
subscribe(() => {
  const p = state.player;
  const id = p.currentTrack?.videoId;
  if (p.progress !== progressBase.raw || p.isPlaying !== progressBase.playing || id !== progressBase.id) {
    progressBase = { value: p.progress, raw: p.progress, at: performance.now(), playing: p.isPlaying, id };
  }
});
function currentProgress() {
  const p = progressBase;
  if (!p.playing) return p.value;
  const d = state.player.duration || Infinity;
  return Math.min(d, p.value + (performance.now() - p.at) / 1000);
}
export function useProgress(fps = 30) {
  const [v, setV] = useState(currentProgress());
  useEffect(() => {
    // A timer instead of requestAnimationFrame: the bar moves slowly, and rAF would keep
    // the GPU producing frames all the time.
    const id = setInterval(() => setV(currentProgress()), Math.max(1000 / fps, 200));
    return () => clearInterval(id);
  }, [fps]);
  return v;
}

function PBButton({ icon, size = 16, label, onClick, selected, accent, disabled, children, class: cls = '' }) {
  return html`<button
    class=${`icon-button ${selected ? 'selected' : ''} ${accent ? 'accent' : ''} ${cls}`}
    title=${label}
    aria-label=${label}
    onClick=${onClick}
    disabled=${disabled}
  >
    <${Icon} name=${icon} size=${size} key=${icon} class=${accent ? 'bounce' : ''} />${children}
  </button>`;
}

function Marquee({ text }) {
  const ref = useRef(null);
  const [shift, setShift] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const inner = el.firstChild;
    const overflow = inner.scrollWidth - el.clientWidth;
    setShift(overflow > 2 ? -(overflow + 12) : 0);
  }, [text]);
  return html`<div ref=${ref} class=${`marquee ${shift ? 'scrolling' : 'fits'}`} style=${{ '--marquee-shift': shift + 'px' }}><span>${text}</span></div>`;
}

export function PlayerBar() {
  const p = useStore((s) => s.player);
  const ui = useStore((s) => ({ showLyrics: s.ui.showLyrics, showQueue: s.ui.showQueue }));
  const auth = useStore((s) => s.auth);
  const hidden = useStore((s) => s.settings.hiddenPlayerBarControls || []);
  const [compact, setCompact] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const volTimer = useRef(null);
  const lastVolume = useRef(0.7);
  // Unmuting a speaker must not reuse the PC's level, which can be far too loud for it.
  const onSpeaker = useStore((s) => s.airplay.status === 'on');
  useEffect(() => void (lastVolume.current = onSpeaker ? 0.25 : 0.7), [onSpeaker]);
  // The volume slider opens on hover and closes shortly after the pointer leaves,
  // so there's time to travel from the button up to the slider.
  const showVolume = () => {
    clearTimeout(volTimer.current);
    setVolumeOpen(true);
  };
  const hideVolume = () => {
    clearTimeout(volTimer.current);
    volTimer.current = setTimeout(() => setVolumeOpen(false), 280);
  };
  useEffect(() => () => clearTimeout(volTimer.current), []);
  const toggleMute = () => {
    if (p.volume > 0) {
      lastVolume.current = p.volume;
      player.setVolume(0);
    } else {
      player.setVolume(lastVolume.current || 0.7);
    }
  };
  const barRef = useRef(null);
  const track = p.currentTrack;
  const disabled = !track;
  const visible = (c) => !hidden.includes(c);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setCompact(e.contentRect.width <= 760));
    if (barRef.current) ro.observe(barRef.current);
    return () => ro.disconnect();
  }, []);

  const artist = track ? track.subtitle || (track.artists || []).map((a) => a.name).join(', ') || 'Unknown Artist' : 'Kaset';
  const canArtist = track && (track.artists || []).some((a) => a.id);
  const canAlbum = track && track.album && track.album.id;
  const volIcon = p.volume === 0 ? 'speakerMute' : p.volume < 0.34 ? 'speaker0' : p.volume < 0.67 ? 'speaker1' : 'speaker2';

  const customize = (e) =>
    openMenu(e, [
      { header: 'Show in Player Bar' },
      ...[
        ['like', 'Like'],
        ['dislike', 'Dislike'],
        ['shuffle', 'Shuffle'],
        ['repeat', 'Repeat'],
        ['volume', 'Volume'],
        ['lyrics', 'Lyrics'],
        ['queue', 'Queue'],
        ['video', 'Video'],
        ['airplay', 'AirPlay'],
        ['miniPlayer', 'Mini Player'],
      ].map(([key, label]) => ({
        label,
        checked: visible(key),
        action: () => {
          const next = visible(key) ? [...hidden, key] : hidden.filter((h) => h !== key);
          setState({ settings: { hiddenPlayerBarControls: next } });
          window.kaset.invoke('settings.set', 'hiddenPlayerBarControls', next);
        },
      })),
    ]);

  const glowUrl = track?.thumbnail;

  return html`<div class="player-bar-wrap" ref=${barRef}>
    ${volumeOpen && html`<${VolumeOverlay} volume=${p.volume} icon=${volIcon} onEnter=${showVolume} onLeave=${hideVolume} anchor=${barRef} />`}
    <${Glass} class="player-bar" radius="capsule" bezel=${18} scale=${44} blur=${7} interactive onContextMenu=${customize}>
      <div class=${`pb-song ${compact ? 'compact' : ''}`} onContextMenu=${(e) => track && (e.stopPropagation(), openMenu(e, songMenuItems(track)))}>
        <div class="pb-art" onClick=${() => track && (canAlbum ? goToAlbum(track) : setState({ ui: { showFullScreen: true } }))} title=${canAlbum ? 'Go to Album' : ''}>
          ${glowUrl && html`<div class="glow" style=${{ backgroundImage: `url("${glowUrl}")` }}></div>`}
          ${track ? html`<${Img} src=${track.thumbnail} size=${40} />` : html`<div class="placeholder"><${CassetteIcon} size=${18} /></div>`}
          ${track && html`<div class="hover-overlay"><${Icon} name=${canAlbum ? 'disc' : 'expand'} size=${14} /></div>`}
        </div>
        ${compact
          ? html`<${PBButton} icon="expand" size=${14} label="Now Playing" disabled=${disabled} onClick=${() => setState({ ui: { showFullScreen: true } })} />`
          : html`<div class="pb-details">
              <div onClick=${() => track && setState({ ui: { showFullScreen: true } })} title="Now Playing">
                <${Marquee} text=${track ? track.title : 'Not Playing'} />
              </div>
              <button class=${`pb-artist ${canArtist ? 'link' : ''}`} disabled=${!canArtist} onClick=${() => goToArtist(track)}>${artist}</button>
            </div>`}
        ${auth === 'loggedIn' &&
        html`<div class="pb-song-actions">
          ${visible('like') && html`<${PBButton} icon=${p.likeStatus === 'LIKE' ? 'thumbsUpFill' : 'thumbsUp'} label="Like" accent=${p.likeStatus === 'LIKE'} selected=${p.likeStatus === 'LIKE'} disabled=${disabled} onClick=${() => player.rate('like')} />`}
          ${visible('dislike') && html`<${PBButton} icon=${p.likeStatus === 'DISLIKE' ? 'thumbsDownFill' : 'thumbsDown'} label="Dislike" accent=${p.likeStatus === 'DISLIKE'} selected=${p.likeStatus === 'DISLIKE'} disabled=${disabled} onClick=${() => player.rate('dislike')} />`}
        </div>`}
      </div>

      <div class="pb-progress">
        ${p.isShowingAd ? html`<div class="pb-ad">Ad playing • Your music will resume shortly</div>` : html`<${Timeline} />`}
        <div class="pb-controls">
          ${visible('shuffle') &&
          html`<${PBButton}
            icon="shuffle"
            label=${`Shuffle: ${p.shuffleMode === 'smart' ? 'Smart' : p.shuffleMode === 'on' ? 'On' : 'Off'}`}
            accent=${p.shuffleMode !== 'off'}
            selected=${p.shuffleMode !== 'off'}
            disabled=${disabled}
            class="shuffle-smart"
            onClick=${() => player.cycleShuffle()}
          >${p.shuffleMode === 'smart' && html`<span class="spark"><${Icon} name="sparkles" size=${8} /></span>`}</${PBButton}>`}
          <${PBButton} icon="backward" size=${13} label="Previous track" disabled=${disabled} onClick=${() => player.previous()} />
          <${PBButton} icon=${p.isPlaying ? 'pause' : 'play'} size=${20} label=${p.isPlaying ? 'Pause' : 'Play'} disabled=${disabled} onClick=${() => player.toggle()} />
          <${PBButton} icon="forward" size=${13} label="Next track" disabled=${disabled} onClick=${() => player.next()} />
          ${visible('repeat') &&
          html`<${PBButton}
            icon=${p.repeatMode === 'one' ? 'repeat1' : 'repeat'}
            label=${`Repeat: ${p.repeatMode === 'one' ? 'One' : p.repeatMode === 'all' ? 'All' : 'Off'}`}
            accent=${p.repeatMode !== 'off'}
            selected=${p.repeatMode !== 'off'}
            disabled=${disabled}
            onClick=${() => player.cycleRepeat()}
          />`}
          ${visible('volume') && html`<span class="volume-hover" onMouseEnter=${showVolume} onMouseLeave=${hideVolume}><${PBButton} icon=${volIcon} size=${15} label=${`Volume ${Math.round(p.volume * 100)}%`} selected=${volumeOpen} onClick=${toggleMute} /></span>`}
        </div>
      </div>

      <div class="pb-options">
        ${visible('lyrics') &&
        html`<${PBButton}
          icon=${ui.showLyrics ? 'quoteFill' : 'quote'}
          label="Lyrics"
          accent=${ui.showLyrics}
          selected=${ui.showLyrics}
          onClick=${() => setState({ ui: { showLyrics: !ui.showLyrics, showQueue: false } })}
        />`}
        ${visible('queue') && html`<${PBButton} icon="list" label="Queue" accent=${ui.showQueue} selected=${ui.showQueue} onClick=${() => setState({ ui: { showQueue: !ui.showQueue, showLyrics: false } })} />`}
        ${visible('video') &&
        html`<${PBButton} icon=${p.showVideo ? 'pipExit' : 'pipEnter'} size=${15} label="Video (Ctrl+Shift+V)" accent=${p.showVideo} selected=${p.showVideo} disabled=${!track || !p.hasVideo} onClick=${() => player.setShowVideo(!p.showVideo)} />`}
        ${visible('airplay') && html`<${AirPlayButton} />`}
        ${visible('miniPlayer') && html`<${PBButton} icon=${p.isMiniPlayerVisible ? 'macwindow' : 'miniPlayer'} size=${15} label="Switch to Mini Player (Ctrl+Shift+M)" onClick=${() => player.toggleMini()} />`}
      </div>
    </${Glass}>
  </div>`;
}

function Timeline() {
  const duration = useStore((s) => s.player.duration);
  const loading = useStore((s) => s.player.isLoading);
  const hasTrack = useStore((s) => !!s.player.currentTrack);
  const progress = useProgress(20);
  const [scrub, setScrub] = useState(null);
  const shown = scrub ?? progress;
  return html`<div class="pb-timeline">
    <div class="pb-times"><span>${formatTime(shown)}</span><span>-${formatTime(Math.max(0, duration - shown))}</span></div>
    <${Slider}
      value=${shown}
      max=${duration || 1}
      disabled=${!hasTrack || !duration}
      loading=${loading}
      formatHover=${formatTime}
      onScrub=${setScrub}
      onCommit=${(v) => {
        setScrub(null);
        player.seek(v);
      }}
    />
  </div>`;
}

function VolumeOverlay({ volume, icon, onEnter, onLeave, anchor }) {
  const [left, setLeft] = useState(0);
  // While dragging, the slider follows the pointer directly; the player's own value
  // (which arrives a moment later) would make it stutter.
  const [drag, setDrag] = useState(null);
  const track = useRef(null);
  const box = useRef(null);
  const dragging = useRef(false);
  const pending = useRef(null);
  const frame = useRef(0);
  useEffect(() => {
    const btn = anchor.current?.querySelector('[aria-label^="Volume"]');
    const host = anchor.current?.getBoundingClientRect();
    if (btn && host) {
      const r = btn.getBoundingClientRect();
      setLeft(r.left - host.left + r.width / 2 - 23);
    }
    return () => cancelAnimationFrame(frame.current);
  }, []);
  // At most one update to the player per frame, however fast the pointer moves.
  const send = (v) => {
    pending.current = v;
    if (!frame.current) {
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        player.setVolume(pending.current);
      });
    }
  };
  const valueAt = (clientY) => {
    const r = track.current.getBoundingClientRect();
    return Math.min(1, Math.max(0, 1 - (clientY - r.top) / r.height));
  };
  const down = (e) => {
    e.preventDefault();
    dragging.current = true;
    const apply = (y) => {
      if (!track.current) return;
      const v = valueAt(y);
      setDrag(v);
      send(v);
    };
    apply(e.clientY);
    const mv = (ev) => apply(ev.clientY);
    const up = (ev) => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      dragging.current = false;
      setDrag(null);
      // If the pointer was released outside the slider, close it as if it had left.
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      if (!box.current || !under || !box.current.contains(under)) onLeave();
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  };
  const shown = drag ?? volume;
  return html`<div ref=${box} style=${{ position: 'absolute', left: left + 'px', bottom: 0 }} onMouseEnter=${onEnter} onMouseLeave=${() => !dragging.current && onLeave()}>
    <${Glass} class="volume-overlay strong" radius="capsule" bezel=${12} scale=${26}
      onWheel=${(e) => send(Math.min(1, Math.max(0, volume - Math.sign(e.deltaY) * 0.04)))}>
      <div class="vol-readout">${Math.round(shown * 100)}</div>
      <div class="vslider ${drag != null ? 'dragging' : ''}" ref=${track} onPointerDown=${down}><div class="fill" style=${{ height: shown * 100 + '%' }}></div></div>
      <${Icon} name=${icon} size=${15} />
    </${Glass}>
  </div>`;
}

// ───────────── Queue (QueueView) ─────────────

export function QueuePanel({ embedded }) {
  const queue = useStore((s) => s.player.queue);
  const index = useStore((s) => s.player.index);
  const isPlaying = useStore((s) => s.player.isPlaying);
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const listRef = useRef(null);
  useEffect(() => {
    const el = listRef.current?.querySelector('.queue-row.current');
    if (el) el.scrollIntoView({ block: 'center' });
  }, [index]);
  const body = html`<div class="panel-header">
      <h3>Up Next</h3>
      ${queue.length > 1 && html`<button class="clear" onClick=${() => player.clearQueue()}>Clear</button>`}
      <button class="edit" title="Shuffle upcoming" onClick=${() => player.toggleShuffle()}><${Icon} name="shuffle" size=${13} /></button>
    </div>
    <div class="panel-body" ref=${listRef}>
      ${!queue.length
        ? html`<${StateView} icon="list" title="No Queue" message="Play songs from a playlist or album to build your queue." />`
        : queue.map(
            (e, i) => html`<div
              key=${e.id}
              class=${`queue-row ${i === index ? 'current' : ''} ${drag === i ? 'dragging' : ''} ${over === i && drag !== i ? 'drop-target' : ''}`}
              role="button"
              draggable=${true}
              onDragStart=${() => setDrag(i)}
              onDragOver=${(ev) => (ev.preventDefault(), setOver(i))}
              onDragEnd=${() => (setDrag(null), setOver(null))}
              onDrop=${(ev) => {
                ev.preventDefault();
                if (drag != null && drag !== i) player.moveInQueue(drag, i);
                setDrag(null);
                setOver(null);
              }}
              onClick=${() => player.playFromQueue(e.id)}
              onContextMenu=${(ev) =>
                openMenu(ev, [
                  ...songMenuItems(e.song),
                  '-',
                  { label: 'Remove from Queue', icon: 'minus', destructive: true, disabled: i === index, action: () => player.removeFromQueue(e.id) },
                ])}
            >
              <div class="qindex">${i === index ? html`<div class=${`now-playing-bars ${isPlaying ? '' : 'paused'}`}><i></i><i></i><i></i></div>` : i + 1}</div>
              <${Img} src=${e.song.thumbnail} size=${40} />
              <div class="qtext">
                <div class="qtitle">${e.song.title}</div>
                <div class="qsub">${e.song.subtitle || (e.song.artists || []).map((a) => a.name).join(', ')}${e.source === 'suggested' && html`<span class="suggested-badge"><${Icon} name="sparkles" size=${9} />Suggested</span>`}</div>
              </div>
              <span class="qdur">${e.song.duration || ''}</span>
              ${i !== index && html`<button class="icon-button qremove" title="Remove" onClick=${(ev) => (ev.stopPropagation(), player.removeFromQueue(e.id))}><${Icon} name="xmark" size=${12} /></button>`}
            </div>`
          )}
    </div>`;
  if (embedded) return html`<${Glass} class="side-pane" radius=${28} bezel=${20} scale=${42} style="flex:1;display:flex;flex-direction:column;border-radius:28px;overflow:hidden">${body}</${Glass}>`;
  return html`<${Glass} class="side-panel" radius=${28} bezel=${20} scale=${42} interactive>${body}</${Glass}>`;
}

// ───────────── Lyrics (LyricsView + SyncedLyricsDisplayView) ─────────────

export function useLyrics() {
  const track = useStore((s) => s.player.currentTrack);
  const [data, setData] = useState({ status: 'idle', lyrics: null });
  useEffect(() => {
    if (!track) return setData({ status: 'none', lyrics: null });
    let alive = true;
    setData({ status: 'loading', lyrics: null });
    api
      .lyrics(JSON.parse(JSON.stringify(track)))
      .then((l) => alive && setData({ status: l ? 'loaded' : 'empty', lyrics: l }))
      .catch(() => alive && setData({ status: 'empty', lyrics: null }));
    return () => (alive = false);
  }, [track?.videoId]);
  return data;
}

export function LyricsBody({ big }) {
  const { status, lyrics } = useLyrics();
  // An AirPlay speaker plays a moment after the page does; the lyrics follow what is heard.
  const progress = useProgress(10) - useStore((s) => s.player.outputDelay || 0);
  const bodyRef = useRef(null);
  const synced = lyrics?.synced && lyrics.synced.length ? lyrics.synced : null;
  const currentIdx = useMemo(() => {
    if (!synced) return -1;
    let idx = -1;
    for (let i = 0; i < synced.length; i++) {
      if (synced[i].time <= progress + 0.25) idx = i;
      else break;
    }
    return idx;
  }, [synced, Math.floor(progress * 4)]);
  const userScrolled = useRef(0);
  useEffect(() => {
    if (currentIdx < 0 || Date.now() - userScrolled.current < 3000) return;
    const el = bodyRef.current?.querySelector(`[data-line="${currentIdx}"]`);
    if (el) {
      const body = bodyRef.current;
      body.scrollTo({ top: el.offsetTop - body.clientHeight * 0.32, behavior: 'smooth' });
    }
  }, [currentIdx]);

  if (status === 'none') return html`<${StateView} icon="musicNote" title="No Song Playing" message="Play a song to view its lyrics here." />`;
  if (status === 'loading') return html`<div class="state-view"><${Spinner} /><p>Loading lyrics...</p></div>`;
  if (status === 'empty' || !lyrics) return html`<${StateView} icon="quote" title="No Lyrics Available" message="There aren't any lyrics available for this song." />`;
  if (synced)
    return html`<div class="lyrics-body" ref=${bodyRef} onWheel=${() => (userScrolled.current = Date.now())}>
      ${synced.map(
        (l, i) => html`<button
          key=${i}
          data-line=${i}
          class=${`lyric-line ${i === currentIdx ? 'current' : i < currentIdx ? 'past' : ''} ${l.text ? '' : 'empty'}`}
          onClick=${() => player.seek(l.time)}
        >${l.text || '♪'}</button>`
      )}
      <div class="lyrics-source">${lyrics.source}</div>
    </div>`;
  return html`<div class="lyrics-body" ref=${bodyRef}>
    <div class="lyrics-plain" style=${big ? 'font-size:22px;font-weight:600' : ''}>${lyrics.text}</div>
    <div class="lyrics-source">${lyrics.source}</div>
  </div>`;
}

export function LyricsPanel() {
  const track = useStore((s) => s.player.currentTrack);
  return html`<${Glass} class="side-panel" radius=${28} bezel=${20} scale=${42} interactive>
    <div class="panel-header">
      <h3>Lyrics</h3>
      ${track && html`<span style="font-size:11px;color:var(--label-2);max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${track.title}</span>`}
    </div>
    <${LyricsBody} />
  </${Glass}>`;
}

// ───────────── Full-screen player (FullScreenPlayerView) ─────────────

export function FullScreenPlayer() {
  const p = useStore((s) => s.player);
  const winMaximized = useStore((s) => s.ui.windowState?.maximized);
  const [pane, setPane] = useState('lyrics');
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const r = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', r);
    const esc = (e) => e.key === 'Escape' && setState({ ui: { showFullScreen: false } });
    window.addEventListener('keydown', esc);
    return () => (window.removeEventListener('resize', r), window.removeEventListener('keydown', esc));
  }, []);
  const track = p.currentTrack;
  const colW = pane ? size.w / 2 : size.w;
  const art = Math.max(180, Math.min(size.h - 330, colW - 120, 560));
  const fontSize = Math.max(14, Math.min(20, art * 0.05));
  const progress = useProgress(20);
  const [scrub, setScrub] = useState(null);
  const shown = scrub ?? progress;
  const close = () => setState({ ui: { showFullScreen: false } });
  return html`<div class="fullscreen-player">
    <div class="fs-backdrop">${track && html`<img src=${sizedImage(track.thumbnail, 120)} referrerpolicy="no-referrer" />`}</div>
    <div class="fs-layout">
      <div class="fs-column" style=${{ width: colW + 'px' }}>
        <div class="fs-player" style=${{ width: art + 'px' }}>
          ${track
            ? html`<img class=${`fs-art ${p.isPlaying ? '' : 'paused'}`} src=${(track.thumbnail || '').replace(/=w\d+-h\d+/, '=w1200-h1200')} referrerpolicy="no-referrer" style=${{ width: art + 'px', height: art + 'px' }} />`
            : html`<div class="fs-art" style=${{ width: art + 'px', height: art + 'px', background: 'rgba(255,255,255,.12)', display: 'grid', placeItems: 'center' }}><${Icon} name="musicNote" size=${art * 0.32} /></div>`}
          <div class="fs-info">
            <div class="text">
              <div class="fs-title" style=${{ fontSize: fontSize + 'px' }}>${track?.title || 'Not Playing'} ${track?.explicit && html`<${Explicit} />`}</div>
              <button class="fs-sub" style=${{ fontSize: fontSize + 'px' }} onClick=${() => track && (close(), goToArtist(track))}>${track?.subtitle || ''}</button>
            </div>
            ${track && html`<button class="icon-button" onClick=${(e) => openMenu(e, songMenuItems(track))}><${Icon} name="ellipsis" size=${18} /></button>`}
          </div>
          <div class="fs-seek">
            <${Slider} value=${shown} max=${p.duration || 1} disabled=${!track} onScrub=${setScrub} onCommit=${(v) => (setScrub(null), player.seek(v))} formatHover=${formatTime} />
            <div class="pb-times" style="margin-top:8px"><span>${formatTime(shown)}</span><span>-${formatTime(Math.max(0, (p.duration || 0) - shown))}</span></div>
          </div>
          <div class="fs-transport">
            <${PBButton} icon="shuffle" label="Shuffle" accent=${p.shuffleMode !== 'off'} onClick=${() => player.cycleShuffle()} />
            <div class="main">
              <button class="icon-button" style="width:44px;height:44px" onClick=${() => player.previous()}><${Icon} name="backward" size=${24} /></button>
              <${Glass} as="button" class="icon-button big" radius="capsule" bezel=${14} scale=${30} interactive onClick=${() => player.toggle()}><${Icon} name=${p.isPlaying ? 'pause' : 'play'} size=${28} /></${Glass}>
              <button class="icon-button" style="width:44px;height:44px" onClick=${() => player.next()}><${Icon} name="forward" size=${24} /></button>
            </div>
            <${PBButton} icon=${p.repeatMode === 'one' ? 'repeat1' : 'repeat'} label="Repeat" accent=${p.repeatMode !== 'off'} onClick=${() => player.cycleRepeat()} />
          </div>
        </div>
      </div>
      ${pane &&
      html`<div class="fs-side" key=${pane}>
        ${pane === 'lyrics'
          ? html`<div class="side-pane" style="flex:1;display:flex;flex-direction:column"><${LyricsBody} big /></div>`
          : html`<${QueuePanel} embedded />`}
      </div>`}
    </div>
    <div class="fs-chrome tl">
      <${Glass} as="button" class="circle-button" radius="capsule" bezel=${10} scale=${22} interactive title="Close (Esc)" onClick=${close}><${Icon} name="chevronDown" size=${18} weight=${2.2} /></${Glass}>
    </div>
    <div class="fs-chrome tr">
      <${CaptionButtons} maximized=${winMaximized} />
    </div>
    <div class="fs-chrome br">
      <${Glass} class="circle-button" radius="capsule" bezel=${10} scale=${22} interactive><${AirPlayButton} /></${Glass}>
      <${Glass} as="button" class="circle-button" radius="capsule" bezel=${10} scale=${22} interactive title="Lyrics" style=${pane === 'lyrics' ? 'color:var(--accent)' : ''} onClick=${() => setPane(pane === 'lyrics' ? null : 'lyrics')}><${Icon} name=${pane === 'lyrics' ? 'quoteFill' : 'quote'} size=${16} /></${Glass}>
      <${Glass} as="button" class="circle-button" radius="capsule" bezel=${10} scale=${22} interactive title="Queue" style=${pane === 'queue' ? 'color:var(--accent)' : ''} onClick=${() => setPane(pane === 'queue' ? null : 'queue')}><${Icon} name="list" size=${16} /></${Glass}>
    </div>
  </div>`;
}

// ───────────── Mini player window (MiniPlayerViews) ─────────────

export function MiniPlayer() {
  const p = useStore((s) => s.player);
  const track = p.currentTrack;
  const progress = useProgress(15);
  const [scrub, setScrub] = useState(null);
  const shown = scrub ?? progress;
  return html`<div class="mini-player">
    ${track ? html`<img class="mini-art" src=${(track.thumbnail || '').replace(/=w\d+-h\d+/, '=w800-h800')} referrerpolicy="no-referrer" />` : html`<div class="mini-art" style="background:#222"></div>`}
    <div class="mini-top">
      <${Glass} as="button" radius="capsule" bezel=${8} scale=${16} interactive title="Return to Kaset" onClick=${() => player.toggleMini()}><${Icon} name="macwindow" size=${14} /></${Glass}>
      <${Glass} as="button" radius="capsule" bezel=${8} scale=${16} interactive title="Close" onClick=${() => window.kaset.window.close()}><${Icon} name="xmark" size=${13} weight=${2.2} /></${Glass}>
    </div>
    <${Glass} class="mini-controls" radius=${22} bezel=${16} scale=${36}>
      <div style="min-width:0">
        <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${track?.title || 'Not Playing'}</div>
        <div style="font-size:11px;color:rgba(255,255,255,.7);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${track?.subtitle || 'Kaset'}</div>
      </div>
      <${Slider} value=${shown} max=${p.duration || 1} disabled=${!track} onScrub=${setScrub} onCommit=${(v) => (setScrub(null), player.seek(v))} />
      <div class="row">
        <${PBButton} icon="shuffle" label="Shuffle" accent=${p.shuffleMode !== 'off'} onClick=${() => player.toggleShuffle()} />
        <${PBButton} icon="backward" size=${15} label="Previous" onClick=${() => player.previous()} />
        <${PBButton} icon=${p.isPlaying ? 'pause' : 'play'} size=${22} label="Play/Pause" onClick=${() => player.toggle()} />
        <${PBButton} icon="forward" size=${15} label="Next" onClick=${() => player.next()} />
        <${PBButton} icon=${p.repeatMode === 'one' ? 'repeat1' : 'repeat'} label="Repeat" accent=${p.repeatMode !== 'off'} onClick=${() => player.cycleRepeat()} />
      </div>
    </${Glass}>
  </div>`;
}
