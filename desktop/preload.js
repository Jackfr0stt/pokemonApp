const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  openRom:    () => ipcRenderer.invoke('open-rom'),
  lastRom:    () => ipcRenderer.invoke('last-rom'),
  importSave: () => ipcRenderer.invoke('import-save'),
  writeSave:  data => ipcRenderer.invoke('write-save', data),
  showSaves:  () => ipcRenderer.invoke('show-saves'),
  fullscreen: () => ipcRenderer.invoke('fullscreen'),
});
