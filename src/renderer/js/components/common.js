import { html, useState, useEffect, useRef } from '../lib.js';
import { Icon } from '../icons.js';
import { setState, useStore, state } from '../store.js';
import { useLiquidGlass } from '../glass.js';

/** Glass surface with refraction (Kaset `compatGlass`). */
export function Glass({ as = 'div', class: cls = '', radius = 'capsule', bezel, scale, blur, interactive, elRef, children, ...rest }) {
  const ref = useLiquidGlass({ radius, bezel, scale, blur });
  const Tag = as;
  // `elRef` lets a caller reach the element too (e.g. to measure it).
  const setRef = (el) => {
    ref.current = el;
    if (elRef) elRef.current = el;
  };
  return html`<${Tag} ref=${setRef} class=${`glass ${interactive ? 'interactive' : ''} ${cls}`} ...${rest}>${children}</${Tag}>`;
}

/**
 * Minimize / maximize / close. Small round buttons with no pill behind them; used in
 * the title bar and the full-screen Now Playing view.
 */
export function CaptionButtons({ maximized = false }) {
  const w = (action) => () => window.kaset.window[action]();
  return html`<div class="caption-buttons no-drag">
    <button title="Minimize" onClick=${w('minimize')}><${Icon} name="winMin" size=${14} weight=${1.6} /></button>
    <button title=${maximized ? 'Restore Down' : 'Maximize'} onClick=${w('toggleMaximize')}>
      <${Icon} name=${maximized ? 'winRestore' : 'winMax'} size=${14} weight=${1.6} />
    </button>
    <button class="close" title="Close" onClick=${w('close')}><${Icon} name="winClose" size=${14} weight=${1.6} /></button>
  </div>`;
}

/**
 * Google image URLs encode their size (=w544-h544, =s544). Ask for what the element
 * actually needs at the screen's pixel density instead of the full-size artwork.
 */
export function sizedImage(url, px) {
  if (!url || !px) return url;
  const n = Math.min(1200, Math.ceil((px * (window.devicePixelRatio || 1)) / 8) * 8);
  if (/googleusercontent\.com|ggpht\.com/.test(url)) {
    return url.replace(/=w\d+-h\d+([^&]*)$/, `=w${n}-h${n}$1`).replace(/=s\d+([^&]*)$/, `=s${n}$1`);
  }
  if (/i\.ytimg\.com/.test(url) && n <= 180) return url.replace(/\/(maxresdefault|sddefault|hqdefault|hq720)\.jpg/, '/mqdefault.jpg');
  return url;
}

export function Img({ src, class: cls = '', alt = '', style, size }) {
  src = sizedImage(src, size);
  // Track which src finished loading rather than a boolean reset in an effect: a cached
  // image can fire onLoad before an effect runs, which left it stuck invisible.
  const [loadedSrc, setLoadedSrc] = useState(null);
  const loaded = loadedSrc === src;
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.style.visibility = '';
    if (el && el.complete && el.naturalWidth > 0) setLoadedSrc(src);
  }, [src]);
  if (!src) return html`<div class=${cls + ' img-placeholder'} style=${style}></div>`;
  return html`<img
    src=${src}
    alt=${alt}
    class=${`${cls} ${loaded ? 'loaded' : ''}`}
    style=${style}
    loading=${size && size >= 200 ? 'eager' : 'lazy'}
    decoding="async"
    referrerpolicy="no-referrer"
    ref=${ref}
    onLoad=${() => setLoadedSrc(src)}
    onError=${(e) => (e.currentTarget.style.visibility = 'hidden')}
  />`;
}

export const Explicit = () => html`<span class="explicit" title="Explicit">E</span>`;

export function Spinner() {
  return html`<div class="spinner"></div>`;
}

export function StateView({ icon, title, message, children }) {
  return html`<div class="state-view">
    ${icon && html`<${Icon} name=${icon} size=${40} weight=${1.5} />`}
    ${title && html`<h3>${title}</h3>`}
    ${message && html`<p>${message}</p>`}
    ${children}
  </div>`;
}

export function LoadingView({ label }) {
  return html`<div class="state-view"><${Spinner} />${label && html`<p>${label}</p>`}</div>`;
}

export function ErrorView({ error, onRetry }) {
  const offline = !navigator.onLine;
  return html`<${StateView}
    icon=${offline ? 'wifiOff' : 'warning'}
    title=${offline ? 'No Connection' : 'Something went wrong'}
    message=${offline ? 'Please check your internet connection and try again.' : String(error?.message || error || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}
  >
    ${onRetry && html`<button class="button" onClick=${onRetry}>Try Again</button>`}
  </${StateView}>`;
}

/** HomeLoadingView: skeleton shelves. */
export function SkeletonShelves({ count = 3 }) {
  return html`<div class="page-stack">
    ${Array.from({ length: count }, (_, i) => html`<div key=${i}>
      <div class="shelf-header"><div class="skeleton" style="width:180px;height:18px"></div></div>
      <div class="shelf-scroller">
        ${Array.from({ length: 8 }, (_, j) => html`<div class="card" key=${j}>
          <div class="card-art skeleton"></div>
          <div class="skeleton" style="width:120px;height:11px"></div>
          <div class="skeleton" style="width:80px;height:9px"></div>
        </div>`)}
      </div>
    </div>`)}
  </div>`;
}

