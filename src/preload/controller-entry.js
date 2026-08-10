const { contextBridge, ipcRenderer } = require('electron');
const { createControllerApi } = require('./controller-api');

contextBridge.exposeInMainWorld(
  'gmGallery',
  createControllerApi(
    ipcRenderer.invoke.bind(ipcRenderer),
    ipcRenderer.on.bind(ipcRenderer),
    ipcRenderer.removeListener.bind(ipcRenderer),
  ),
);
