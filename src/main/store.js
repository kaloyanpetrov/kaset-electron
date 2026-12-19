'use strict';
// Tiny JSON-backed persistent store (mirrors Kaset's SettingsManager / UserDefaults usage).
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  appearance: 'system', // system | light | dark
  closeToTray: true, // Kaset keeps music playing when the window is closed
  trayHintShown: false, // the one-time "still running" note after the first close
  showNotifications: true,
  volume: 1,
  shuffleMode: 'off', // off | on | smart
  repeatMode: 'off', // off | all | one
  hiddenPlayerBarControls: [],
  sidebarPinnedItems: [],
  favorites: [],
  lastSession: null, // { queue, index, progress }
  windowBounds: null,
  sidebarCollapsed: false,
  contentLanguage: 'en',
  lyricsShowRomanization: false,
  autoCheckUpdates: true,
  airplayVolumes: {}, // speaker id -> last volume used on it
  airplayIdentity: null, // how this PC identifies itself to speakers
};

class Store {
  constructor() {
    this.file = path.join(app.getPath('userData'), 'kaset-settings.json');
    this.data = { ...DEFAULTS };
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      this.data = { ...DEFAULTS, ...JSON.parse(raw) };
    } catch {
      /* first launch */
    }
    this._timer = null;
    this.listeners = new Set();
  }

  get(key) {
    return this.data[key];
  }

  set(key, value) {
    this.data[key] = value;
    this._scheduleSave();
    for (const fn of this.listeners) fn(key, value);
  }

  all() {
    return { ...this.data };
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _scheduleSave() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    } catch (err) {
      console.error('[store] save failed', err);
    }
  }
}

module.exports = { Store };
