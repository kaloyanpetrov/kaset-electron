// App-wide observable state (the renderer side of Kaset's @Observable services).
import { useEffect, useState, useRef } from './lib.js';

const listeners = new Set();

export const state = {
  auth: 'initializing',
  account: null,
  settings: {},
  update: { status: 'idle' },
  airplay: { scanning: false, devices: [], device: null, status: 'off', error: null },
  player: {
    currentTrack: null,
    queue: [],
    index: -1,
    isPlaying: false,
    progress: 0,
    duration: 0,
    volume: 1,
    shuffleMode: 'off',
    repeatMode: 'off',
    likeStatus: 'INDIFFERENT',
    isLoading: false,
    isShowingAd: false,
    hasVideo: false,
    showVideo: false,
    isMiniPlayerVisible: false,
    outputDelay: 0,
  },
  nav: {
    section: 'home', // NavigationItem or 'pinned:<id>'
    stacks: {}, // section -> [route]
    reselect: 0,
  },
  ui: {
    sidebarCollapsed: false,
    showLyrics: false,
    showQueue: false,
    showFullScreen: false,
    contextMenu: null,
    airplayMenu: null,
    toast: null,
    modal: null,
    accountPopover: false,
    windowState: { maximized: false, fullscreen: false, focused: true },
    podcastsAvailable: true,
  },
};

export function setState(updater) {
  const patch = typeof updater === 'function' ? updater(state) : updater;
  for (const k of Object.keys(patch || {})) {
    state[k] = typeof patch[k] === 'object' && patch[k] && !Array.isArray(patch[k]) ? { ...state[k], ...patch[k] } : patch[k];
  }
  for (const fn of listeners) fn();
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function shallowEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}

/** Subscribe a component to a slice of state. */
export function useStore(selector) {
  const [, force] = useState(0);
  const sel = useRef(selector);
  sel.current = selector;
  const value = selector(state);
  const last = useRef(value);
  last.current = value;
  useEffect(
    () =>
      subscribe(() => {
        const next = sel.current(state);
        if (!shallowEqual(next, last.current)) {
          last.current = next;
          force((n) => n + 1);
        }
      }),
    []
  );
  return value;
}

// ───────────── navigation ─────────────

export function currentStack() {
  return state.nav.stacks[state.nav.section] || [];
}

export function navigate(route) {
  const section = state.nav.section;
  const stack = [...(state.nav.stacks[section] || []), route];
  setState({ nav: { stacks: { ...state.nav.stacks, [section]: stack } }, ui: { showFullScreen: false } });
  document.querySelector('.content-scroll')?.scrollTo({ top: 0 });
}

export function goBack() {
  const section = state.nav.section;
  const stack = [...(state.nav.stacks[section] || [])];
  if (!stack.length) return;
  stack.pop();
  setState({ nav: { stacks: { ...state.nav.stacks, [section]: stack } } });
}

export function selectSection(section) {
  if (state.nav.section === section) {
    // Re-selecting pops to root (Kaset's popsNavigationStackOnSidebarReselect)
    setState({ nav: { stacks: { ...state.nav.stacks, [section]: [] }, reselect: state.nav.reselect + 1 } });
    return;
  }
  setState({ nav: { section }, ui: { showFullScreen: false } });
}

// ───────────── toasts ─────────────

let toastTimer = null;
export function toast(message, icon = 'check', ms = 2200) {
  clearTimeout(toastTimer);
  setState({ ui: { toast: { message, icon, id: Date.now() } } });
  toastTimer = setTimeout(() => setState({ ui: { toast: null } }), ms);
}
