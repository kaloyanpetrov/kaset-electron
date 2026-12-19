// Title bar, sidebar (Sidebar.swift + KasetSidebarRow + SidebarFooterView) and account popover.
import { html, useState, useEffect } from '../lib.js';
import { Icon } from '../icons.js';
import { Glass, Img, openMenu, CaptionButtons } from './common.js';
import { useStore, setState, selectSection, goBack, currentStack, state, toast } from '../store.js';
import { api, call, unpinFromSidebar, setSetting, report } from '../api.js';

export const NAV = {
  search: { title: 'Search', icon: 'magnifyingglass' },
  home: { title: 'Home', icon: 'house' },
  explore: { title: 'Explore', icon: 'globe' },
  charts: { title: 'Charts', icon: 'chart' },
  moodsAndGenres: { title: 'Moods & Genres', icon: 'masks' },
  newReleases: { title: 'New Releases', icon: 'sparkles' },
  podcasts: { title: 'Podcasts', icon: 'mic' },
  library: { title: 'Library', icon: 'library' },
  likedMusic: { title: 'Liked Music', icon: 'heartFill' },
  history: { title: 'History', icon: 'history' },
};

// ───────────── Title bar ─────────────

export function TitleBar({ title }) {
  const win = useStore((s) => s.ui.windowState);
  const stackLen = useStore((s) => (s.nav.stacks[s.nav.section] || []).length);
  const collapsed = useStore((s) => s.ui.sidebarCollapsed);
  return html`<div class="titlebar" onDblClick=${(e) => e.target === e.currentTarget && window.kaset.window.toggleMaximize()}>
    <div class="sidebar-top-controls">
      <button class="app-badge no-drag" title="Settings (Ctrl+,)" onClick=${() => setState({ ui: { modal: { type: 'settings' } } })}><img src="icon.png" width="28" height="28" alt="" /><span>Kaset</span></button>
      <${Glass}
        as="button"
        class="circle-button sidebar-toggle"
        radius="capsule"
        bezel=${10}
        scale=${22}
        interactive
        title="Toggle Sidebar (Ctrl+Alt+S)"
        onClick=${toggleSidebar}
      ><${Icon} name="sidebar" size=${17} weight=${1.6} /></${Glass}>
    </div>
    <div class="toolbar">
      ${stackLen > 0 &&
      html`<${Glass} as="button" class="circle-button" radius="capsule" bezel=${10} scale=${22} interactive title="Back (Alt+←)" onClick=${goBack}>
        <${Icon} name="chevronLeft" size=${17} weight=${2.2} />
      </${Glass}>`}
      <div class="toolbar-title" key=${title}>${title}</div>
      <div class="toolbar-spacer" onDblClick=${() => window.kaset.window.toggleMaximize()}></div>
      <${CaptionButtons} maximized=${win.maximized} />
    </div>
  </div>`;
}

export function toggleSidebar() {
  const next = !state.ui.sidebarCollapsed;
  setState({ ui: { sidebarCollapsed: next } });
  call('settings.set', 'sidebarCollapsed', next);
}

// ───────────── Sidebar ─────────────

function SidebarRow({ id, title, icon, image, circle, selected, onClick, onContextMenu }) {
  return html`<button
    class=${`sidebar-row ${selected ? 'selected' : ''} ${circle ? 'pinned-art-circle' : ''}`}
    onClick=${onClick}
    onContextMenu=${onContextMenu}
    data-id=${id}
    aria-current=${selected ? 'page' : undefined}
  >
    ${image ? html`<${Img} src=${image} class="pinned-art" size=${20} />` : html`<${Icon} name=${icon} size=${19} weight=${1.8} />`}
    <span class="label">${title}</span>
  </button>`;
}

