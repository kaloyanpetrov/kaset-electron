'use strict';
// Hidden AirPlay capture page: passes it the audio channel and reports when capture stops.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('captureBridge', { ended: () => ipcRenderer.send('airplay-capture-ended') });
ipcRenderer.on('airplay-audio-port', (e) => window.postMessage('kaset-audio-port', '*', e.ports));
