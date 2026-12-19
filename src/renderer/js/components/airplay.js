// AirPlay speaker picker, in place of macOS's AVRoutePickerView.
import { html, useState, useEffect, useLayoutEffect, useRef } from '../lib.js';
import { Icon } from '../icons.js';
import { Glass, Spinner } from './common.js';
import { useStore, setState, state } from '../store.js';
import { airplay } from '../api.js';

export function openAirPlayMenu(e) {
  const r = e.currentTarget.getBoundingClientRect();
  if (state.ui.airplayMenu) return closeMenu();
  setState({ ui: { airplayMenu: { right: r.right, top: r.top } } });
  airplay.scan();
}

const closeMenu = () => setState({ ui: { airplayMenu: null } });

export function AirPlayButton({ size = 16 }) {
  const { status, device } = useStore((s) => ({ status: s.airplay.status, device: s.airplay.device }));
  const on = status === 'on';
  const label = on ? `AirPlay: ${device.name}` : status === 'connecting' ? `Connecting to ${device.name}…` : 'AirPlay';
  // The menu closes on mousedown elsewhere; keep that from fighting this button's own toggle.
  return html`<button class=${`icon-button ${on ? 'selected accent' : ''} ${status === 'connecting' ? 'airplay-connecting' : ''}`} title=${label} aria-label=${label} data-airplay-button onClick=${openAirPlayMenu}>
    <${Icon} name="airplay" size=${size} />
  </button>`;
}

export function AirPlayMenu() {
  const menu = useStore((s) => s.ui.airplayMenu);
  const a = useStore((s) => s.airplay);
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!menu) return setPos(null);
    const { offsetWidth: w, offsetHeight: h } = ref.current;
    setPos({ left: Math.max(8, Math.min(menu.right - w, window.innerWidth - w - 8)), top: Math.max(8, menu.top - h - 8) });
  }, [menu, a]);
  useEffect(() => {
    if (!menu) return;
    const down = (e) => !ref.current?.contains(e.target) && !e.target.closest?.('[data-airplay-button]') && closeMenu();
    const esc = (e) => e.key === 'Escape' && closeMenu();
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', esc);
    return () => (window.removeEventListener('mousedown', down), window.removeEventListener('keydown', esc));
  }, [menu]);
  if (!menu) return null;

  const row = ({ key, icon, name, note, checked, busy, disabled, onClick }) => html`<button key=${key} class="menu-item" disabled=${disabled} title=${note || ''} onClick=${onClick}>
    <${Icon} name=${icon} size=${15} />
    <span class="label">${name}</span>
    ${busy ? html`<${Spinner} />` : checked && html`<${Icon} name="check" size=${13} />`}
  </button>`;

  return html`<${Glass} class="context-menu airplay-menu strong" radius=${16} bezel=${12} scale=${24} elRef=${ref}
    style=${{ left: (pos?.left ?? 0) + 'px', top: (pos?.top ?? 0) + 'px', visibility: pos ? 'visible' : 'hidden' }}>
    <div class="menu-header">Play on${a.scanning && html`<${Spinner} />`}</div>
    ${row({ key: 'pc', icon: 'macwindow', name: 'This PC', checked: a.status === 'off', onClick: () => a.status !== 'off' && airplay.disconnect() })}
    ${a.devices.map((d) => {
      const current = a.device?.id === d.id;
      return row({
        key: d.id,
        icon: d.kind === 'homepod' ? 'homepod' : d.kind === 'tv' ? 'macwindow' : 'speaker2',
        name: d.name,
        note: d.needsPairing ? 'This device asks for a pairing code, which Kaset doesn’t support' : '',
        disabled: d.needsPairing,
        checked: current && a.status === 'on',
        busy: current && a.status === 'connecting',
        onClick: () => !current && airplay.connect(d.id),
      });
    })}
    ${!a.devices.length && html`<p class="airplay-note">${a.scanning ? 'Looking for speakers…' : 'No AirPlay speakers found. They need to be on the same network as this PC.'}</p>`}
    ${a.error && html`<p class="airplay-note error">${a.error}</p>`}
    ${a.status === 'on' && !a.error && html`<p class="airplay-note">The sound is about 2 seconds behind, so pausing and skipping take a moment.</p>`}
  </${Glass}>`;
}
