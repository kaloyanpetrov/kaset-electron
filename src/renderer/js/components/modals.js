// Sheets: Settings, Create Playlist, Add to Playlist, cookie sign-in fallback.
import { html, useState, useEffect } from '../lib.js';
import { Icon } from '../icons.js';
import { Modal, Spinner, Img } from './common.js';
import { useStore, setState, toast } from '../store.js';
import { api, call, setSetting, report, pinToSidebar } from '../api.js';
import { setGlassEnabled } from '../glass.js';

export function Modals() {
  const modal = useStore((s) => s.ui.modal);
  if (!modal) return null;
  const close = () => setState({ ui: { modal: null } });
  switch (modal.type) {
    case 'settings':
      return html`<${SettingsSheet} onClose=${close} />`;
    case 'createPlaylist':
      return html`<${CreatePlaylistSheet} onClose=${close} song=${modal.song} />`;
    case 'addToPlaylist':
      return html`<${AddToPlaylistSheet} onClose=${close} song=${modal.song} />`;
    case 'signIn':
      return html`<${SignInSheet} onClose=${close} />`;
    case 'update':
      return html`<${UpdateSheet} onClose=${close} />`;
    case 'cookieLogin':
      return html`<${CookieLoginSheet} onClose=${close} />`;
    default:
      return null;
  }
}

function Toggle({ on, onChange }) {
  return html`<button class=${`toggle ${on ? 'on' : ''}`} role="switch" aria-checked=${on} onClick=${() => onChange(!on)}></button>`;
}

function SettingsSheet({ onClose }) {
  const s = useStore((st) => st.settings);
  const [version, setVersion] = useState('');
  useEffect(() => {
    call('app.version').then(setVersion);
  }, []);
  return html`<${Modal} onClose=${onClose}>
    <h2>Settings</h2>
    <p>Kaset for Windows ${version}</p>
    <div class="settings-group">
      <div class="settings-row">
        <div>Appearance</div>
        <div class="segmented">
          ${['system', 'light', 'dark'].map((a) => html`<button class=${s.appearance === a ? 'on' : ''} onClick=${() => setSetting('appearance', a)}>${a[0].toUpperCase() + a.slice(1)}</button>`)}
        </div>
      </div>
      <div class="settings-row">
        <div>Reduce transparency<div class="desc">Replace Liquid Glass with solid surfaces.</div></div>
        <${Toggle}
          on=${!!s.reduceTransparency}
          onChange=${(v) => {
            setSetting('reduceTransparency', v);
            setGlassEnabled(!v);
            window.dispatchEvent(new Event('kaset:glass-toggle'));
          }}
        />
      </div>
    </div>
    <div class="settings-group">
      <div class="settings-row">
        <div>Keep playing when the window is closed<div class="desc">Kaset stays in the system tray. To quit, right-click the tray icon or open your profile menu.</div></div>
        <${Toggle} on=${!!s.closeToTray} onChange=${(v) => setSetting('closeToTray', v)} />
      </div>
      <div class="settings-row">
        <div>Track notifications<div class="desc">Show a notification when a new song starts while Kaset is in the background.</div></div>
        <${Toggle} on=${!!s.showNotifications} onChange=${(v) => setSetting('showNotifications', v)} />
      </div>
      <div class="settings-row">
        <div>Content language</div>
        <select class="field" style="width:150px" value=${s.contentLanguage || 'en'} onChange=${(e) => setSetting('contentLanguage', e.currentTarget.value)}>
          ${[
            ['en', 'English'],
            ['de', 'Deutsch'],
            ['es', 'Español'],
            ['fr', 'Français'],
            ['it', 'Italiano'],
            ['bg', 'Български'],
            ['nl', 'Nederlands'],
            ['pl', 'Polski'],
            ['pt', 'Português'],
            ['ru', 'Русский'],
            ['sv', 'Svenska'],
            ['tr', 'Türkçe'],
            ['uk', 'Українська'],
            ['ja', '日本語'],
            ['ko', '한국어'],
            ['zh-CN', '中文 (简体)'],
            ['zh-TW', '中文 (繁體)'],
            ['ar', 'العربية'],
            ['id', 'Bahasa Indonesia'],
          ].map(([v, l]) => html`<option value=${v}>${l}</option>`)}
        </select>
      </div>
    </div>
    <${UpdateRow} />
    <p style="font-size:11px">Keyboard: Space play/pause · Ctrl+→/← next/previous · Ctrl+↑/↓ volume · Ctrl+S shuffle · Ctrl+R repeat · Ctrl+F search · Ctrl+1/2/3 Home/Explore/Library · Ctrl+Shift+M mini player · Esc closes Now Playing</p>
    <div class="row"><button class="button primary" onClick=${onClose}>Done</button></div>
  </${Modal}>`;
}

