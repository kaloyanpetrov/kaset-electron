// Liquid Glass for Chromium.
//
// Recreates macOS 26 `.glassEffect()` (used by Kaset through `compatGlass`) with a
// real refraction pass: for every glass surface we render a displacement map that
// bends the backdrop along the shape's bezel (like a convex lens edge), then blur +
// saturate it via an SVG filter referenced from `backdrop-filter`. The specular rim,
// tint and shadow are layered on in CSS (see styles/glass.css).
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

/** Signed distance from point to a rounded rectangle centred in (w,h). Negative inside. */
function roundedRectSD(x, y, w, h, r) {
  const qx = Math.abs(x - w / 2) - (w / 2 - r);
  const qy = Math.abs(y - h / 2) - (h / 2 - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function buildMap(w, h, r, bezel) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const cx = w / 2;
  const cy = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const sd = roundedRectSD(px, py, w, h, r);
      const dist = -sd;
      let dx = 0;
      let dy = 0;
      if (dist > 0 && dist < bezel) {
        // Normal via central differences of the SDF
        const nx = roundedRectSD(px + 1, py, w, h, r) - roundedRectSD(px - 1, py, w, h, r);
        const ny = roundedRectSD(px, py + 1, w, h, r) - roundedRectSD(px, py - 1, w, h, r);
        const len = Math.hypot(nx, ny) || 1;
        // Convex "squircle" lens profile: strongest bend right at the rim.
        const t = 1 - dist / bezel;
        const m = t * t * (3 - 2 * t);
        dx = (-nx / len) * m;
        dy = (-ny / len) * m;
      } else if (dist >= bezel) {
        // Very slight magnification towards the centre for the liquid look.
        dx = ((cx - px) / w) * 0.06;
        dy = ((cy - py) / h) * 0.06;
      }
      const i = (y * w + x) * 4;
      d[i] = Math.round(128 + dx * 127);
      d[i + 1] = Math.round(128 + dy * 127);
      d[i + 2] = 128;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function filterFor(w, h, radius, { bezel, scale, blur, saturate }) {
  const r = Math.min(radius === 'capsule' ? h / 2 : radius, h / 2, w / 2);
  const key = `${w}x${h}r${r.toFixed(1)}b${bezel}s${scale}bl${blur}sat${saturate}`;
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
    <feImage href="${buildMap(w, h, r, bezel)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>
    <feDisplacementMap in="blurred" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="refracted"/>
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
 * @param {{radius?: number|'capsule', bezel?: number, scale?: number, blur?: number, saturate?: number}} opts
 */
export function useLiquidGlass(opts = {}) {
  const ref = useRef(null);
  const { radius = 'capsule', bezel = 14, scale = 38, blur = 6, saturate = 1.7 } = opts;
  useEffect(() => {
    const el = ref.current;
    if (!el || !supportsRefraction) return;
    let frame = 0;
    let lastKey = '';
    const apply = () => {
      frame = 0;
      if (!enabled) {
        el.style.backdropFilter = '';
        lastKey = '';
        return;
      }
      const w = Math.round(el.offsetWidth);
      const h = Math.round(el.offsetHeight);
      if (w < 4 || h < 4) return;
      const key = `${w}x${h}`;
      if (key === lastKey) return;
      lastKey = key;
      const id = filterFor(w, h, radius, { bezel, scale, blur, saturate });
      el.style.backdropFilter = `url(#${id})`;
      el.classList.add('lg-refract');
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
  }, [radius, bezel, scale, blur, saturate]);
  return ref;
}

export { supportsRefraction };
