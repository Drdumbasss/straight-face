// electron/preload.cjs — runs before the page. Loads the SmartSpectra bridge and exposes a few tiny calls.
'use strict';
require('@smartspectra/node-sdk/preload');
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('stage', {
  config: () => ipcRenderer.invoke('stage:config'),
  sttLoad: () => ipcRenderer.invoke('stage:sttLoad'),              // get the local speech model ready
  transcribe: (pcm) => ipcRenderer.invoke('stage:transcribe', pcm), // 16 kHz mono Float32 buffer -> { text }
  key: () => ipcRenderer.invoke('stage:key'),
  shot: (name) => ipcRenderer.invoke('stage:shot', name),
  quit: () => ipcRenderer.invoke('stage:quit'),
  log: (msg) => ipcRenderer.send('stage:log', String(msg)),
});