export function Sidebar() {
  const section = useStore((s) => s.nav.section);
  const auth = useStore((s) => s.auth);
  const pinned = useStore((s) => s.settings.sidebarPinnedItems || []);
  const podcastsAvailable = useStore((s) => s.ui.podcastsAvailable);
  const personal = auth === 'loggedIn';
  const row = (key) => html`<${SidebarRow} key=${key} id=${key} title=${NAV[key].title} icon=${NAV[key].icon} selected=${section === key} onClick=${() => selectSection(key)} />`;

  const createPlaylist = () => setState({ ui: { modal: { type: 'createPlaylist' } } });

  return html`<nav class="sidebar" aria-label="Sidebar">
    <div class="sidebar-list">
      ${row('search')} ${row('home')}
      <div class="sidebar-section-header">Discover</div>
      ${row('explore')} ${row('charts')} ${row('moodsAndGenres')} ${row('newReleases')} ${podcastsAvailable && row('podcasts')}
      ${personal &&
      html`<div class="sidebar-section-header">Collection</div>
        ${row('library')} ${row('likedMusic')} ${row('history')}
        <div class="sidebar-section-header">
          <span>Playlists</span>
          <button title="Create Playlist" onClick=${createPlaylist}><${Icon} name="plus" size=${13} weight=${2.2} /></button>
        </div>
        ${pinned.map(
          (p, i) => html`<${SidebarRow}
            key=${p.id}
            id=${p.id}
            title=${p.title}
            icon=${p.kind === 'artist' ? 'person' : p.kind === 'album' ? 'disc' : 'playlist'}
            image=${p.thumbnail}
            circle=${p.kind === 'artist'}
            selected=${section === 'pinned:' + p.id}
            onClick=${() => selectSection('pinned:' + p.id)}
            onContextMenu=${(e) =>
              openMenu(e, [
                { label: 'Move Up', icon: 'chevronUp', disabled: i === 0, action: () => movePinned(i, i - 1) },
                { label: 'Move Down', icon: 'chevronDown', disabled: i === pinned.length - 1, action: () => movePinned(i, i + 1) },
                { label: 'Move to Top', icon: 'chevronUp', disabled: i === 0, action: () => movePinned(i, 0) },
                { label: 'Move to End', icon: 'chevronDown', disabled: i === pinned.length - 1, action: () => movePinned(i, pinned.length - 1) },
                '-',
                {
                  label: 'Remove from Sidebar',
                  icon: 'sidebar',
                  destructive: true,
                  action: () => {
                    if (state.nav.section === 'pinned:' + p.id) selectSection('home');
                    unpinFromSidebar(p.id);
                  },
                },
              ])}
          />`
        )}
        ${!pinned.length && html`<div style="padding:4px 18px;font-size:11px;color:var(--label-3)">Right-click a playlist → Add to Sidebar</div>`}`}
    </div>
    <${SidebarFooter} />
  </nav>`;
}

function movePinned(from, to) {
  const items = [...(state.settings.sidebarPinnedItems || [])];
  const [it] = items.splice(from, 1);
  items.splice(to, 0, it);
  setSetting('sidebarPinnedItems', items);
}

const guestMenu = (e) =>
  openMenu(e, [
    { label: 'Sign In', icon: 'person', action: () => setState({ ui: { modal: { type: 'signIn' } } }) },
    { label: 'Settings…', icon: 'gear', action: () => setState({ ui: { modal: { type: 'settings' } } }) },
    '-',
    { label: 'Quit Kaset', icon: 'power', action: () => call('app.quit') },
  ]);

