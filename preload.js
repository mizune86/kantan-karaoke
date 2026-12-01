const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kk', {
  search: (q) => ipcRenderer.invoke('yt-search', q),
  injectCode: () => ipcRenderer.invoke('inject-code'),
  ytCSS: () => ipcRenderer.invoke('yt-css'),
  rnnoiseWasm: () => ipcRenderer.invoke('rnnoise-wasm'),
  advExport: (json) => ipcRenderer.invoke('adv-export', json),
  advImport: () => ipcRenderer.invoke('adv-import'),
  ytLoginState: () => ipcRenderer.invoke('yt-login-state'),
  ytLogout: () => ipcRenderer.invoke('yt-logout'),
  ytClick: (id, x, y) => ipcRenderer.invoke('yt-click', id, x, y),
  version: () => ipcRenderer.invoke('app-version'),
  onUpdate: (cb) => ipcRenderer.on('kk-update', (e, msg) => cb(msg)),
});