function UpdateSheet({ onClose }) {
  const u = useStore((st) => st.update);
  const busy = u.status === 'downloading' || u.status === 'installing';
  return html`<${Modal} onClose=${busy ? null : onClose}>
    <h2>Kaset ${u.latest} is available</h2>
    <p>You have ${u.current}. ${u.canInstall ? 'Kaset will download the update, install it in this folder and restart. Your settings and sign-in are kept.' : 'Download it from GitHub.'}</p>
    ${u.notes && html`<div class="update-notes">${plainNotes(u.notes)}</div>`}
    ${u.status === 'downloading' && html`<p>Downloading… ${u.progress || 0}%</p>`}
    ${u.status === 'installing' && html`<p>Installing… Kaset will restart in a moment.</p>`}
    ${u.status === 'error' && html`<p style="color:var(--destructive, #e5484d)">${u.error}</p>`}
    <div class="row">
      <button class="button" disabled=${busy} onClick=${() => call('update.openPage')}>View on GitHub</button>
      <button class="button" disabled=${busy} onClick=${onClose}>Later</button>
      <button class="button primary" disabled=${busy} onClick=${() => call('update.install')}>${u.canInstall ? 'Update and Restart' : 'Download'}</button>
    </div>
  </${Modal}>`;
}

/** Release notes are Markdown; show them as plain text without the markup. */
function plainNotes(md) {
  return String(md)
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ');
}

function UpdateRow() {
  const s = useStore((st) => st.settings);
  const u = useStore((st) => st.update);
  const status =
    u.status === 'checking'
      ? 'Checking…'
      : u.status === 'upToDate'
      ? 'Kaset is up to date.'
      : u.status === 'available'
      ? `Version ${u.latest} is available.`
      : u.status === 'downloading'
      ? `Downloading ${u.latest}… ${u.progress || 0}%`
      : u.status === 'installing'
      ? 'Installing…'
      : u.status === 'error'
      ? u.error
      : 'Checks GitHub for new releases.';
  return html`<div class="settings-group">
    <div class="settings-row">
      <div>Check for updates automatically<div class="desc">${status}</div></div>
      <${Toggle} on=${s.autoCheckUpdates !== false} onChange=${(v) => setSetting('autoCheckUpdates', v)} />
    </div>
    <div class="settings-row">
      <div>Updates</div>
      ${u.status === 'available'
        ? html`<button class="button primary" onClick=${() => setState({ ui: { modal: { type: 'update' } } })}>Update to ${u.latest}</button>`
        : html`<button class="button" disabled=${u.status === 'checking' || u.status === 'downloading' || u.status === 'installing'} onClick=${() => call('update.check')}>Check Now</button>`}
    </div>
  </div>`;
}