function SidebarFooter() {
  const auth = useStore((s) => s.auth);
  const account = useStore((s) => s.account);
  const open = useStore((s) => s.ui.accountPopover);
  return html`<div class="sidebar-footer" style="position:relative">
    <${UpdateButton} />
    ${open && html`<${AccountPopover} />`}
    ${auth === 'loggedIn'
      ? html`<button class="profile-button" onClick=${() => setState({ ui: { accountPopover: !open } })} aria-label="Account">
          ${account?.photo ? html`<img class="avatar" src=${account.photo} referrerpolicy="no-referrer" />` : html`<div class="avatar">${(account?.name || 'K')[0].toUpperCase()}</div>`}
          <div class="profile-text">
            <div class="profile-name">${account?.name || 'Loading account…'}</div>
            ${account?.handle && html`<div class="profile-handle">${account.handle}</div>`}
          </div>
          <${Icon} name="chevronUpDown" size=${11} weight=${2} class="profile-chevron" />
        </button>`
      : html`<button class="profile-button" onClick=${() => setState({ ui: { modal: { type: 'signIn' } } })} onContextMenu=${guestMenu} aria-label="Sign in">
          <div class="avatar guest"><${Icon} name="person" size=${16} /></div>
          <div class="profile-text">
            <div class="profile-name">${auth === 'loggingIn' ? 'Signing in…' : 'Sign In'}</div>
            <div class="profile-handle">Use your YouTube Music account</div>
          </div>
        </button>`}
  </div>`;
}

/** Shown above the profile when GitHub has a newer release. */
function UpdateButton() {
  const u = useStore((s) => s.update);
  if (!u || !['available', 'downloading', 'installing'].includes(u.status)) return null;
  const label =
    u.status === 'downloading' ? `Downloading… ${u.progress || 0}%` : u.status === 'installing' ? 'Installing…' : `Update to ${u.latest}`;
  return html`<${Glass}
    as="button"
    class="update-button"
    radius="capsule"
    bezel=${10}
    scale=${20}
    interactive
    disabled=${u.status !== 'available'}
    onClick=${() => setState({ ui: { modal: { type: 'update' } } })}
  >
    <${Icon} name="download" size=${15} weight=${2} />
    <span>${label}</span>
    ${u.status === 'downloading' && html`<i class="update-progress" style=${{ width: (u.progress || 0) + '%' }}></i>`}
  </${Glass}>`;
}

function AccountPopover() {
  const account = useStore((s) => s.account);
  useEffect(() => {
    const close = (e) => {
      if (!e.target.closest('.popover') && !e.target.closest('.profile-button')) setState({ ui: { accountPopover: false } });
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);
  const close = () => setState({ ui: { accountPopover: false } });
  return html`<${Glass} class="popover strong" radius=${18} bezel=${14} style="bottom:62px;left:8px;right:8px">
    <div class="popover-header">
      ${account?.photo ? html`<img class="avatar" src=${account.photo} referrerpolicy="no-referrer" />` : html`<div class="avatar">${(account?.name || 'K')[0]}</div>`}
      <div class="profile-text">
        <div class="profile-name">${account?.name || 'Your account'}</div>
        <div class="profile-handle">${account?.handle || account?.email || 'YouTube Music'}</div>
      </div>
    </div>
    <div class="popover-divider"></div>
    <button class="menu-item" onClick=${() => (close(), setState({ ui: { modal: { type: 'settings' } } }))}><${Icon} name="gear" size=${15} /><span class="label">Settings…</span></button>
    <button class="menu-item" onClick=${() => (close(), call('shell.openExternal', 'https://music.youtube.com/'))}><${Icon} name="externalLink" size=${15} /><span class="label">Open YouTube Music</span></button>
    <button class="menu-item" onClick=${() => (close(), call('app.quit'))}><${Icon} name="power" size=${15} /><span class="label">Quit Kaset</span></button>
    <div class="popover-divider"></div>
    <button
      class="menu-item destructive"
      onClick=${async () => {
        close();
        const r = await call('app.confirm', { message: 'Sign out of YouTube Music?', detail: 'Kaset will forget your Google session on this PC.', buttons: ['Sign Out', 'Cancel'] });
        if (r === 0) {
          await call('auth.logout').catch(report);
          setState({ account: null });
          selectSection('home');
          toast('Signed Out', 'signOut');
        }
      }}
    ><${Icon} name="signOut" size=${15} /><span class="label">Sign Out</span></button>
  </${Glass}>`;
}

export function pageTitleFor(section, route, pinned) {
  if (route) return route.title || route.item?.title || route.item?.name || '';
  if (section.startsWith('pinned:')) return pinned?.title || '';
  return NAV[section]?.title || '';
}
