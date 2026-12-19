// SF Symbols stand-ins used by Kaset, drawn as inline SVG (24×24 grid).
import { html } from './lib.js';

const F = 'fill="currentColor" stroke="none"';

const P = {
  house: '<path d="M15 21v-7a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v7"/><path d="M3 10a2 2 0 0 1 .71-1.53l7-6a2 2 0 0 1 2.58 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  globe: '<circle cx="12" cy="12" r="9.5"/><path d="M12 2.5a14 14 0 0 0 0 19 14 14 0 0 0 0-19"/><path d="M2.5 12h19"/>',
  magnifyingglass: '<circle cx="10.5" cy="10.5" r="7"/><path d="m20.5 20.5-5-5"/>',
  chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="m19 8-5.2 5.4-3.8-3.8-3.5 3.6"/><path d="M15 8h4v4"/>',
  masks: '<path d="M3.5 4.5h10v5.5a5 5 0 0 1-10 0z"/><path d="M13.5 9h7v5a5 5 0 0 1-8.8 3.2"/><path d="M6.5 8.3h.01M10.5 8.3h.01"/><path d="M7 12.2a2.4 2.4 0 0 0 3 0"/><path d="M15.5 12.3h.01M18.5 12.3h.01"/><path d="M15.6 16.2a2.4 2.4 0 0 1 3 0"/>',
  sparkles: '<path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0l1.58 6.14a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96l-6.14 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z" ' + F + '/><path d="M20 3v4M22 5h-4"/>',
  mic: '<rect x="8.5" y="2" width="7" height="12.5" rx="3.5" ' + F + '/><path d="M18.5 10.5v.5a6.5 6.5 0 0 1-13 0v-.5"/><path d="M12 17.5V22"/>',
  heartFill: '<path ' + F + ' d="M12 21.2s-7.6-4.6-9.7-9.3C.8 8.4 2.9 4.4 6.6 4c2.1-.2 3.9.9 5.4 2.8C13.5 4.9 15.3 3.8 17.4 4c3.7.4 5.8 4.4 4.3 7.9-2.1 4.7-9.7 9.3-9.7 9.3z"/>',
  heart: '<path d="M12 20.5s-7.2-4.4-9.2-8.8C1.4 8.4 3.3 4.7 6.8 4.4c2-.2 3.7.9 5.2 2.7 1.5-1.8 3.2-2.9 5.2-2.7 3.5.3 5.4 4 4 7.3-2 4.4-9.2 8.8-9.2 8.8z"/>',
  library: '<rect x="3.5" y="8" width="17" height="13" rx="2.6" ' + F + '/><path d="M6 5.2h12M8.5 2.6h7"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3.5 2"/>',
  playlist: '<path d="M3 6h11M3 11h11M3 16h6"/><path d="M17.5 17.5V5.5l4-1"/><circle cx="15.5" cy="17.5" r="2.2"/>',
  sidebar: '<rect x="2.5" y="4" width="19" height="16" rx="3.5"/><path d="M9 4v16"/><path d="M5.2 8h1.6M5.2 11h1.6"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronUp: '<path d="m18 15-6-6-6 6"/>',
  chevronUpDown: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path ' + F + ' d="M6.5 4.3v15.4a1 1 0 0 0 1.52.85l12.6-7.7a1 1 0 0 0 0-1.7L8.02 3.45A1 1 0 0 0 6.5 4.3z"/>',
  pause: '<rect x="5.5" y="3.5" width="4.6" height="17" rx="1.3" ' + F + '/><rect x="13.9" y="3.5" width="4.6" height="17" rx="1.3" ' + F + '/>',
  backward: '<path ' + F + ' d="M11.4 5.9v12.2a.85.85 0 0 1-1.34.7L1.9 12.7a.85.85 0 0 1 0-1.4l8.16-6.1a.85.85 0 0 1 1.34.7zM22.4 5.9v12.2a.85.85 0 0 1-1.34.7l-8.16-6.1a.85.85 0 0 1 0-1.4l8.16-6.1a.85.85 0 0 1 1.34.7z"/>',
  forward: '<path ' + F + ' d="M1.6 5.9v12.2a.85.85 0 0 0 1.34.7l8.16-6.1a.85.85 0 0 0 0-1.4L2.94 5.2a.85.85 0 0 0-1.34.7zM12.6 5.9v12.2a.85.85 0 0 0 1.34.7l8.16-6.1a.85.85 0 0 0 0-1.4l-8.16-6.1a.85.85 0 0 0-1.34.7z"/>',
  shuffle: '<path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/><path d="M2 18h2a4 4 0 0 0 3.3-1.7l5.4-8.6A4 4 0 0 1 16 6h6"/><path d="M2 6h2a4 4 0 0 1 3.6 2.2"/><path d="M22 18h-6a4 4 0 0 1-3.3-1.8l-.4-.45"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  repeat1: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1.3v4.5"/>',
  speaker0: '<path ' + F + ' d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/>',
  speaker1: '<path ' + F + ' d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M15 9a5 5 0 0 1 0 6"/>',
  speaker2: '<path ' + F + ' d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M15 9a5 5 0 0 1 0 6"/><path d="M18.4 18.4a9 9 0 0 0 0-12.8"/>',
  speakerMute: '<path ' + F + ' d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="m22 9-6 6M16 9l6 6"/>',
  quote: '<path d="M21 14.5a2 2 0 0 1-2 2H8l-4.5 4v-15a2 2 0 0 1 2-2H19a2 2 0 0 1 2 2z"/><path d="M8.2 8h2.4v2.3c0 1-.6 1.8-1.7 2.2M13.4 8h2.4v2.3c0 1-.6 1.8-1.7 2.2"/>',
  quoteFill: '<path ' + F + ' d="M21 14.5a2 2 0 0 1-2 2H8l-4.5 4v-15a2 2 0 0 1 2-2H19a2 2 0 0 1 2 2z"/><path stroke="var(--glyph-knockout)" d="M8.2 8h2.4v2.3c0 1-.6 1.8-1.7 2.2M13.4 8h2.4v2.3c0 1-.6 1.8-1.7 2.2"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4.2" cy="6" r="1.3" ' + F + '/><circle cx="4.2" cy="12" r="1.3" ' + F + '/><circle cx="4.2" cy="18" r="1.3" ' + F + '/>',
  airplay: '<path d="M7.1 16.9a7 7 0 1 1 9.8 0"/><path d="M4.4 19.6a10.8 10.8 0 1 1 15.2 0"/><path d="m12 13.5 5 7.5H7z" ' + F + '/>',
  homepod: '<rect x="4.5" y="3.5" width="15" height="17" rx="6.5"/><path d="M8.5 6.6c2.2.9 4.8.9 7 0"/>',
  pipEnter: '<rect x="2" y="4" width="20" height="16" rx="3"/><rect x="12" y="11.5" width="7" height="5.5" rx="1.2" ' + F + '/><path d="M6 8l4 4M6 8v3M6 8h3"/>',
  pipExit: '<rect x="2" y="4" width="20" height="16" rx="3"/><rect x="12" y="11.5" width="7" height="5.5" rx="1.2" ' + F + '/><path d="M10 12 6 8M10 12V9M10 12H7"/>',
  miniPlayer: '<rect x="2.5" y="4" width="19" height="16" rx="3.2"/><rect x="12" y="11.5" width="6.5" height="5.5" rx="1.2" ' + F + '/>',
  macwindow: '<rect x="2.5" y="4" width="19" height="16" rx="3.2"/><path d="M2.5 9h19"/>',
  thumbsUp: '<path d="M7 10v12"/><path d="M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8a2 2 0 0 1-1.9 1.4H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9z"/>',
  thumbsUpFill: '<path ' + F + ' d="M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8a2 2 0 0 1-1.9 1.4H8V10.2a2 2 0 0 0 .6-.3L12 2a3.1 3.1 0 0 1 3 3.9zM2 12a2 2 0 0 1 2-2h2v12H4a2 2 0 0 1-2-2z"/>',
  thumbsDown: '<path d="M17 14V2"/><path d="M9 18.1 10 14H4.2a2 2 0 0 1-1.9-2.6l2.3-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9z"/>',
  thumbsDownFill: '<path ' + F + ' d="M9 18.1 10 14H4.2a2 2 0 0 1-1.9-2.6l2.3-8A2 2 0 0 1 6.5 2H16v11.8a2 2 0 0 0-.6.3L12 22a3.1 3.1 0 0 1-3-3.9zM22 12a2 2 0 0 1-2 2h-2V2h2a2 2 0 0 1 2 2z"/>',
  ellipsis: '<circle cx="5" cy="12" r="1.7" ' + F + '/><circle cx="12" cy="12" r="1.7" ' + F + '/><circle cx="19" cy="12" r="1.7" ' + F + '/>',
  xmark: '<path d="M18 6 6 18M6 6l12 12"/>',
  xmarkCircle: '<circle cx="12" cy="12" r="10" ' + F + '/><path stroke="var(--glyph-knockout)" d="m15.5 8.5-7 7M8.5 8.5l7 7"/>',
  arrowUpLeft: '<path d="M7 17V7h10"/><path d="M17 17 7 7"/>',
  youtube: '<path ' + F + ' fill-rule="evenodd" d="M6.5 5h11a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-11a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4zM10 9.2v5.6l4.8-2.8z"/>',
  musicNoteFill: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3" ' + F + '/><circle cx="18" cy="16" r="3" ' + F + '/>',
  musicNote: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14"/>',
  playNext: '<path d="M16 12H3M16 18H3M10 6H3"/><path d="M21 18V8a2 2 0 0 0-2-2h-5"/><path d="m16 8-2-2 2-2"/>',
  addQueue: '<path d="M16 12H3M16 6H3M10 18H3"/><path d="M21 6v10a2 2 0 0 1-2 2h-5"/><path d="m16 16-2 2 2 2"/>',
  share: '<path d="M12 2.5v12.5"/><path d="m16 6.5-4-4-4 4"/><path d="M5 11.5v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6M14 11v6"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  collapse: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  power: '<path d="M12 3v9"/><path d="M6.6 6.6a7.6 7.6 0 1 0 10.8 0"/>',
  signOut: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  pin: '<path d="M12 17v5M9 10.76V6h6v4.76a2 2 0 0 0 1.11 1.79l1.78.9A2 2 0 0 1 19 15.24V16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-.76a2 2 0 0 1 1.11-1.79l1.78-.9A2 2 0 0 0 9 10.76z"/><path d="M8 2h8"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  personCircle: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3.2"/><path d="M6.2 18.6a7 7 0 0 1 11.6 0"/>',
  disc: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="2.2"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  warning: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  wifiOff: '<path d="M12 20h.01M8.5 16.43a5 5 0 0 1 7 0M2 8.82a15 15 0 0 1 4.17-2.65M10.66 5c4.01-.36 8.14.9 11.34 3.76M16.85 11.25a10 10 0 0 1 2.22 1.68M5 13a10 10 0 0 1 5.24-2.76M2 2l20 20"/>',
  externalLink: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  minus: '<path d="M5 12h14"/>',
  dislikeSkip: '<path d="M17 14V2"/>',
  // Windows caption glyphs (Segoe Fluent style, 1px strokes)
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  winMin: '<path d="M7.5 12h9"/>',
  winMax: '<rect x="7.5" y="7.5" width="9" height="9" rx="2"/>',
  winRestore: '<rect x="7" y="9" width="8" height="8" rx="1.8"/><path d="M9.5 7h5.7A1.8 1.8 0 0 1 17 8.8v5.7"/>',
  winClose: '<path d="m8 8 8 8M16 8l-8 8"/>',
};

