const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('BiliSetup', {
  getState: () => ipcRenderer.invoke('setup:get-state'),
  chooseWorkbench: () => ipcRenderer.invoke('setup:choose-workbench'),
  chooseEntry: (root) => ipcRenderer.invoke('setup:choose-entry', root),
  useExample: () => ipcRenderer.invoke('setup:use-example'),
  saveConfig: (config) => ipcRenderer.invoke('setup:save-config', config),
  createQr: () => ipcRenderer.invoke('setup:create-qr'),
  pollQr: () => ipcRenderer.invoke('setup:poll-qr'),
  openWorkbench: () => ipcRenderer.invoke('setup:open-workbench'),
});
