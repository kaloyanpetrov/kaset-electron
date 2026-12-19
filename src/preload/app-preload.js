'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => {
  const handler = (_e, payload) => fn(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('kaset', {
  platform: process.platform,
  invoke: (method, ...args) => ipcRenderer.invoke('kaset:call', method, ...args),
  window: {
    minimize: () => ipcRenderer.send('kaset:window', 'minimize'),
    toggleMaximize: () => ipcRenderer.send('kaset:window', 'toggleMaximize'),
    close: () => ipcRenderer.send('kaset:window', 'close'),
    setFullScreen: (v) => ipcRenderer.send('kaset:window', 'fullscreen', v),
    onState: on('window:state'),
  },
  onPlayerState: on('player:state'),
  onAuthState: on('auth:state'),
  onSettings: on('settings:changed'),
  onUpdate: on('update:state'),
  onAirPlay: on('airplay:state'),
  onCommand: on('app:command'),
});