function CreatePlaylistSheet({ onClose, song }) {
  const [title, setTitle] = useState('');
  const [privacy, setPrivacy] = useState('PRIVATE');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      const id = await api.createPlaylist(title.trim(), '', privacy, song ? [song.videoId] : []);
      toast('Playlist Created', 'playlist');
      if (id) pinToSidebar({ kind: 'playlist', browseId: 'VL' + id, id: 'VL' + id, title: title.trim(), playlistId: id, thumbnail: song?.thumbnail });
      onClose();
    } catch (e) {
      report(e);
      setBusy(false);
    }
  };
  return html`<${Modal} onClose=${onClose}>
    <h2>New Playlist</h2>
    <p>${song ? `Create a new playlist with “${song.title}”.` : 'Create a new playlist.'}</p>
    <input class="field" placeholder="Title" value=${title} onInput=${(e) => setTitle(e.currentTarget.value)} onKeyDown=${(e) => e.key === 'Enter' && create()} autofocus />
    <div class="settings-row" style="padding:12px 0 0;border:0">
      <div>Privacy</div>
      <div class="segmented">
        ${[
          ['PRIVATE', 'Private'],
          ['UNLISTED', 'Unlisted'],
          ['PUBLIC', 'Public'],
        ].map(([v, l]) => html`<button class=${privacy === v ? 'on' : ''} onClick=${() => setPrivacy(v)}>${l}</button>`)}
      </div>
    </div>
    <div class="row">
      <button class="button" onClick=${onClose}>Cancel</button>
      <button class="button primary" disabled=${busy || !title.trim()} onClick=${create}>${busy ? 'Creating…' : 'Create'}</button>
    </div>
  </${Modal}>`;
}

function AddToPlaylistSheet({ onClose, song }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    api.playlistOptions().then(setList).catch((e) => (report(e), onClose()));
  }, []);
  return html`<${Modal} onClose=${onClose}>
    <h2>Add to Playlist</h2>
    <p>${song.title}</p>
    <button class="menu-item" onClick=${() => setState({ ui: { modal: { type: 'createPlaylist', song } } })}><${Icon} name="plus" size=${15} /><span class="label">New Playlist…</span></button>
    <div class="popover-divider"></div>
    ${!list
      ? html`<div style="display:grid;place-items:center;padding:20px"><${Spinner} /></div>`
      : list.map(
          (p) => html`<button
            class="menu-item"
            style="height:40px"
            onClick=${() =>
              api
                .addToPlaylist(p.playlistId || p.browseId, song.videoId)
                .then(() => (toast(`Added to ${p.title}`, 'check'), onClose()))
                .catch(report)}
          >
            <${Img} src=${p.thumbnail} size=${30} style="width:30px;height:30px;border-radius:4px;object-fit:cover" />
            <span class="label">${p.title}</span>
          </button>`
        )}
    <div class="row"><button class="button" onClick=${onClose}>Cancel</button></div>
  </${Modal}>`;
}

function CookieLoginSheet({ onClose }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const ok = await call('auth.importCookies', value);
      if (ok) {
        toast('Signed In', 'check');
        onClose();
      } else {
        toast("Those cookies don't contain a signed-in session", 'warning');
      }
    } catch (e) {
      report(e);
    }
    setBusy(false);
  };
  return html`<${Modal} onClose=${onClose}>
    <h2>Sign in with browser cookies</h2>
    <p>
      If Google blocks the sign-in window, you can reuse the session from a browser where you're already signed in to
      music.youtube.com: open DevTools (F12) → Network, click any request to music.youtube.com, and copy the value of the
      <b>cookie</b> request header. Paste it below. It's stored only in Kaset's local profile on this PC.
    </p>
    <textarea class="field" placeholder="SID=…; HSID=…; SAPISID=…; __Secure-3PAPISID=…" value=${value} onInput=${(e) => setValue(e.currentTarget.value)}></textarea>
    <div class="row">
      <button class="button" onClick=${onClose}>Cancel</button>
      <button class="button primary" disabled=${busy || !value.includes('=')} onClick=${submit}>${busy ? 'Signing in…' : 'Sign In'}</button>
    </div>
  </${Modal}>`;
}

function SignInSheet({ onClose }) {
  return html`<${Modal} onClose=${onClose}>
    <h2>Sign in to YouTube Music</h2>
    <p>Sign in with your Google account to see your library, liked songs, history and personal recommendations.</p>
    <p>If Google says the browser or app may not be secure, use the second option. It copies your sign-in from Chrome or Edge.</p>
    <div class="row">
      <button class="button" onClick=${onClose}>Cancel</button>
      <button class="button" onClick=${() => setState({ ui: { modal: { type: 'cookieLogin' } } })}>Import from Browser…</button>
      <button class="button primary" onClick=${() => (onClose(), call('auth.login'))}>Sign in with Google</button>
    </div>
  </${Modal}>`;
}
