const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('tb', { options: (x, y) => ipcRenderer.send('options-menu', x, y) });
