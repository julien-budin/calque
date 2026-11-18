// Preload de la barre de contrôle : expose une petite API sûre via contextBridge.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('dual', {
  platform: process.platform,
  getState: () => ipcRenderer.invoke('get-state'),
  getI18n: () => ipcRenderer.invoke('get-i18n'),
  update: (patch) => ipcRenderer.invoke('update-state', patch),
  loadUrls: (left, right) => ipcRenderer.send('load-urls', { left, right }),
  reloadBoth: () => ipcRenderer.send('reload-both'),
  setToolbarHeight: (h) => ipcRenderer.send('toolbar-height', h),
  pathForFile: (file) => webUtils.getPathForFile(file), // glisser-déposer d'un fichier HTML
  on: (channel, cb) => {
    if (['state', 'url-changed', 'status'].includes(channel)) {
      ipcRenderer.on(channel, (_e, payload) => cb(payload));
    }
  },
});
