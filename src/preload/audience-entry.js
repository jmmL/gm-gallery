const { contextBridge, ipcRenderer } = require('electron');
const { createAudienceApi } = require('./audience-api');

contextBridge.exposeInMainWorld(
  'gmAudience',
  createAudienceApi(
    ipcRenderer.on.bind(ipcRenderer),
    ipcRenderer.removeListener.bind(ipcRenderer),
  ),
);
