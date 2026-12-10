// Liquid Glass for Chromium.
//
// Lightweight refraction adapted from @real-human/liquid-glass (MIT,
// https://www.npmjs.com/package/@real-human/liquid-glass). Instead of computing a
// displacement map pixel by pixel, the map is a tiny SVG: two edge gradients (red
// for x, green for y) with a blurred, neutral rounded rectangle on top. Only the
// rim of the shape bends the backdrop, and the browser rasterises the map for us,
// so a resize costs a string build rather than a canvas loop.
//
// The map feeds an SVG filter (blur, displacement, saturation) that each glass
// surface references from `backdrop-filter`. Tint, hairline and shadow live in
// CSS (`.glass` in styles/app.css) and are kept deliberately flat.
import { useEffect, useRef } from './lib.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
let root = null;
const filters = new Map();
let enabled = true;

export function setGlassEnabled(value) {
  enabled = !!value;
  document.documentElement.classList.toggle('reduce-transparency', !enabled);
}

const supportsRefraction = (() => {
  try {
    return CSS.supports('backdrop-filter', 'url(#a)') || CSS.supports('-webkit-backdrop-filter', 'url(#a)');
  } catch {
    return false;
  }
})();

function ensureRoot() {
  if (root) return root;
  root = document.createElementNS(SVG_NS, 'svg');
  root.setAttribute('width', '0');
  root.setAttribute('height', '0');
  root.setAttribute('aria-hidden', 'true');
  root.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  root.appendChild(document.createElementNS(SVG_NS, 'defs'));
  document.body.appendChild(root);
  return root;
}

/**
 * Displacement map as an SVG data URL. Mid-grey (128) means "no shift"; the red and
 * green edge gradients push pixels near the rim, and the blurred grey rounded rect
 * (inset by `depth`) keeps the middle of the surface undistorted.
 */
function displacementMap(w, h, r, depth) {
  const fy = Math.min(45, (r / h) * 15);
  const fx = Math.min(45, (r / w) * 15);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs>
<linearGradient id="y" x1="0" x2="0" y1="${Math.ceil(fy)}%" y2="${Math.floor(100 - fy)}%"><stop offset="0%" stop-color="#0F0"/><stop offset="100%" stop-color="#000"/></linearGradient>
<linearGradient id="x" x1="${Math.ceil(fx)}%" x2="${Math.floor(100 - fx)}%" y1="0" y2="0"><stop offset="0%" stop-color="#F00"/><stop offset="100%" stop-color="#000"/></linearGradient>
</defs>
<rect width="${w}" height="${h}" fill="#808080"/>
<g filter="blur(2px)">
<rect width="${w}" height="${h}" fill="#000080"/>
<rect width="${w}" height="${h}" fill="url(#y)" style="mix-blend-mode:screen"/>
<rect width="${w}" height="${h}" fill="url(#x)" style="mix-blend-mode:screen"/>
<rect x="${depth}" y="${depth}" width="${Math.max(0, w - 2 * depth)}" height="${Math.max(0, h - 2 * depth)}" rx="${r}" ry="${r}" fill="#808080" filter="blur(${depth}px)"/>
</g>
</svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function filterFor(w, h, radius, { depth, strength, blur, saturate }) {
  const r = Math.min(radius === 'capsule' ? h / 2 : radius, h / 2, w / 2);
  const key = `${w}x${h}r${r.toFixed(1)}d${depth}s${strength}b${blur}sat${saturate}`;
  if (filters.has(key)) return filters.get(key);
  const id = `lg-${filters.size}-${Math.random().toString(36).slice(2, 7)}`;
  const defs = ensureRoot().firstChild;
  const f = document.createElementNS(SVG_NS, 'filter');
  f.setAttribute('id', id);
  f.setAttribute('x', '0');
  f.setAttribute('y', '0');
  f.setAttribute('width', String(w));
  f.setAttribute('height', String(h));
  f.setAttribute('filterUnits', 'userSpaceOnUse');
  f.setAttribute('primitiveUnits', 'userSpaceOnUse');
  f.setAttribute('color-interpolation-filters', 'sRGB');
  f.innerHTML = `
    <feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" edgeMode="duplicate" result="blurred"/>
    <feImage href="${displacementMap(w, h, r, depth)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>
    <feDisplacementMap in="blurred" in2="map" scale="${strength}" xChannelSelector="R" yChannelSelector="G" result="refracted"/>
    <feColorMatrix in="refracted" type="saturate" values="${saturate}"/>`;
  defs.appendChild(f);
  filters.set(key, id);
  // Keep the cache bounded
  if (filters.size > 80) {
    const [oldKey, oldId] = filters.entries().next().value;
    filters.delete(oldKey);
    document.getElementById(oldId)?.remove();
  }
  return id;
}

/**
 * Attach refractive liquid glass to an element.
 * `bezel` is how far in from the edge the bend reaches (px); `scale` is the strength.
 * @param {{radius?: number|'capsule', bezel?: number, scale?: number, blur?: number, saturate?: number}} opts
 */
export function useLiquidGlass(opts = {}) {
  const ref = useRef(null);
  const current = useRef('');
  const { radius = 'capsule', bezel = 12, scale = 30, blur = 5, saturate = 1.5 } = opts;
  // Gentler than the old lens: the SVG map is softer, so keep the bend subtle.
  const depth = Math.max(4, Math.round(bezel * 0.7));
  const strength = Math.round(scale * 0.6);
  useEffect(() => {
    const el = ref.current;
    if (!el || !supportsRefraction) return;
    let frame = 0;
    let lastKey = '';
    const apply = () => {
      frame = 0;
      if (!enabled) {
        current.current = '';
        el.style.removeProperty('--lg-filter');
        delete el.dataset.lg;
        lastKey = '';
        return;
      }
      const w = Math.round(el.offsetWidth);
      const h = Math.round(el.offsetHeight);
      if (w < 4 || h < 4) return;
      const key = `${w}x${h}`;
      if (key === lastKey) return;
      lastKey = key;
      const id = filterFor(w, h, radius, { depth, strength, blur, saturate });
      // Exposed as a CSS variable plus a data attribute (see `.glass[data-lg]`), so
      // styles decide when it's on.
      current.current = `url(#${id})`;
      el.style.setProperty('--lg-filter', current.current);
      el.dataset.lg = '';
    };
    const ro = new ResizeObserver(() => {
      if (!frame) frame = requestAnimationFrame(apply);
    });
    ro.observe(el);
    apply();
    const onToggle = () => {
      lastKey = '';
      apply();
    };
    window.addEventListener('kaset:glass-toggle', onToggle);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('kaset:glass-toggle', onToggle);
    };
  }, [radius, depth, strength, blur, saturate]);
  // Preact rewrites `class` and string `style` when they change on re-render, which
  // would drop the filter. Put it back after every render (cheap no-op otherwise).
  useEffect(() => {
    const el = ref.current;
    if (!el || !current.current) return;
    if (el.style.getPropertyValue('--lg-filter') !== current.current) el.style.setProperty('--lg-filter', current.current);
    if (!('lg' in el.dataset)) el.dataset.lg = '';
  });
  return ref;
}

export { supportsRefraction };
