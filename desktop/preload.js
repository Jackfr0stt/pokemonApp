const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  readyGames: () => ipcRenderer.invoke('ready-games'),
  openGame:   (id, ask) => ipcRenderer.invoke('open-game', id, ask),
  importSave: () => ipcRenderer.invoke('import-save'),
  writeSave:  (savePath, data) => ipcRenderer.invoke('write-save', savePath, data),
  newRun:     (savePath, state) => ipcRenderer.invoke('new-run', savePath, state),
  showSaves:  () => ipcRenderer.invoke('show-saves'),
  showRoms:   () => ipcRenderer.invoke('show-roms'),
  fullscreen: () => ipcRenderer.invoke('fullscreen'),
});
