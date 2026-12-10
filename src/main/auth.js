'use strict';
// Port of Kaset's AuthService + WebKitManager: a persistent browser session whose
// Google cookies authenticate both the InnerTube API client and the playback page.
const { app, session, BrowserWindow } = require('electron');
const { EventEmitter } = require('events');
const path = require('path');

const PARTITION = 'persist:kaset';
const LOGIN_URL =
  'https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=' +
  encodeURIComponent(
    'https://www.youtube.com/signin?action_handle_signin=true&app=desktop&hl=en&next=' +
      encodeURIComponent('https://music.youtube.com/')
  );

// Google refuses sign-in from embedded browsers that impersonate another browser on
// accounts.google.com, so sign-in pages see Kaset's real (Electron) user agent.
const SIGN_IN_HOST = /^https:\/\/accounts\.(google|youtube)\.com\//;
let nativeUA = null;
function nativeUserAgent() {
  if (!nativeUA) nativeUA = (app.userAgentFallback || '').replace(/\s*kaset-windows\/[\d.]+/i, ' Kaset/' + app.getVersion());
  return nativeUA;
}

function chromeUserAgent() {
  const major = (process.versions.chrome || '140.0.0.0').split('.')[0];
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

class AuthService extends EventEmitter {
  constructor() {
    super();
    this.state = 'initializing';
    this.loginWindow = null;
    this.ses = null;
  }

  init() {
    this.ses = session.fromPartition(PARTITION);
    const ua = chromeUserAgent();
    this.ses.setUserAgent(ua);

    // Google refuses sign-in from browsers that advertise themselves as embedded.
    // Present as a regular desktop Chrome everywhere in this session.
    this.ses.webRequest.onBeforeSendHeaders((details, callback) => {
      const headers = details.requestHeaders;
      if (SIGN_IN_HOST.test(details.url)) {
        headers['User-Agent'] = nativeUserAgent();
        return callback({ requestHeaders: headers });
      }
      headers['User-Agent'] = ua;
      for (const key of Object.keys(headers)) {
        if (/^sec-ch-ua/i.test(key) && /electron/i.test(String(headers[key]))) delete headers[key];
      }
      callback({ requestHeaders: headers });
    });

    this.ses.cookies.on('changed', (_e, cookie) => {
      if (/PAPISID|SAPISID|SID$/.test(cookie.name)) {
        clearTimeout(this._cookieTimer);
        this._cookieTimer = setTimeout(() => this.checkLoginStatus(), 400);
      }
    });
    return this.ensureConsent().then(() => this.checkLoginStatus());
  }

  /**
   * Guests in the EU/UK get redirected to consent.youtube.com, which would stall the
   * hidden player. Pre-set the "reject all" consent cookie (SOCS=CAI) — the most
   * privacy-preserving choice — unless a consent decision already exists.
   */
  async ensureConsent() {
    const expirationDate = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 390;
    for (const [url, domain] of [
      ['https://www.youtube.com', '.youtube.com'],
      ['https://www.google.com', '.google.com'],
    ]) {
      const existing = await this.ses.cookies.get({ url, name: 'SOCS' });
      if (existing.length) continue;
      await this.ses.cookies
        .set({ url, domain, name: 'SOCS', value: 'CAI', path: '/', secure: true, sameSite: 'lax', expirationDate })
        .catch(() => {});
    }
  }

  async getCookies() {
    const all = await this.ses.cookies.get({});
    return all.filter((c) => /(^|\.)youtube\.com$|(^|\.)google\.com$/.test(c.domain.replace(/^\./, '.')));
  }

  async getYouTubeCookies() {
    const all = await this.ses.cookies.get({ url: 'https://music.youtube.com' });
    return all;
  }

  async cookieHeader() {
    const cookies = await this.getYouTubeCookies();
    return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  }

  async sapisid() {
    const cookies = await this.getYouTubeCookies();
    const find = (n) => cookies.find((c) => c.name === n)?.value;
    return find('SAPISID') || find('__Secure-3PAPISID') || null;
  }

  async checkLoginStatus() {
    const cookies = await this.getYouTubeCookies();
    const loggedIn = cookies.some((c) => c.name === '__Secure-3PAPISID' || c.name === 'SAPISID');
    const next = loggedIn ? 'loggedIn' : this.loginWindow ? 'loggingIn' : 'loggedOut';
    this._setState(next);
    if (loggedIn && this.loginWindow && !this.loginWindow.isDestroyed()) {
      const url = this.loginWindow.webContents.getURL();
      // Any YouTube page with session cookies means sign-in is done. As a safety net, also close
      // shortly after the cookies appear, wherever Google's redirects ended up.
      if (/^https:\/\/(www\.|music\.|m\.)?youtube\.com\//.test(url) && !/\/signin/.test(url)) this._finishLogin();
      else if (!this._hadSession && !this._closeTimer) this._closeTimer = setTimeout(() => this._finishLogin(), 4000);
    }
    return next;
  }

  _setState(state) {
    if (state === this.state) return;
    const previous = this.state;
    this.state = state;
    this.emit('state', state, previous);
  }

  startLogin(parent) {
    if (this.loginWindow && !this.loginWindow.isDestroyed()) {
      this.loginWindow.focus();
      return;
    }
    this._setState('loggingIn');
    // If stale cookies already exist (expired session), don't let their presence close the window.
    this._hadSession = false;
    this.getYouTubeCookies().then((c) => (this._hadSession = c.some((x) => x.name === '__Secure-3PAPISID' || x.name === 'SAPISID')));
    this.loginWindow = new BrowserWindow({
      width: 520,
      height: 720,
      parent,
      modal: false,
      title: 'Sign in to YouTube Music',
      backgroundColor: '#1e1e1e',
      autoHideMenuBar: true,
      icon: path.join(__dirname, '../renderer/icon.png'),
      webPreferences: {
        partition: PARTITION,
        contextIsolation: true,
        sandbox: true,
      },
    });
    this.loginWindow.setMenuBarVisibility(false);
    const wc = this.loginWindow.webContents;
    // navigator.userAgent must agree with the request header on the sign-in pages.
    wc.setUserAgent(nativeUserAgent());
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url)) wc.loadURL(url);
      return { action: 'deny' };
    });
    const onNav = async (_e, url) => {
      if (/^https:\/\/music\.youtube\.com\//.test(url)) {
        const state = await this.checkLoginStatus();
        if (state === 'loggedIn') this._finishLogin();
      }
    };
    wc.on('did-navigate', onNav);
    wc.on('did-navigate-in-page', onNav);
    this.loginWindow.on('closed', () => {
      clearTimeout(this._closeTimer);
      this._closeTimer = null;
      this.loginWindow = null;
      this.checkLoginStatus();
    });
    this.loginWindow.loadURL(LOGIN_URL);
  }

  _finishLogin() {
    clearTimeout(this._closeTimer);
    this._closeTimer = null;
    const win = this.loginWindow;
    if (!win) return;
    this.loginWindow = null;
    if (!win.isDestroyed()) win.destroy();
    this._setState('loggedIn');
    this.emit('login');
  }

  /**
   * Fallback sign-in: import a Cookie header copied from a signed-in browser
   * (DevTools → Network → any music.youtube.com request → Request Headers → cookie).
   */
  async importCookieHeader(header) {
    const pairs = String(header)
      .replace(/^cookie:\s*/i, '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    const expirationDate = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365;
    for (const pair of pairs) {
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const secure = true;
      const base = { name, value, secure, expirationDate, path: '/' };
      try {
        if (name.startsWith('__Host-')) {
          await this.ses.cookies.set({ ...base, url: 'https://music.youtube.com' });
        } else {
          await this.ses.cookies.set({ ...base, url: 'https://music.youtube.com', domain: '.youtube.com' });
        }
      } catch (err) {
        console.warn('[auth] cookie import failed for', name, err.message);
      }
    }
    await this.ses.cookies.flushStore();
    const state = await this.checkLoginStatus();
    if (state === 'loggedIn') this.emit('login');
    return state === 'loggedIn';
  }

  async signOut() {
    await this.ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] });
    await this.ses.clearCache();
    this._setState('loggedOut');
    this.emit('logout');
  }
}

module.exports = { AuthService, PARTITION, chromeUserAgent };
