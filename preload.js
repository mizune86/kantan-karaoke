const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kk', {
  search: (q) => ipcRenderer.invoke('yt-search', q),
  injectCode: () => ipcRenderer.invoke('inject-code'),
  ytCSS: () => ipcRenderer.invoke('yt-css'),
  rnnoiseWasm: () => ipcRenderer.invoke('rnnoise-wasm'),
  advExport: (json) => ipcRenderer.invoke('adv-export', json),
  advImport: () => ipcRenderer.invoke('adv-import'),
  version: () => ipcRenderer.invoke('app-version'),
  onUpdate: (cb) => ipcRenderer.on('kk-update', (e, msg) => cb(msg)),
});
