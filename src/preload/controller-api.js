function subscribe(on, removeListener, channel, callback) {
  if (typeof callback !== 'function') throw new TypeError('listener must be a function');
  const handler = (_event, payload) => callback(payload);
  on(channel, handler);
  return () => removeListener(channel, handler);
}

function createControllerApi(invoke, on, removeListener = () => {}) {
  return Object.freeze({
    getCatalog: () => invoke('catalog:get'),
    importPdf: () => invoke('import:pdf'),
    addImages: () => invoke('import:images'),
    present: (id) => invoke('presentation:present', id),
    rotate: (id) => invoke('presentation:rotate', id),
    blank: () => invoke('presentation:blank'),
    rename: (id, title) => invoke('catalog:rename', id, title),
    deleteItem: (id) => invoke('catalog:delete', id),
    reopenAudience: () => invoke('audience:reopen'),
    onCatalog: (callback) => subscribe(on, removeListener, 'catalog:changed', callback),
    onImportProgress: (callback) => subscribe(on, removeListener, 'import:progress', callback),
    onNotice: (callback) => subscribe(on, removeListener, 'app:notice', callback),
  });
}

module.exports = { createControllerApi, subscribe };