export function Icon({ name, size = 16, weight = 1.8, class: cls = '', style = '' }) {
  const body = P[name] || P.musicNote;
  const sw = name.startsWith('win') ? 1 : weight;
  return html`<svg
    class=${'icon ' + cls}
    width=${size}
    height=${size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width=${sw}
    stroke-linecap="round"
    stroke-linejoin="round"
    style=${style}
    aria-hidden="true"
    dangerouslySetInnerHTML=${{ __html: body }}
  ></svg>`;
}

/** Kaset's CassetteIcon placeholder artwork glyph. */
export function CassetteIcon({ size = 18 }) {
  const s = size;
  return html`<svg width=${s} height=${s} viewBox="0 0 100 100" aria-hidden="true" class="cassette-icon">
    <rect x="0" y="17.5" width="100" height="65" rx="12" fill="currentColor" />
    <rect x="7.5" y="27.5" width="85" height="35" rx="6" fill="var(--glyph-knockout)" opacity="0.3" />
    <circle cx="28" cy="45" r="11" fill="var(--glyph-knockout)" opacity="0.5" />
    <circle cx="28" cy="45" r="5" fill="currentColor" />
    <circle cx="72" cy="45" r="11" fill="var(--glyph-knockout)" opacity="0.5" />
    <circle cx="72" cy="45" r="5" fill="currentColor" />
    <rect x="25" y="65" width="50" height="10" rx="3" fill="var(--glyph-knockout)" opacity="0.2" />
  </svg>`;
}

export const iconNames = Object.keys(P);
