'use strict';
// Forwards messages from the injected observer (main world) to Kaset's player service.
const { ipcRenderer } = require('electron');

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.__kaset !== true) return;
  ipcRenderer.send('kaset-player', { type: data.type, payload: data.payload });
});

// Double-click the video window to toggle full screen (Kaset's video window behaviour).
window.addEventListener('dblclick', () => ipcRenderer.send('kaset-video-dblclick'));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') ipcRenderer.send('kaset-video-escape');
});