// ───────────── Context menu ─────────────

export function openMenu(e, items) {
  e.preventDefault();
  e.stopPropagation();
  const x = e.clientX ?? e.currentTarget.getBoundingClientRect().left;
  const y = e.clientY ?? e.currentTarget.getBoundingClientRect().bottom;
  setState({ ui: { contextMenu: { x, y, items: items.filter(Boolean) } } });
}

export function closeMenu() {
  if (state.ui.contextMenu) setState({ ui: { contextMenu: null } });
}

export function ContextMenu() {
  const menu = useStore((s) => s.ui.contextMenu);
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useEffect(() => {
    if (!menu) return;
    const el = ref.current;
    const r = el.getBoundingClientRect();
    let x = menu.x;
    let y = menu.y;
    if (x + r.width > window.innerWidth - 8) x = window.innerWidth - r.width - 8;
    if (y + r.height > window.innerHeight - 8) y = Math.max(8, menu.y - r.height);
    setPos({ x, y, menu });
    const close = (ev) => {
      if (!el.contains(ev.target)) closeMenu();
    };
    const esc = (ev) => ev.key === 'Escape' && closeMenu();
    setTimeout(() => {
      window.addEventListener('mousedown', close);
      window.addEventListener('blur', closeMenu);
      window.addEventListener('keydown', esc);
    });
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('blur', closeMenu);
      window.removeEventListener('keydown', esc);
    };
  }, [menu]);
  if (!menu) return null;
  const placed = pos && pos.menu === menu;
  return html`<${Glass}
    class="context-menu strong"
    radius=${16}
    bezel=${12}
    scale=${24}
    elRef=${ref}
    style=${{ left: (placed ? pos.x : menu.x) + 'px', top: (placed ? pos.y : menu.y) + 'px', visibility: placed ? 'visible' : 'hidden' }}
    onContextMenu=${(e) => e.preventDefault()}
  >
    ${menu.items.map((it, i) => {
      if (it === '-' || it.separator) return html`<div class="menu-separator" key=${i}></div>`;
      if (it.header) return html`<div class="menu-header" key=${i}>${it.header}</div>`;
      return html`<button
        key=${i}
        class=${`menu-item ${it.destructive ? 'destructive' : ''}`}
        disabled=${it.disabled}
        onClick=${() => {
          closeMenu();
          it.action && it.action();
        }}
      >
        ${it.icon ? html`<${Icon} name=${it.icon} size=${15} />` : html`<span style="width:15px"></span>`}
        <span class="label">${it.label}</span>
        ${it.checked && html`<${Icon} name="check" size=${13} />`}
      </button>`;
    })}
  </${Glass}>`;
}

export function Toast() {
  const t = useStore((s) => s.ui.toast);
  if (!t) return null;
  return html`<${Glass} class="toast strong" key=${t.id}>
    <${Icon} name=${t.icon || 'check'} size=${15} style="color:var(--accent)" />${t.message}
  </${Glass}>`;
}

export function Modal({ children, onClose, class: cls = '' }) {
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return html`<div class="modal-scrim" onMouseDown=${(e) => e.target === e.currentTarget && onClose && onClose()}>
    <${Glass} class=${'modal strong ' + cls} radius=${28} bezel=${18}>${children}</${Glass}>
  </div>`;
}

export function formatTime(seconds) {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds % 60);
  const m = Math.floor((seconds / 60) % 60);
  const h = Math.floor(seconds / 3600);
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** Horizontal/scrub slider used by the player bar and full-screen player. */
export function Slider({ value, max = 1, onScrub, onCommit, disabled, loading, formatHover, class: cls = '' }) {
  const ref = useRef(null);
  const [drag, setDrag] = useState(null);
  const [hover, setHover] = useState(null);
  const frac = max > 0 ? Math.min(1, Math.max(0, (drag ?? value) / max)) : 0;
  const posToValue = (clientX) => {
    const r = ref.current.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * max;
  };
  const onDown = (e) => {
    if (disabled) return;
    e.preventDefault();
    const v = posToValue(e.clientX);
    setDrag(v);
    onScrub && onScrub(v);
    const move = (ev) => {
      const nv = posToValue(ev.clientX);
      setDrag(nv);
      onScrub && onScrub(nv);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const nv = posToValue(ev.clientX);
      setDrag(null);
      onCommit && onCommit(nv);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return html`<div
    ref=${ref}
    class=${`slider ${drag != null ? 'dragging' : ''} ${disabled ? 'disabled' : ''} ${loading ? 'loading' : ''} ${cls}`}
    onPointerDown=${onDown}
    onPointerMove=${(e) => formatHover && !disabled && setHover({ x: e.offsetX, v: posToValue(e.clientX) })}
    onPointerLeave=${() => setHover(null)}
  >
    <div class="track"></div>
    <div class="fill" style=${{ width: frac * 100 + '%' }}></div>
    <div class="thumb" style=${{ left: frac * 100 + '%' }}></div>
    ${hover && formatHover && drag == null && html`<${Glass} class="hover-time strong" radius=${8} bezel=${6} scale=${10} style=${{ left: hover.x + 'px' }}>${formatHover(hover.v)}</${Glass}>`}
  </div>`;
}
